import { Badge } from "@pubcommand/ui";
import { fmtMoney, fmtNumber } from "@/features/promos/insights-view";
import { DIRECTORY_TIER_LABELS, DIRECTORY_TIER_TONE, formatMailDate } from "../directory-core";
import type { PromoReportingResult } from "../reporting-results";
import { RERUN_NOTE, ordinal, shortDate } from "./format";

/**
 * Real-world results from Reporting (reporting-results.ts): the same-list pull grade and percentile, first-30-day
 * orders and revenue (owner organization only: `result.money` is null for anyone else), lists, mail dates and the first
 * and last sale. Server component; display only.
 */
export function ReportingResults({ result, showMoney, compact = false }: { result: PromoReportingResult; showMoney: boolean; compact?: boolean }) {
  const pull = result.pull;
  const [first, ...later] = result.mailMonths;
  const money = showMoney ? result.money : null;
  const stats: [string, string][] = [
    ...(money
      ? ([
          ["Orders, first 30 days", fmtNumber(money.orders)],
          ["Revenue, first 30 days", fmtMoney(money.revenue)],
          ["Orders, all time", fmtNumber(money.ordersAll)],
          ["Revenue, all time", fmtMoney(money.revenueAll)],
        ] as [string, string][])
      : []),
    ["Lists", fmtNumber(result.lists)],
    ["Mail date", first ? formatMailDate(first) : "Not in Reporting"],
    // First and last sale only on the owner organization's own page.
    ...(showMoney && result.firstSale && result.lastSale
      ? ([
          ["First sale", shortDate(result.firstSale)],
          ["Last sale", shortDate(result.lastSale)],
        ] as [string, string][])
      : []),
  ];
  return (
    <section className={`rounded-xl border border-line bg-white ${compact ? "p-4" : "p-5"}`} aria-label="Real-world results from Reporting">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Real-world results</h2>
        <span className="text-xs text-muted">From Reporting · {result.codes.join(", ")}</span>
      </div>
      {pull ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <Badge tone={DIRECTORY_TIER_TONE[pull.tier]} title="How it pulled against promos sent to the same lists">
            {pull.grade ? `${pull.grade} · ` : ""}
            {DIRECTORY_TIER_LABELS[pull.tier]}
          </Badge>
          <span>
            {ordinal(Math.round(pull.rank * 100))} percentile of {pull.bucket === "back_end" ? "back-end" : "front-end"} promos, against promos sent to the same{" "}
            {pull.lists} lists (measured {shortDate(pull.measured)}).
          </span>
        </div>
      ) : (
        <p className="mt-2 text-sm text-muted">Same-list pull not measured yet: it needs 30 days of sales on at least 3 lists.</p>
      )}
      {pull?.rerun ? <p className="mt-1 text-xs text-[#93370d]">{RERUN_NOTE}</p> : null}
      <dl className={`mt-4 grid grid-cols-2 gap-3 ${compact ? "" : "sm:grid-cols-3 lg:grid-cols-6"}`}>
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-lg border border-line px-3 py-2">
            <dt className="text-[11px] text-muted">{label}</dt>
            <dd className="mt-0.5 font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {later.length ? <p className="mt-2 text-sm">Mailed again: {later.map(formatMailDate).join(", ")}</p> : null}
      <p className="mt-2 text-xs text-muted">
        From Reporting&apos;s sales{showMoney && result.rows != null ? ` (${fmtNumber(result.rows)} rows)` : ""}, matched by creative code with spaces and punctuation ignored.
        {money
          ? " Orders and revenue count your own publications' sales in the 30 days from the first sale, and all time (every sale so far), and are shown only to your organization."
          : showMoney
            ? " Orders and revenue are shown only for your own publications' sales."
            : " Never revenue or orders."}
      </p>
    </section>
  );
}
