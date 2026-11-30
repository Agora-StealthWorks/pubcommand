import { Badge, Button } from "@pubcommand/ui";
import Link from "next/link";
import { AutoRefresh } from "@/features/promos/auto-refresh";
import { COPY_LAB_PATH, HONEST_LINE, separatorLabel } from "../copy-lab";
import type { ComparisonStatus, listComparisons, loadComparison } from "../copy-lab-data";
import type { StoredVariant } from "../copy-lab-run";
import { BAND_LABEL, BAND_TONE, BUCKET_LABEL, monthLabel, toPercentile } from "./format";
import type { PromoFormAction } from "./data";

type Listed = Awaited<ReturnType<typeof listComparisons>>[number];
type Loaded = NonNullable<Awaited<ReturnType<typeof loadComparison>>>;

export function HonestLine() {
  return <p className="rounded-md border border-[#c7d7fe] bg-[#eef4ff] px-3 py-2 text-sm text-[#1e3a8a]">{HONEST_LINE}</p>;
}

function StatusBadge({ status, tooClose }: { status: ComparisonStatus; tooClose: boolean }) {
  if (status.kind === "running") return <Badge tone="warn">Running</Badge>;
  if (status.kind === "failed") return <Badge tone="danger">Failed</Badge>;
  if (status.kind === "stalled") return <Badge tone="danger">Did not finish</Badge>;
  return tooClose ? <Badge tone="warn">Too close to call</Badge> : <Badge tone="ok">Ranked</Badge>;
}

/** The comparisons list. */
export function ComparisonList({ rows, record }: { rows: Listed[]; record: { recorded: number; won: number } }) {
  return (
    <div className="space-y-3">
      {record.recorded ? (
        <p className="text-sm text-muted">
          Split-test winners recorded: {record.recorded}. The tool&apos;s top pick won {record.won} of {record.recorded}.
        </p>
      ) : null}
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white">
        {rows.map((row) => (
          <li key={row.id}>
            <Link href={`${COPY_LAB_PATH}/${row.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-canvas">
              <span className="min-w-0 flex-1">
                <span className="pc-break block font-medium">{row.title}</span>
                <span className="block text-xs text-muted">
                  {row.createdAt.toISOString().slice(0, 10)} · {row.variants} variants{row.product ? ` · ${row.product}` : ""}
                  {row.topLabel && !row.tooClose ? ` · top pick ${row.topLabel}` : ""}
                  {row.winner ? ` · split-test winner ${row.winner}` : ""}
                </span>
              </span>
              <StatusBadge status={row.status} tooClose={row.tooClose} />
            </Link>
          </li>
        ))}
        {rows.length === 0 ? <li className="px-4 py-6 text-sm text-muted">No comparisons yet. Start one to rank your drafts before you split-test them.</li> : null}
      </ul>
    </div>
  );
}

function arrow(edge: number) {
  return edge > 0 ? <span className="text-[#067647]" aria-label="helps">▲</span> : <span className="text-[#b42318]" aria-label="hurts">▼</span>;
}

/** One comparison: progress, or the ranked variants with bands and their separating answers. */
export function ComparisonResult({ data, writable, actions }: { data: Loaded; writable: boolean; actions: { record: PromoFormAction; rerun: PromoFormAction } }) {
  const { row, variants, status, settings, run1, run2 } = data;
  const ranked = [...variants].sort((a, b) => (a.result?.rank ?? 99) - (b.result?.rank ?? 99));
  const pastPromos = settings?.pastPromos ?? 0;
  const meta = [
    `${variants.length} variants`,
    settings ? BUCKET_LABEL[settings.bucket] : null,
    settings?.mailMonth ? `mails ${monthLabel(settings.mailMonth)}` : null,
    status.kind === "done" ? (pastPromos ? `ranked against each other and ${pastPromos} past ${row.product} promos` : "ranked against each other") : null,
  ].filter(Boolean);

  return (
    <div className="space-y-4">
      <header>
        <p className="text-sm">
          <Link href={COPY_LAB_PATH} className="text-accent hover:underline">← Copy lab</Link>
        </p>
        <h1 className="pc-break mt-1 text-2xl font-semibold tracking-tight">{row.title}</h1>
        <p className="mt-1 text-sm text-muted">{meta.join(" · ")}</p>
      </header>
      <HonestLine />

      {status.kind === "running" ? (
        <div className="flex items-center gap-3 rounded-xl border border-[#c7d7fe] bg-[#eef4ff] px-4 py-3 text-sm text-[#1e3a8a]">
          <span className="h-3 w-3 animate-spin rounded-full border-2 border-[#1e3a8a] border-t-transparent" aria-hidden />
          {status.step}… <AutoRefresh />
        </div>
      ) : null}
      {status.kind === "failed" || status.kind === "stalled" ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#fecdca] bg-[#fef3f2] px-4 py-3 text-sm text-[#912018]">
          <span>{status.kind === "failed" ? `The comparison failed: ${status.reason}` : "This comparison did not finish (the server restarted). Run it again; stored readings are reused."}</span>
          {writable ? (
            <form action={actions.rerun}>
              <input type="hidden" name="comparisonId" value={row.id} />
              <Button type="submit" size="sm" variant="secondary">Run it again</Button>
            </form>
          ) : null}
        </div>
      ) : null}

      {status.kind === "done" ? (
        <>
          <ol className="space-y-3">
            {ranked.map((v) => (
              <VariantCard key={v.key} variant={v} winner={row.splitTestWinner === v.key} />
            ))}
          </ol>
          <p className="rounded-md border border-line bg-white px-3 py-2 text-sm">
            {row.tooClose ? (
              <>
                <strong>Too close to call.</strong>{" "}
                {run1.order && run2.order ? `The two judge runs (order shuffled) put different variants first: ${run1.order[0]} and ${run2.order[0]}.` : "Only one judge run answered, so the top pick is not confirmed."} Split-test the top two.
              </>
            ) : (
              <>Both judge runs (order shuffled) agree on {run1.order?.[0]} first.</>
            )}
          </p>
          <SideBySide variants={ranked} />
          <WinnerForm comparisonId={row.id} variants={variants} winner={row.splitTestWinner} recordedAt={row.recordedAt} writable={writable} action={actions.record} />
        </>
      ) : null}
    </div>
  );
}

function VariantCard({ variant: v, winner }: { variant: StoredVariant; winner: boolean }) {
  const r = v.result;
  const tone = r ? BAND_TONE[r.band] : null;
  return (
    <li className="flex flex-wrap items-start gap-3 rounded-xl border border-line bg-white p-4">
      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#eef2ff] text-lg font-bold text-[#1e3a8a]" aria-label={`Rank ${r?.rank ?? "?"}`}>
        {r?.rank ?? "–"}
      </span>
      <div className="min-w-0 flex-1">
        <p className="pc-break font-semibold">
          {v.key} · {v.label} {winner ? <Badge tone="ok">split-test winner</Badge> : null}
        </p>
        <p className="text-xs text-muted">{v.words.toLocaleString("en-US")} words read</p>
        {r?.separators.length ? (
          <ul className="mt-2 flex flex-wrap gap-2 text-sm">
            {r.separators.map((s) => (
              <li key={s.factor} className="rounded-full border border-line px-2.5 py-0.5" title={`This variant ${s.value}, others ${s.othersMean} on average`}>
                {arrow(s.edge)} {s.label}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted">No held-rule answer separates it from the others.</p>
        )}
      </div>
      {r && tone ? (
        <div className={`shrink-0 rounded-lg px-3 py-2 text-right ${tone.box}`} title={r.bandSource === "copy" ? "From the model's copy-only parts: second reading, lead reading and counted traits" : "From the head-to-head position"}>
          <p className={`text-lg font-bold leading-none ${tone.text}`}>{BAND_LABEL[r.band]}</p>
          <p className="mt-1 text-xs text-muted">{r.bandSource === "copy" ? `copy ${toPercentile(r.percentile)}th pct` : "head-to-head"}</p>
        </div>
      ) : null}
    </li>
  );
}

/** The separating answers side by side, so the writer sees why. */
function SideBySide({ variants }: { variants: StoredVariant[] }) {
  const factors = [...new Set(variants.flatMap((v) => v.result?.separators.map((s) => s.factor) ?? []))];
  if (!factors.length) return null;
  return (
    <details className="rounded-xl border border-line bg-white p-4" open>
      <summary className="cursor-pointer text-sm font-semibold">The answers side by side</summary>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[420px] text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-1 pr-3 font-semibold">Held rule answer</th>
              {variants.map((v) => (
                <th key={v.key} className="px-2 py-1 text-right font-semibold">{v.key}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {factors.map((f) => (
              <tr key={f} className="border-t border-line">
                <td className="py-1.5 pr-3">{separatorLabel(f)}</td>
                {variants.map((v) => (
                  <td key={v.key} className="px-2 py-1.5 text-right tabular-nums">{v.result?.answers[f] ?? "—"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-muted">Scores are 0–3, averaged over two readings. ▲ helps and ▼ hurts, as found in testing.</p>
      </div>
    </details>
  );
}

function WinnerForm({ comparisonId, variants, winner, recordedAt, writable, action }: { comparisonId: string; variants: StoredVariant[]; winner: string | null; recordedAt: Date | null; writable: boolean; action: PromoFormAction }) {
  return (
    <section className="rounded-xl border border-line bg-white p-4">
      <h2 className="font-semibold">Split-test winner</h2>
      <p className="mt-0.5 text-sm text-muted">
        {winner ? `Recorded ${recordedAt ? recordedAt.toISOString().slice(0, 10) : ""}: ${winner} won.` : "When the split test finishes, record the winner. It trains the next model."}
      </p>
      {writable ? (
        <form action={action} className="mt-3 flex flex-wrap items-end gap-2">
          <input type="hidden" name="comparisonId" value={comparisonId} />
          <select name="winner" defaultValue={winner ?? ""} aria-label="Split-test winner" className="pc-control">
            <option value="">{winner ? "Clear the winner" : "Choose the winner…"}</option>
            {variants.map((v) => (
              <option key={v.key} value={v.key}>
                {v.key} · {v.label}
              </option>
            ))}
          </select>
          <Button type="submit" size="sm">Record split-test winner</Button>
        </form>
      ) : null}
    </section>
  );
}
