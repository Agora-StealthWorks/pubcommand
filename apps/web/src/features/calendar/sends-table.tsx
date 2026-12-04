import Link from "next/link";
import { TableScroll } from "@/components/table-scroll";
import { formatStat } from "../../../../../modules/editorial/analytics";
import { fmtDay } from "../../../../../modules/editorial/dates";
import { MAX_LISTED_SENDS, type MatchedRange } from "./send-stats";
import { PubChip, Section } from "./ui";

export const SENDS_PAGE_SIZE = 100;

/**
 * Analytics → Sends: the brand's publications' sends from Reporting → Mailings in the page's period, newest first,
 * each with the issue it matched (mail date + publication, subject line as the tie-breaker), 100 per page. A send with
 * no issue shows "No issue" and, for people who can edit, an "Add issue" link with the date and publication filled in.
 */
export function SendsTable({
  range,
  page: requested,
  pageHref,
  canWrite,
  brandName,
  publications,
}: {
  range: MatchedRange;
  page: number;
  pageHref: (page: number) => string;
  canWrite: boolean;
  brandName: string;
  publications: { code: string; color: string }[];
}) {
  const color = new Map(publications.map((p) => [p.code.toUpperCase(), p.color]));
  // The send's code is upper case; "Add issue" needs the Calendar's own spelling.
  const setupCode = new Map(publications.map((p) => [p.code.toUpperCase(), p.code]));
  const issues = new Map(range.issues.map((i) => [i.id, i]));
  const all = range.sends; // newest first
  const matched = all.filter((s) => range.bySend.has(s.id)).length;
  const pages = Math.max(1, Math.ceil(all.length / SENDS_PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, requested));
  const sends = all.slice((page - 1) * SENDS_PAGE_SIZE, page * SENDS_PAGE_SIZE);

  return (
    <Section title={`Sends · ${all.length.toLocaleString("en-US")}`}>
      <p className="mb-3 text-sm text-muted">
        {matched.toLocaleString("en-US")} matched to an issue. A send belongs to an issue when it went out on the issue&apos;s mail date for the issue&apos;s
        publication; when a publication mails twice in a day, the subject line decides.
      </p>
      {range.capped ? (
        <p className="mb-3 rounded-md border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]">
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
                        {canWrite ? (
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
                  No sends for {brandName}&apos;s publications in this period. Check that its publications are linked in the Publications registry.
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
    </Section>
  );
}
