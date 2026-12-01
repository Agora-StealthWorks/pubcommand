import Link from "next/link";
import { Flash } from "@/components/ui";
import { TableScroll } from "@/components/table-scroll";
import { runComparison } from "@/features/ai-models/actions";
import { loadCatalog, shortModelId } from "@/features/ai-models/catalog";
import { CompareForm } from "@/features/ai-models/compare-form";
import { ComparisonView } from "@/features/ai-models/comparison-view";
import { loadComparisons, loadDaily, loadFeatureStats, loadRecentCalls, replayableCount } from "@/features/ai-models/data";
import { failRate, formatCount, formatMs, formatUsd, pickDays } from "@/features/ai-models/format";
import { ModelForm } from "@/features/ai-models/model-form";

export const dynamic = "force-dynamic";

const th = "whitespace-nowrap px-3 py-2 text-left text-xs font-semibold text-muted";
const td = "whitespace-nowrap px-3 py-2 align-top";

export default async function AiFeaturePage({ params, searchParams }: { params: Promise<{ feature: string }>; searchParams: Promise<{ days?: string; show?: string; error?: string; notice?: string }> }) {
  const raw = (await params).feature;
  let feature = raw;
  try {
    feature = decodeURIComponent(raw);
  } catch {
    // A malformed address: show "no such feature" below.
  }
  const query = await searchParams;
  const days = pickDays(query.days);
  const failedOnly = query.show === "failed";
  const [{ rows }, daily, calls, catalog, comparisons, canReplay, month] = await Promise.all([
    loadFeatureStats(days),
    loadDaily(30, feature),
    loadRecentCalls({ feature, limit: 50, ...(failedOnly ? { status: "failed" as const } : {}) }),
    loadCatalog(),
    loadComparisons(feature),
    replayableCount(feature),
    loadFeatureStats(30),
  ]);
  const row = rows.find((r) => r.feature.id === feature);
  if (!row) return <p className="text-sm text-muted">No AI feature called {feature}.</p>;
  // Sizes and prices from the last 30 days (steadier than the chosen period).
  const m30 = month.rows.find((r) => r.feature.id === feature) ?? row;
  // Recorded calls use the Messages API, where input_tokens leaves out cache reads: both count toward the request size.
  const avgIn = m30.withTokens ? (m30.inputTokens + m30.cacheReadTokens) / m30.withTokens : 0;
  const avgOut = m30.withTokens ? m30.outputTokens / m30.withTokens : 0;
  const actualPerRequest = m30.costed ? m30.costUsd / m30.costed : null;
  const requestsPerMonth = m30.calls;
  const current = shortModelId(row.adminModel ?? row.lastModel ?? row.feature.codeModel);
  const newestGoogle = catalog.find((m) => m.vendor === "Google");
  const defaults = [current === "claude-sonnet-5-5" ? "claude-haiku-5-5" : "claude-sonnet-5-5", !row.feature.claudeOnly && newestGoogle ? newestGoogle.id : "", ""];
  // The period travels with every link and back to the overview.
  const period = days === 7 ? "" : `days=${days}`;
  const base = `/ai-models/${encodeURIComponent(feature)}`;
  const back = period ? `${base}?${period}` : base;
  const maxMs = Math.max(1, ...daily.map((d) => d.medianMs ?? 0));

  return (
    <div className="min-w-0 space-y-5">
      <Flash error={query.error} notice={query.notice} />
      <p className="text-sm">
        <Link href={period ? `/ai-models?${period}` : "/ai-models"} className="text-accent hover:underline">
          ‹ All features
        </Link>
      </p>
      <section className="rounded-xl border border-line bg-white p-4">
        <h2 className="text-lg font-semibold">{row.feature.label}</h2>
        <p className="text-sm text-muted">
          {row.feature.area}
        </p>
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
          <div>
            <dt className="text-xs text-muted">
              Requests (
              {([1, 7, 30] as const).map((d, i) => (
                <span key={d}>
                  {i ? " · " : ""}
                  <Link href={`${base}${d === 7 ? "" : `?days=${d}`}`} aria-current={d === days ? "page" : undefined} className={d === days ? "font-semibold text-ink" : "text-accent hover:underline"}>
                    {d === 1 ? "24 h" : `${d} days`}
                  </Link>
                </span>
              ))}
              )
            </dt>
            <dd className="font-semibold tabular-nums">{formatCount(row.calls)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Typical</dt>
            <dd className="font-semibold tabular-nums">{formatMs(row.medianMs)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">95% within</dt>
            <dd className="font-semibold tabular-nums">{formatMs(row.p95Ms)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Failed</dt>
            <dd className="font-semibold tabular-nums">{failRate(row.calls, row.failed)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Cost</dt>
            <dd className="font-semibold tabular-nums">{formatUsd(row.costUsd)}</dd>
          </div>
        </dl>
        <div className="mt-5 border-t border-line pt-4">
          <p className="mb-2 text-sm font-semibold">Model this feature uses</p>
          <ModelForm feature={row.feature.id} label={row.feature.label} current={row.adminModel ? current : shortModelId(row.feature.codeModel)} adminModel={row.adminModel ? shortModelId(row.adminModel) : null} back={back} locked={row.feature.locked} claudeOnly={row.feature.claudeOnly} models={catalog} />
          {row.feature.locked ? null : (
            <p className="mt-1 text-xs text-muted">
              {row.adminModel ? `Changed here. Default: ${row.feature.codeModel}.` : `Default: ${row.feature.codeModel}.`} Compare models below before you change it.
              {catalog.length ? "" : " (OpenRouter's model list could not be read just now; type a model id.)"}
            </p>
          )}
        </div>
      </section>

      {row.feature.locked ? null : (
        <section id="compare" className="scroll-mt-4 space-y-3">
          <div className="rounded-xl border-2 border-[#c7d7fe] bg-white p-4">
            <h2 className="text-base font-semibold">Compare models</h2>
            <p className="mb-4 text-sm text-muted">Pick up to three models. You see their price for this feature right away; run them on real requests to compare answers, speed and real cost.</p>
            <CompareForm
              action={runComparison}
              feature={row.feature.id}
              models={catalog}
              current={current}
              claudeOnly={row.feature.claudeOnly}
              avgIn={avgIn}
              avgOut={avgOut}
              actualPerRequest={actualPerRequest}
              requestsPerMonth={requestsPerMonth}
              replayable={canReplay}
              defaults={defaults}
            />
          </div>
          {comparisons.length ? <h3 className="pt-2 text-sm font-semibold">Latest comparisons</h3> : null}
          {comparisons.map((comparison) => (
            <ComparisonView key={comparison.benchId} comparison={comparison} models={catalog} requestsPerMonth={requestsPerMonth} />
          ))}
        </section>
      )}

      {daily.length ? (
        <section className="rounded-xl border border-line bg-white p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold">Typical time per day, last 30 days</h2>
            <p className="text-xs text-muted">Red: more than 1 in 10 requests failed that day.</p>
          </div>
          <div className="mt-3 flex h-20 items-end gap-1" role="img" aria-label="Typical time per day">
            {daily.map((d) => (
              <div key={d.day} title={`${d.day}: typical ${formatMs(d.medianMs)}, ${d.calls} requests, ${d.failed} failed, ${formatUsd(d.costUsd)}`} className={`min-w-[6px] flex-1 rounded-t ${d.failed > d.calls / 10 ? "bg-[#f04438]" : "bg-[#6172f3]"}`} style={{ height: `${Math.max(4, ((d.medianMs ?? 0) / maxMs) * 100)}%` }} />
            ))}
          </div>
        </section>
      ) : null}

      <section className="rounded-xl border border-line bg-white">
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-4">
          <h2 className="text-sm font-semibold">Recent requests</h2>
          <nav className="flex gap-1 text-xs" aria-label="Show">
            <Link href={back} aria-current={failedOnly ? undefined : "page"} className={`rounded-md px-2 py-1 ${failedOnly ? "text-muted hover:bg-canvas" : "bg-[#dbe7ff] text-[#1e3a8a]"}`}>
              All
            </Link>
            <Link href={`${base}?${period ? `${period}&` : ""}show=failed`} aria-current={failedOnly ? "page" : undefined} className={`rounded-md px-2 py-1 ${failedOnly ? "bg-[#dbe7ff] text-[#1e3a8a]" : "text-muted hover:bg-canvas"}`}>
              Failed
            </Link>
          </nav>
        </div>
        <p className="px-4 text-xs text-muted">Open a request to see exactly what was sent and answered.</p>
        <TableScroll>
          <table className="mt-2 w-full text-sm">
            <thead className="border-b border-line">
              <tr>
                <th className={th}>When (UTC)</th>
                <th className={th}>Model</th>
                <th className={th}>Time</th>
                <th className={th}>Tokens in / out</th>
                <th className={th}>Cost</th>
                <th className={th}>Result</th>
                <th className={th}>Request</th>
              </tr>
            </thead>
            <tbody>
              {calls.map((call) => (
                <tr key={call.id} className="border-b border-line last:border-0">
                  <td className={td}>
                    <Link href={`/ai-models/calls/${call.id}`} className="text-accent hover:underline">
                      {call.createdAt.toISOString().slice(0, 16).replace("T", " ")}
                    </Link>
                    {call.lane === "background" ? <span className="block text-xs text-muted">automatic job</span> : null}
                  </td>
                  <td className={`${td} font-mono text-xs`}>{call.model}</td>
                  <td className={`${td} tabular-nums`}>{formatMs(call.latencyMs)}</td>
                  <td className={`${td} tabular-nums`}>
                    {formatCount(call.inputTokens)} / {formatCount(call.outputTokens)}
                  </td>
                  <td className={`${td} tabular-nums`}>{formatUsd(call.costUsd)}</td>
                  <td className={td}>{call.status === "ok" ? "OK" : <span className="text-[#912018]" title={call.error ?? undefined}>{call.status === "truncated" ? "Cut short" : "Failed"}</span>}</td>
                  <td className="max-w-[28rem] truncate px-3 py-2 align-top text-xs text-muted">{call.preview || "—"}</td>
                </tr>
              ))}
              {calls.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-sm text-muted">
                    No requests recorded yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </TableScroll>
      </section>
    </div>
  );
}
