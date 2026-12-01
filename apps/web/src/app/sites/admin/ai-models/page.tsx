import { aiProvider } from "@pubcommand/ai";
import Link from "next/link";
import { Flash } from "@/components/ui";
import { TableScroll } from "@/components/table-scroll";
import { loadDaily, loadFeatureStats, loadRecentCalls } from "@/features/ai-models/data";
import { failRate, formatCount, formatMs, formatUsd, pickDays } from "@/features/ai-models/format";
import { ModelForm, ModelOptions } from "@/features/ai-models/model-form";

export const dynamic = "force-dynamic";

const th = "whitespace-nowrap px-3 py-2 text-left text-xs font-semibold text-muted";
const td = "whitespace-nowrap px-3 py-2 align-middle";

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-line bg-white p-4">
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-ink">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export default async function AiModelsPage({ searchParams }: { searchParams: Promise<{ days?: string; error?: string; notice?: string }> }) {
  const query = await searchParams;
  const days = pickDays(query.days);
  const [{ rows }, daily, failures] = await Promise.all([loadFeatureStats(days), loadDaily(30), loadRecentCalls({ status: "failed", limit: 8 })]);
  const totals = rows.reduce(
    (sum, row) => ({ calls: sum.calls + row.calls, failed: sum.failed + row.failed, cost: sum.cost + row.costUsd, costed: sum.costed + row.costed }),
    { calls: 0, failed: 0, cost: 0, costed: 0 },
  );
  const slowest = rows.filter((row) => row.calls >= 3 && row.p95Ms !== null).sort((a, b) => (b.p95Ms ?? 0) - (a.p95Ms ?? 0))[0];
  const maxDay = Math.max(1, ...daily.map((d) => d.costUsd));
  const back = `/ai-models${days === 7 ? "" : `?days=${days}`}`;
  const models = [...new Set(rows.flatMap((row) => [row.lastModel, row.adminModel]).filter((m): m is string => Boolean(m)))];

  return (
    <div className="min-w-0 space-y-5">
      <Flash error={query.error} notice={query.notice} />

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="text-muted">
          Provider: <strong className="text-ink">{aiProvider() === "openrouter" ? "OpenRouter" : aiProvider() === "anthropic" ? "Anthropic" : "Amazon Bedrock"}</strong>. Test-bench runs are
          left out of these numbers.
        </p>
        <nav className="flex gap-1" aria-label="Period">
          {([1, 7, 30] as const).map((d) => (
            <Link key={d} href={d === 7 ? "/ai-models" : `/ai-models?days=${d}`} aria-current={d === days ? "page" : undefined} className={`rounded-md px-2.5 py-1 text-xs font-medium ${d === days ? "bg-[#dbe7ff] text-[#1e3a8a]" : "text-muted hover:bg-canvas"}`}>
              {d === 1 ? "24 hours" : `${d} days`}
            </Link>
          ))}
        </nav>
      </div>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="AI requests" value={formatCount(totals.calls)} />
        <Tile label="Cost" value={formatUsd(totals.cost)} hint={totals.calls && totals.costed < totals.calls ? `${formatCount(totals.calls - totals.costed)} requests had no reported cost` : undefined} />
        <Tile label="Failed" value={failRate(totals.calls, totals.failed)} hint={totals.failed ? `${formatCount(totals.failed)} requests` : undefined} />
        <Tile label="Slowest feature (95% finish within)" value={slowest ? formatMs(slowest.p95Ms) : "—"} hint={slowest?.feature.label} />
      </section>

      <section className="rounded-xl border border-line bg-white p-4">
        <h2 className="text-sm font-semibold">Cost per day, last 30 days</h2>
        {daily.length ? (
          <div className="mt-3 flex h-24 items-end gap-1" role="img" aria-label="Cost per day">
            {daily.map((d) => (
              <div
                key={d.day}
                title={`${d.day}: ${formatUsd(d.costUsd)}, ${d.calls} requests, ${d.failed} failed, typical ${formatMs(d.medianMs)}`}
                className={`min-w-[6px] flex-1 rounded-t ${d.failed > d.calls / 10 ? "bg-[#f04438]" : "bg-[#6172f3]"}`}
                style={{ height: `${Math.max(4, (d.costUsd / maxDay) * 100)}%` }}
              />
            ))}
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">No AI requests recorded yet. Requests are recorded from this release on.</p>
        )}
      </section>

      <section className="rounded-xl border border-line bg-white">
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-4">
          <h2 className="text-sm font-semibold">Features</h2>
          <p className="text-xs text-muted">Typical = half of requests finish faster. Change a model and every later request of that feature uses it within a minute.</p>
        </div>
        <ModelOptions id="ai-model-options" extra={models} />
        <TableScroll>
          <table className="mt-2 w-full text-sm">
            <thead className="border-b border-line">
              <tr>
                <th className={th}>Feature</th>
                <th className={th}>Requests</th>
                <th className={th}>Typical</th>
                <th className={th}>95% within</th>
                <th className={th}>Failed</th>
                <th className={th}>Cost</th>
                <th className={th}>Model</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.feature.id} className="border-b border-line last:border-0">
                  <td className={td}>
                    <Link href={`/ai-models/${encodeURIComponent(row.feature.id)}`} className="font-medium text-ink hover:underline">
                      {row.feature.label}
                    </Link>
                    <span className="block text-xs text-muted">{row.feature.area}</span>
                  </td>
                  <td className={`${td} tabular-nums`}>{formatCount(row.calls)}</td>
                  <td className={`${td} tabular-nums`}>{formatMs(row.medianMs)}</td>
                  <td className={`${td} tabular-nums`}>{formatMs(row.p95Ms)}</td>
                  <td className={`${td} tabular-nums ${row.failed ? "font-semibold text-[#912018]" : ""}`}>{failRate(row.calls, row.failed)}</td>
                  <td className={`${td} tabular-nums`}>{row.calls ? formatUsd(row.costUsd) : "—"}</td>
                  <td className={td}>
                    <ModelForm feature={row.feature.id} current={row.lastModel ?? row.feature.codeModel} adminModel={row.adminModel} back={back} locked={row.feature.locked} listId="ai-model-options" />
                    {row.adminModel ? <span className="mt-0.5 block text-xs text-muted">Set here (code picks {row.feature.codeModel})</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </section>

      {failures.length ? (
        <section className="rounded-xl border border-line bg-white p-4">
          <h2 className="text-sm font-semibold">Recent failures</h2>
          <ul className="mt-2 divide-y divide-line text-sm">
            {failures.map((call) => (
              <li key={call.id} className="flex flex-wrap items-baseline gap-x-3 py-2">
                <Link href={`/ai-models/calls/${call.id}`} className="font-medium hover:underline">
                  {call.feature}
                </Link>
                <span className="font-mono text-xs text-muted">{call.model}</span>
                <span className="text-xs text-muted">{call.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC</span>
                <span className="w-full truncate text-xs text-[#912018]">{call.error}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
