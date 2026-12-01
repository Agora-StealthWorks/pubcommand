import { platformCan, PLATFORM_PERMISSIONS } from "@pubcommand/core";
import Link from "next/link";
import { Denied } from "@/components/ui";
import { readSession, readStaff } from "@/lib/auth";
import { TableScroll } from "@/components/table-scroll";
import { nyDate } from "@/features/reporting/fields";
import { aovCents, formatUsd } from "@/features/reporting/format";
import { captureStatus, FILTER_KEYS, GROUPS, filterOptions, PAGE_SIZE, parseView, salesReport, viewParams, type SalesView, type SortKey } from "@/features/reporting/queries";
import { SalesFilterBar } from "@/features/reporting/filter-bar";
import { promosForCreativeCodes, type CodePromoLink } from "@/features/reporting/promo-links";
import { SalesRows } from "@/features/reporting/sales-rows";
import { normalizeCode } from "../../../../../../../modules/promo-studio/performance";

export const dynamic = "force-dynamic";

const th = "whitespace-nowrap px-3 py-2 text-left text-xs font-semibold text-muted";

function SortHead({ view, sortKey, label, right }: { view: SalesView; sortKey: SortKey; label: string; right?: boolean }) {
  const active = view.sort === sortKey;
  const dir = active && view.dir === "desc" ? "asc" : active ? "desc" : sortKey === "key" || sortKey === "pub" ? "asc" : "desc";
  return (
    <th scope="col" className={`${th} ${right ? "text-right" : ""}`} aria-sort={active ? (view.dir === "asc" ? "ascending" : "descending") : undefined}>
      <Link href={`/reporting?${viewParams(view, { sort: sortKey, dir, page: 1 })}`} className={`inline-flex min-h-8 items-center gap-1 hover:text-ink ${active ? "text-ink" : ""}`}>
        {label} <span aria-hidden="true">{active ? (view.dir === "asc" ? "▲" : "▼") : "↕"}</span>
      </Link>
    </th>
  );
}

function dayLabel(day: string | null): string {
  return day ? new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "—";
}

export default async function ReportingSalesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Checked here too: a layout's check does not cover a page rendered on its own.
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewReporting)) return <Denied />;
  const view = parseView(await searchParams);
  const [{ rows, totals }, options, status] = await Promise.all([salesReport(view), filterOptions(view.filters), captureStatus()]);
  const creative = view.group === "creative";
  // Codes put through Promo Analyzer → their promo record, one query for the page. The console sees every organization's.
  const linked = creative ? await promosForCreativeCodes(rows.map((row) => row.key), { organizationId: null }) : new Map<string, CodePromoLink>();
  const promoLinks: Record<string, CodePromoLink> = {};
  for (const row of rows) {
    const link = linked.get(normalizeCode(row.key));
    if (link) promoLinks[row.key] = link;
  }
  const now = new Date();
  const yesterday = nyDate(now, -1);
  const hourET = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(now));
  const pages = Math.max(1, Math.ceil(totals.groups / PAGE_SIZE));
  const aov = aovCents(totals.revenueCents, totals.orders);
  const kpis = [
    ["Orders", totals.orders.toLocaleString("en-US")],
    ["Batch revenue", formatUsd(totals.revenueCents)],
    ["Average order value", aov == null ? "—" : formatUsd(aov)],
    [GROUPS.find((g) => g.key === view.group)!.plural, totals.groups.toLocaleString("en-US")],
  ];
  return (
    <div className="min-w-0">
      <SalesFilterBar
        view={{ from: view.filters.from, to: view.filters.to, ptype: view.filters.ptype, group: view.group, sort: view.sort, dir: view.dir, selected: Object.fromEntries(FILTER_KEYS.map((f) => [f.key, view.filters[f.key]])) }}
        options={options}
        status={{
          text: status.lastDate
            ? `Sales saved ${dayLabel(status.firstDate)} – ${dayLabel(status.lastDate)}${status.lastDate < yesterday ? " · yesterday is missing" : ""}`
            : "No sales saved yet",
          warn: Boolean(status.lastDate && status.lastDate < yesterday && hourET >= 11),
        }}
      />
      <div className="my-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map(([label, value]) => (
          <div key={label} className="min-w-0 rounded-xl border border-line bg-white px-4 py-3">
            <div className="text-xs text-muted">{label}</div>
            <div className="mt-0.5 truncate text-xl font-semibold tabular-nums tracking-tight">{value}</div>
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-line bg-white">
        <TableScroll>
          <table className="w-full min-w-[36rem] border-collapse text-sm">
            <thead className="border-b border-line bg-canvas">
              <tr>
                {creative ? <SortHead view={view} sortKey="key" label="Creative code" /> : null}
                {creative ? <SortHead view={view} sortKey="mail" label="Mail date" /> : null}
                {view.group === "affiliate" ? <SortHead view={view} sortKey="key" label="Affiliate" /> : <SortHead view={view} sortKey="pub" label="Pub" />}
                <SortHead view={view} sortKey="orders" label="Orders" right />
                <SortHead view={view} sortKey="revenue" label="Batch revenue" right />
                <SortHead view={view} sortKey="aov" label="AOV" right />
              </tr>
            </thead>
            <SalesRows key={viewParams(view).toString()} rows={rows} group={view.group} query={viewParams(view).toString()} promoLinks={promoLinks} />
          </table>
        </TableScroll>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2 text-xs text-muted">
          <span>Click a row to see its breakdown. AOV = Batch revenue ÷ Orders.{creative ? " ◆ next to a code: it is in Promo Analyzer (click to open the promo)." : ""}</span>
          {pages > 1 ? (
            <span className="flex items-center gap-2">
              {view.page > 1 ? <Link className="font-semibold text-accent" href={`/reporting?${viewParams(view, { page: view.page - 1 })}`}>← Previous</Link> : null}
              <span>Page {view.page} of {pages}</span>
              {view.page < pages ? <Link className="font-semibold text-accent" href={`/reporting?${viewParams(view, { page: view.page + 1 })}`}>Next →</Link> : null}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
