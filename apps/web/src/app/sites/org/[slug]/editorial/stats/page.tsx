import Link from "next/link";
import { notFound } from "next/navigation";
import { TableScroll } from "@/components/table-scroll";
import { calendarPage } from "@/features/calendar/context";
import { listPublications } from "@/features/calendar/data";
import { matchedRange, MAX_LISTED_SENDS } from "@/features/calendar/send-stats";
import { PeriodSelect } from "@/features/calendar/period-select";
import { sendStatsAccess } from "@/features/calendar/send-stats-access";
import { NoSendData, PubChip } from "@/features/calendar/ui";
import { formatStat } from "../../../../../../../../../modules/editorial/analytics";
import { addDays, fmtDay, fmtDayFull, isDay, todayIn } from "../../../../../../../../../modules/editorial/dates";

const PERIODS = [7, 30, 90] as const;
const PAGE_SIZE = 100;

/**
 * Send stats: the brand's publications' sends from Reporting → Mailings, each with the issue it matched (mail date +
 * publication, subject line as the tie-breaker). Sends with no issue show "No issue" so a missing issue is easy to spot.
 */
export default async function StatsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ days?: string; to?: string; page?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const ctx = await calendarPage(slug);
  if (!ctx) notFound();
  const access = await sendStatsAccess(slug);
  if (!access.ok) return <NoSendData reason={access.reason} fix={access.fix} />;
  const days = PERIODS.find((p) => String(p) === query.days) ?? 30;
  const to = isDay(query.to) ? query.to : todayIn();
  const from = addDays(to, -(days - 1));
  const [range, publications] = await Promise.all([
    matchedRange({ organizationId: ctx.resolved.id, brandId: ctx.brand.id, market: access.market, from, to }),
    listPublications(ctx.resolved.id, ctx.brand.id, true),
  ]);
  const color = new Map(publications.map((p) => [p.code.toUpperCase(), p.color]));
  // The send's code is upper case; "Add issue" needs the Calendar's own spelling.
  const setupCode = new Map(publications.map((p) => [p.code.toUpperCase(), p.code]));
  const issues = new Map(range.issues.map((i) => [i.id, i]));
  const all = range.sends; // newest first
  const matched = all.filter((s) => range.bySend.has(s.id)).length;
  const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Number.parseInt(query.page ?? "", 10) || 1));
  const sends = all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const pageHref = (n: number) => {
    const qs = new URLSearchParams({ days: String(days) });
    if (isDay(query.to)) qs.set("to", query.to);
    if (n > 1) qs.set("page", String(n));
    return `/editorial/stats?${qs.toString()}`;
  };
  const planned = range.issues.filter((i) => i.mailDate && i.mailDate <= todayIn()).length;

  return (
    <div className="max-w-5xl space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold">Send stats</h2>
          <p className="text-sm text-muted">
            {fmtDayFull(from)} to {fmtDayFull(to)} · {all.length} sends, {matched} matched to an issue · {range.byIssue.size} of {planned} mailed issues have stats
          </p>
        </div>
        <PeriodSelect name="days" value={String(days)} options={PERIODS.map((p) => ({ value: String(p), label: `Last ${p} days` }))} keep={{ to: isDay(query.to) ? query.to : undefined }} />
      </div>
      <details className="rounded-xl border border-line bg-white p-4 text-sm">
        <summary className="cursor-pointer font-semibold">How sends match issues</summary>
        <p className="mt-2 text-muted">
          Results come from Reporting → Mailings (the daily mailing sheet, read each morning). A send belongs to an issue when it went out on the issue&apos;s mail date
          for the issue&apos;s publication; when a publication mails twice in a day, the subject line decides. A publication only gets its sends once it is linked
          in the Publications registry (or carries the same pub code there). Rates are worked out from the totals.
        </p>
      </details>
      {range.capped ? (
        <p className="rounded-md border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]">
          Showing the latest {MAX_LISTED_SENDS.toLocaleString("en-US")} sends. Pick a shorter period to see older ones.
        </p>
      ) : null}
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
              const issueId = range.bySend.get(s.id);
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
                      <span className="text-muted">
                        No issue
                        {ctx.canWrite ? (
                          <>
                            {" · "}
                            <Link href={`/editorial/issues/new?date=${s.day}&pub=${encodeURIComponent(setupCode.get(s.pubCode) ?? s.pubCode)}`} className="font-medium text-accent">
                              Add issue
                            </Link>
                          </>
                        ) : null}
                      </span>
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
      {pages > 1 ? (
        <nav className="flex flex-wrap items-center justify-between gap-2 text-sm" aria-label="Pages">
          {page > 1 ? (
            <Link href={pageHref(page - 1)} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 font-medium hover:bg-canvas">
              ‹ Newer
            </Link>
          ) : (
            <span />
          )}
          <span className="text-muted">
            Page {page} of {pages}
          </span>
          {page < pages ? (
            <Link href={pageHref(page + 1)} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 font-medium hover:bg-canvas">
              Older ›
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </div>
  );
}
