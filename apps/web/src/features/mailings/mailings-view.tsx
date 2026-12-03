import Link from "next/link";
import { TableScroll } from "@/components/table-scroll";
import { formatUsd } from "../reporting/format";
import { promosForCreativeCodes, type CodePromoLink } from "../reporting/promo-links";
import type { MarketKey } from "../reporting/view-options";
import { MailingsFilterBar } from "./filter-bar";
import { MailingRows } from "./mailing-rows";
import { rpm } from "./view-options";
import { MAIL_PAGE_SIZE, mailFilterOptions, mailingsReport, mailingsSaved, mailViewParams, offersOfSends, parseMailView, type MailOffer, type MailView } from "./queries";
import { MAIL_FILTERS, MAIL_GROUPS, pct, type MailSortKey } from "./view-options";

const th = "whitespace-nowrap px-3 py-2 text-left text-xs font-semibold text-muted";

function SortHead({ view, sortKey, label, right }: { view: MailView; sortKey: MailSortKey; label: string; right?: boolean }) {
  const active = view.sort === sortKey;
  const dir = active && view.dir === "desc" ? "asc" : active ? "desc" : sortKey === "key" ? "asc" : "desc";
  return (
    <th scope="col" className={`${th} ${right ? "text-right" : ""}`} aria-sort={active ? (view.dir === "asc" ? "ascending" : "descending") : undefined}>
      <Link href={`/reporting/mailings?${mailViewParams(view, { sort: sortKey, dir, page: 1 })}`} className={`inline-flex min-h-8 items-center gap-1 hover:text-ink ${active ? "text-ink" : ""}`}>
        {label} <span aria-hidden="true">{active ? (view.dir === "asc" ? "▲" : "▼") : "↕"}</span>
      </Link>
    </th>
  );
}

const dayLabel = (day: string | null) => (day ? new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "—");

/**
 * Reporting → Mailings: Agora's results for every email send. The console sees every market (All / Financial /
 * Health); an organization sees every sender's sends in its own market only (`lockMarket`). `viewerOrgId` only limits
 * the ◆ Promo Analyzer marks to promos the viewer can open (null: the console).
 */
export async function MailingsReport({ params, viewerOrgId, market = "all", lockMarket = false }: { params: Record<string, string | string[] | undefined>; viewerOrgId: string | null; market?: MarketKey; lockMarket?: boolean }) {
  const view = parseMailView(params, { market, lockMarket });
  const [{ rows, totals }, options, saved] = await Promise.all([mailingsReport(view), mailFilterOptions(view.filters), mailingsSaved()]);
  const send = view.group === "send";
  const offerList = send ? await offersOfSends(rows.map((r) => r.key)) : [];
  const offers: Record<string, MailOffer[]> = {};
  for (const o of offerList) (offers[o.sendId] ??= []).push(o);
  const linked = offerList.length ? await promosForCreativeCodes(offerList.map((o) => o.codeKey), { organizationId: viewerOrgId }) : new Map<string, CodePromoLink>();
  const promoLinks: Record<string, CodePromoLink> = Object.fromEntries(linked);
  const pages = Math.max(1, Math.ceil(totals.groups / MAIL_PAGE_SIZE));
  const drill = mailViewParams(view, { group: "send", page: 1 });
  drill.delete("group");
  const kpis = [
    ["Sends", totals.sends.toLocaleString("en-US")],
    ["Mailed", totals.mailed.toLocaleString("en-US")],
    ["Open rate", pct(totals.mailed ? totals.opens / totals.mailed : null)],
    ["Click rate", pct(totals.mailed ? totals.clicks / totals.mailed : null, 2)],
    ["Revenue", formatUsd(totals.revenueCents)],
    ["Per 1,000 mailed", rpm(totals.revenueCents, totals.mailed)],
  ];
  const firstColumn = send ? "Date" : view.group === "day" ? "Date" : "Sends";
  return (
    <div className="min-w-0">
      <MailingsFilterBar
        view={{ from: view.filters.from, to: view.filters.to, market: view.filters.market, seen: view.filters.seen, group: view.group, sort: view.sort, dir: view.dir, selected: Object.fromEntries(MAIL_FILTERS.map((f) => [f.key, view.filters[f.key]])) }}
        options={options}
        lockedMarket={view.lockedMarket}
        status={saved.last ? `Sends saved ${dayLabel(saved.first)} – ${dayLabel(saved.last)}${saved.readAt ? ` · read ${saved.readAt.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ET` : ""}` : "No sends saved yet"}
      />
      <div className="my-4 grid grid-cols-2 gap-3 lg:grid-cols-6">
        {kpis.map(([label, value]) => (
          <div key={label} className="min-w-0 rounded-xl border border-line bg-white px-4 py-3">
            <div className="text-xs text-muted">{label}</div>
            <div className="mt-0.5 truncate text-xl font-semibold tabular-nums tracking-tight">{value}</div>
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-line bg-white">
        <TableScroll>
          <table className="w-full min-w-[52rem] border-collapse text-sm">
            <thead className="border-b border-line bg-canvas">
              <tr>
                <SortHead view={view} sortKey={send || view.group === "day" ? "date" : "sends"} label={firstColumn} />
                <SortHead view={view} sortKey="key" label={send ? "Subject" : MAIL_GROUPS.find((g) => g.key === view.group)!.label} />
                <SortHead view={view} sortKey="mailed" label="Mailed" right />
                <SortHead view={view} sortKey="open" label="Open rate" right />
                <SortHead view={view} sortKey="click" label="Click rate" right />
                <SortHead view={view} sortKey="revenue" label="Revenue" right />
                <SortHead view={view} sortKey="rpm" label="Per 1,000 mailed" right />
                <th scope="col" className={th}>
                  {send ? "iSpy" : "Seen in iSpy"}
                </th>
              </tr>
            </thead>
            <MailingRows key={mailViewParams(view).toString()} rows={rows} group={view.group} offers={offers} promoLinks={promoLinks} drillQuery={drill.toString()} />
          </table>
        </TableScroll>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2 text-xs text-muted">
          <span>
            {send ? "Click a row to see its offers; click the subject to open the send. " : "Click a name to see its sends. "}
            Rates are total opens or clicks ÷ total mailed. Per 1,000 = revenue per 1,000 mailed.{send ? " ◆ next to an offer: it is in Promo Analyzer." : ""}
          </span>
          {pages > 1 ? (
            <span className="flex items-center gap-2">
              {view.page > 1 ? (
                <Link className="font-semibold text-accent" href={`/reporting/mailings?${mailViewParams(view, { page: view.page - 1 })}`}>
                  ← Previous
                </Link>
              ) : null}
              <span>
                Page {view.page} of {pages}
              </span>
              {view.page < pages ? (
                <Link className="font-semibold text-accent" href={`/reporting/mailings?${mailViewParams(view, { page: view.page + 1 })}`}>
                  Next →
                </Link>
              ) : null}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
