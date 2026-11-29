import { PERIOD_LABELS, PERIODS, type PeriodKey, type Stats } from "../../../../../../modules/performance/record-stats";
import { pct, signedPct, toneClass } from "./data";

/** Periods across, measures down: the summary table every publication shows. */
export function StatsTable({ stats, weighted, compact = false, showBench = false }: { stats: Record<PeriodKey, Stats>; weighted: boolean; compact?: boolean; showBench?: boolean }) {
  const rows: { label: string; title?: string; cell: (s: Stats) => React.ReactNode }[] = [
    { label: "Trades opened", title: "Trades opened in the period, open or since closed", cell: (s) => s.opened },
    { label: "Closed trades", cell: (s) => s.closed },
    { label: "Winners", cell: (s) => s.winners },
    { label: "Win rate", cell: (s) => pct(s.winRate) },
    ...(weighted
      ? [
          { label: "Weighted avg. return", title: "Each trade counted by its weight", cell: (s: Stats) => <span className={`font-semibold ${toneClass(s.weightedAvgReturn)}`}>{signedPct(s.weightedAvgReturn)}</span> },
          { label: "Avg. return (unweighted)", cell: (s: Stats) => <span className={toneClass(s.avgReturn)}>{signedPct(s.avgReturn)}</span> },
        ]
      : [{ label: "Average return", title: "Mean return per closed trade", cell: (s: Stats) => <span className={`font-semibold ${toneClass(s.avgReturn)}`}>{signedPct(s.avgReturn)}</span> }]),
    ...(showBench ? [{ label: "S&P same days (avg.)", title: "The benchmark over each trade's own days, averaged", cell: (s: Stats) => <span className="text-muted">{signedPct(s.benchAvgReturn)}</span> }] : []),
    { label: "Avg. days held", cell: (s) => (s.avgDaysHeld == null ? "—" : Math.round(s.avgDaysHeld)) },
  ];
  return (
    <div className="overflow-x-auto">
      <table className={`w-full min-w-[620px] tabular-nums ${compact ? "text-[13px]" : "text-sm"}`}>
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted">
            <th className="py-2 pr-3 font-medium" />
            {PERIODS.map((p) => (
              <th key={p} className="px-3 py-2 text-right font-medium">
                {PERIOD_LABELS[p]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-b border-line/70 last:border-0">
              <th scope="row" className="py-2 pr-3 text-left font-medium" title={r.title}>
                {r.label}
              </th>
              {PERIODS.map((p) => (
                <td key={p} className="px-3 py-2 text-right">
                  {r.cell(stats[p])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SourceBadge({ source }: { source: string }) {
  const styles: Record<string, string> = {
    AIRTABLE: "bg-[#dbe7ff] text-[#1e3a8a]",
    GSHEET: "bg-[#ecfdf3] text-[#067647]",
    NONE: "bg-canvas text-muted",
  };
  const labels: Record<string, string> = { AIRTABLE: "Airtable", GSHEET: "Google Sheet", NONE: "Not tracked" };
  return <span className={`inline-flex rounded-md px-2 py-0.5 text-xs font-semibold ${styles[source] ?? styles.NONE}`}>{labels[source] ?? "Not set"}</span>;
}

export function SyncState({ ok, at, message }: { ok: boolean | null; at: Date | null; message: string | null }) {
  if (!at) return <span className="text-muted">Never synced</span>;
  const ago = minutesAgo(at);
  return (
    <span className="text-sm" title={message ?? undefined}>
      <span className={`font-semibold ${ok ? "text-[#067647]" : "text-[#b42318]"}`}>{ok ? "OK" : "Failed"}</span> <span className="text-muted">· {ago}</span>
    </span>
  );
}

export function minutesAgo(at: Date): string {
  const minutes = Math.max(0, Math.round((Date.now() - at.getTime()) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}
