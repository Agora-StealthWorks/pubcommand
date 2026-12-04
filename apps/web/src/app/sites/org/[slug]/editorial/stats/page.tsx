import Link from "next/link";
import { notFound } from "next/navigation";
import { TableScroll } from "@/components/table-scroll";
import { calendarPage } from "@/features/calendar/context";
import { listPublications } from "@/features/calendar/data";
import { matchedRange } from "@/features/calendar/send-stats";
import { sendStatsAccess } from "@/features/calendar/send-stats-access";
import { NoSendData, PubChip } from "@/features/calendar/ui";
import { formatStat } from "../../../../../../../../../modules/editorial/analytics";
import { addDays, fmtDay, fmtDayFull, isDay, todayIn } from "../../../../../../../../../modules/editorial/dates";

const PERIODS = [7, 30, 90] as const;

/**
 * Send stats: the brand's publications' sends from Reporting → Mailings, each with the issue it matched (mail date +
 * publication, subject line as the tie-breaker). Sends with no issue show "No issue" so a missing issue is easy to spot.
 */
export default async function StatsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ days?: string; to?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const ctx = await calendarPage(slug);
  if (!ctx) notFound();
  const access = await sendStatsAccess(slug);
  if (!access.ok) return <NoSendData reason={access.reason} />;
  const days = PERIODS.find((p) => String(p) === query.days) ?? 30;
  const to = isDay(query.to) ? query.to : todayIn();
  const from = addDays(to, -(days - 1));
  const [range, publications] = await Promise.all([
    matchedRange({ organizationId: ctx.resolved.id, brandId: ctx.brand.id, market: access.market, from, to }),
    listPublications(ctx.resolved.id, ctx.brand.id, true),
  ]);
  const color = new Map(publications.map((p) => [p.code.toUpperCase(), p.color]));
  const issues = new Map(range.issues.map((i) => [i.id, i]));
  const sends = [...range.sends].sort((a, b) => b.day.localeCompare(a.day) || b.mailed - a.mailed);
  const matched = sends.filter((s) => range.issueOf.has(s.id)).length;
  const planned = range.issues.filter((i) => i.mailDate && i.mailDate <= todayIn()).length;

  return (
    <div className="max-w-5xl space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold">Send stats</h2>
          <p className="text-sm text-muted">
            {fmtDayFull(from)} to {fmtDayFull(to)} · {sends.length} sends, {matched} matched to an issue · {range.byIssue.size} of {planned} mailed issues have stats
          </p>
        </div>
        <nav className="flex flex-wrap gap-1" aria-label="Period">
          {PERIODS.map((p) => (
            <Link
              key={p}
              href={`/editorial/stats?days=${p}`}
              className={`inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium ${p === days ? "bg-accent text-white" : "border border-line bg-white hover:bg-canvas"}`}
            >
              Last {p} days
            </Link>
          ))}
        </nav>
      </div>
      <details className="rounded-xl border border-line bg-white p-4 text-sm">
        <summary className="cursor-pointer font-semibold">How sends match issues</summary>
        <p className="mt-2 text-muted">
          Results come from Reporting → Mailings (the daily mailing sheet, read each morning). A send belongs to an issue when it went out on the issue&apos;s mail date
          for the issue&apos;s publication; when a publication mails twice in a day, the subject line decides. A publication only gets its sends once it is linked
          in the Publications registry (or carries the same pub code there). Rates are worked out from the totals.
        </p>
      </details>
      <TableScroll>
        <table className="w-full text-left text-sm sm:min-w-[760px]">
          <thead className="text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-2 py-2">Send</th>
              <th className="px-2 py-2">Issue</th>
              <th className="hidden whitespace-nowrap px-2 py-2 text-right sm:table-cell">Mailed</th>
              <th className="hidden whitespace-nowrap px-2 py-2 text-right sm:table-cell">Open</th>
              <th className="hidden whitespace-nowrap px-2 py-2 text-right sm:table-cell">Click</th>
              <th className="hidden whitespace-nowrap px-2 py-2 text-right sm:table-cell">Revenue</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line align-top">
            {sends.map((s) => {
              const issueId = range.issueOf.get(s.id);
              const issue = issueId ? issues.get(issueId) : undefined;
              return (
                <tr key={s.id}>
                  <td className="px-2 py-2">
                    <Link href={`/reporting/mailings/${s.id}`} className="flex items-center gap-2 font-medium hover:text-accent">
                      <PubChip code={s.pubCode} color={color.get(s.pubCode)} />
                      <span className="break-words [overflow-wrap:anywhere]">{s.subject || "(no subject)"}</span>
                    </Link>
                    <p className="mt-0.5 text-xs text-muted">
                      {fmtDay(s.day)} · {s.listCode}
                      {s.campaignType ? ` · ${s.campaignType}` : ""}
                    </p>
                    <p className="mt-0.5 text-xs tabular-nums text-muted sm:hidden">
                      {formatStat(s.mailed, "count")} mailed · {formatStat(s.mailed ? s.opens / s.mailed : null, "pct")} open · {formatStat(s.mailed ? s.clicks / s.mailed : null, "pct")} click ·{" "}
                      {formatStat(s.revenueCents / 100, "usd")}
                    </p>
                  </td>
                  <td className="px-2 py-2">
                    {issue ? (
                      <Link href={`/editorial/issues/${issue.id}`} className="break-words [overflow-wrap:anywhere] font-medium text-accent">
                        {issue.title}
                      </Link>
                    ) : (
                      <span className="text-muted">No issue</span>
                    )}
                  </td>
                  <td className="hidden whitespace-nowrap px-2 py-2 text-right tabular-nums sm:table-cell">{formatStat(s.mailed, "count")}</td>
                  <td className="hidden whitespace-nowrap px-2 py-2 text-right tabular-nums sm:table-cell">{formatStat(s.mailed ? s.opens / s.mailed : null, "pct")}</td>
                  <td className="hidden whitespace-nowrap px-2 py-2 text-right tabular-nums sm:table-cell">{formatStat(s.mailed ? s.clicks / s.mailed : null, "pct")}</td>
                  <td className="hidden whitespace-nowrap px-2 py-2 text-right tabular-nums sm:table-cell">{formatStat(s.revenueCents / 100, "usd")}</td>
                </tr>
              );
            })}
            {sends.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-2 py-6 text-center text-sm text-muted">
                  No sends for {ctx.brand.name}&apos;s publications in this period. Check that its publications are linked in the Publications registry.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </TableScroll>
    </div>
  );
}
