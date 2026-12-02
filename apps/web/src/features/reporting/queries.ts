/**
 * Reporting → Sales queries: one SQL GROUP BY per view, filtered on the server so sorting and totals cover every
 * row, not just the page shown.
 */
import { platformTx } from "@pubcommand/db";
import { nyDate, pubLabel } from "./fields";
import { GROUPS, PUB_TYPES, type Group, type PubTypeKey } from "./view-options";

export { GROUPS, PUB_TYPES, type Group, type PubTypeKey };

export const FILTER_KEYS = [
  { key: "aff", label: "Affiliate", column: "affiliate" },
  { key: "item", label: "Item code", column: "item_code" },
  { key: "cc", label: "Creative code", column: "creative_code" },
  { key: "ct", label: "Channel type", column: "channel_type" },
  { key: "ch", label: "Channel", column: "channel" },
  { key: "ven", label: "Vendor", column: "vendor" },
] as const;

export type FilterKey = (typeof FILTER_KEYS)[number]["key"];
const groupOf = (key: string): Group => GROUPS.find((g) => g.key === key)?.key ?? "creative";
export type SortKey = "key" | "pub" | "mail" | "orders" | "revenue" | "aov";

/**
 * `orgId`: an organization's view (the Reporting app). Only sales whose item code is the pub code of a registry
 * publication of a publisher (or publication) linked to that organization; the same join as the Promo Analyzer's
 * results. Never set from the URL. Null or missing: the console, every row.
 */
export type SalesFilters = { from: string; to: string; ptype: PubTypeKey; orgId?: string | null } & Record<FilterKey, string[]>;

/** SQL (text) for "item_code is one of this organization's pub codes"; `orgParam` is its placeholder ($n). */
export function ownCodesSql(orgParam: string): string {
  return `item_code IN (
    SELECT pub.code FROM ispy_publications pub
    JOIN ispy_publishers pp ON pp.id = pub.publisher_id AND pp.deleted_at IS NULL
    WHERE pub.deleted_at IS NULL AND pub.code IS NOT NULL AND pub.code <> ''
      AND (pub.linked_organization_id = ${orgParam}::uuid OR pp.linked_organization_id = ${orgParam}::uuid))`;
}
export type SalesView = { filters: SalesFilters; group: Group; sort: SortKey; dir: "asc" | "desc"; page: number };

export const PAGE_SIZE = 100;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

type Params = Record<string, string | string[] | undefined>;

const list = (value: string | string[] | undefined) => (Array.isArray(value) ? value : value ? [value] : []).map((v) => v.slice(0, 300)).filter(Boolean).slice(0, 200);
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

/** The URL → a safe view. Default: yesterday (New York), all pub types, grouped by creative code, revenue high to low. */
export function parseView(params: Params, now = new Date()): SalesView {
  let from = one(params.from);
  let to = one(params.to);
  if (!DAY.test(to)) to = nyDate(now, -1);
  if (!DAY.test(from)) from = to;
  if (from > to) [from, to] = [to, from];
  const ptypeText = one(params.ptype);
  const filters = { from, to, ptype: PUB_TYPES.find((t) => t.key === ptypeText)?.key ?? "all" } as SalesFilters;
  for (const f of FILTER_KEYS) filters[f.key] = list(params[f.key]);
  const group = groupOf(one(params.group));
  const sortText = one(params.sort);
  const sort: SortKey = (["key", "pub", "mail", "orders", "revenue", "aov"] as const).find((k) => k === sortText) ?? "revenue";
  const dir = one(params.dir) === "asc" ? "asc" : "desc";
  const page = Math.max(1, Math.min(10_000, Number.parseInt(one(params.page), 10) || 1));
  // Pub view has no separate key column; the Affiliate view has no Pub column.
  // The mail date column is on the creative code view only.
  const fixed: SortKey = group === "pub" && sort === "key" ? "pub" : group === "affiliate" && sort === "pub" ? "key" : group !== "creative" && sort === "mail" ? "revenue" : sort;
  return { filters, group, sort: fixed, dir, page };
}

/** The view → URL params (only what differs from empty). */
export function viewParams(view: SalesView, change: Partial<{ group: Group; sort: SortKey; dir: "asc" | "desc"; page: number }> = {}): URLSearchParams {
  const params = new URLSearchParams();
  params.set("from", view.filters.from);
  params.set("to", view.filters.to);
  for (const f of FILTER_KEYS) for (const value of view.filters[f.key]) params.append(f.key, value);
  if (view.filters.ptype !== "all") params.set("ptype", view.filters.ptype);
  const group = change.group ?? view.group;
  if (group !== "creative") params.set("group", group);
  params.set("sort", change.sort ?? view.sort);
  params.set("dir", change.dir ?? view.dir);
  const page = change.page ?? view.page;
  if (page > 1) params.set("page", String(page));
  return params;
}

/**
 * WHERE clause as text, its values pushed onto `values` ($1, $2…). Text, not Prisma.sql fragments: in the
 * production bundle a composed fragment can arrive as a value (see features/usage/stats.ts). Column names come
 * only from FILTER_KEYS; every value is a parameter.
 */
function where(filters: SalesFilters, values: unknown[]): string {
  const param = (value: unknown) => `$${values.push(value)}`;
  const parts = [`sale_date BETWEEN ${param(filters.from)}::date AND ${param(filters.to)}::date`];
  if (filters.orgId) parts.push(ownCodesSql(param(filters.orgId)));
  for (const f of FILTER_KEYS) {
    if (filters[f.key].length) parts.push(`"${f.column}" = ANY(${param(filters[f.key])}::text[])`);
  }
  const ptype = PUB_TYPES.find((t) => t.key === filters.ptype)?.match;
  if (ptype) parts.push(`lower(regexp_replace(pub_type, '[^A-Za-z0-9]', '', 'g')) = ${param(ptype)}`);
  return parts.join(" AND ");
}

/** mailDate: the earliest Monthly mail date of the row's sales (YYYY-MM-DD), shown for creative codes. */
export type SalesGroupRow = { key: string; pub: string; pubs: number; mailDate: string | null; orders: number; revenueCents: number };
export type SalesTotals = { orders: number; revenueCents: number; groups: number; rows: number };

type RawGroup = { key: string; item_code: string; item_name: string; pubs: bigint; mail_date: Date | null; orders: bigint; revenue: bigint };

export async function salesReport(view: SalesView): Promise<{ rows: SalesGroupRow[]; totals: SalesTotals }> {
  const keyColumn = GROUPS.find((g) => g.key === view.group)!.column;
  const order = {
    key: `"key"`,
    pub: `MIN(item_code)`,
    orders: `SUM(orders)`,
    revenue: `SUM(revenue_cents)`,
    aov: `(SUM(revenue_cents)::numeric / NULLIF(SUM(orders), 0))`,
    mail: `MIN(mail_date)`,
  }[view.sort];
  const dir = view.dir === "asc" ? "ASC NULLS FIRST" : "DESC NULLS LAST";
  const values: unknown[] = [];
  const filter = where(view.filters, values);
  const offset = (view.page - 1) * PAGE_SIZE;
  return platformTx(async (tx) => {
    const rows = await tx.$queryRawUnsafe<RawGroup[]>(
      `SELECT ${keyColumn} AS "key", (ARRAY_AGG(item_code ORDER BY item_code, item_name))[1] AS item_code,
              (ARRAY_AGG(item_name ORDER BY item_code, item_name))[1] AS item_name,
              COUNT(DISTINCT item_code) AS pubs, MIN(mail_date) AS mail_date, SUM(orders)::bigint AS orders, SUM(revenue_cents)::bigint AS revenue
       FROM sales_records WHERE ${filter}
       GROUP BY ${keyColumn}
       ORDER BY ${order} ${dir}, "key" ASC
       LIMIT ${PAGE_SIZE} OFFSET ${offset}`,
      ...values,
    );
    const [sum] = await tx.$queryRawUnsafe<{ orders: bigint | null; revenue: bigint | null; groups: bigint; rows: bigint }[]>(
      `SELECT SUM(orders)::bigint AS orders, SUM(revenue_cents)::bigint AS revenue,
              COUNT(DISTINCT ${keyColumn}) AS groups, COUNT(*) AS rows
       FROM sales_records WHERE ${filter}`,
      ...values,
    );
    return {
      rows: rows.map((r) => ({
        key: r.key,
        pub: pubLabel(r.item_code, r.item_name),
        pubs: Number(r.pubs),
        mailDate: r.mail_date ? r.mail_date.toISOString().slice(0, 10) : null,
        orders: Number(r.orders),
        revenueCents: Number(r.revenue),
      })),
      totals: { orders: Number(sum?.orders ?? 0), revenueCents: Number(sum?.revenue ?? 0), groups: Number(sum?.groups ?? 0), rows: Number(sum?.rows ?? 0) },
    };
  });
}

/** `label` is the creative code (pub view) or the pub (affiliate view). */
export type BreakdownRow = { irisPage1: string; vendor: string; irisLink: string; label: string; orders: number; revenueCents: number };

/** An expanded row: a creative code by IRIS Page 1, Vendor and IRIS link; a pub by creative code; an affiliate by pub. */
export async function salesBreakdown(filters: SalesFilters, group: Group, key: string): Promise<BreakdownRow[]> {
  const values: unknown[] = [];
  const base = where(filters, values);
  values.push(key);
  const filter = `${base} AND ${GROUPS.find((g) => g.key === group)!.column} = $${values.length}`;
  return platformTx(async (tx) => {
    if (group === "affiliate") {
      const rows = await tx.$queryRawUnsafe<{ item_code: string; item_name: string; orders: bigint; revenue: bigint }[]>(
        `SELECT item_code, MIN(item_name) AS item_name, SUM(orders)::bigint AS orders, SUM(revenue_cents)::bigint AS revenue
         FROM sales_records WHERE ${filter} GROUP BY item_code ORDER BY SUM(revenue_cents) DESC, item_code LIMIT 500`,
        ...values,
      );
      return rows.map((r) => ({ irisPage1: "", vendor: "", irisLink: "", label: pubLabel(r.item_code, r.item_name), orders: Number(r.orders), revenueCents: Number(r.revenue) }));
    }
    if (group === "pub") {
      const rows = await tx.$queryRawUnsafe<{ creative_code: string; orders: bigint; revenue: bigint }[]>(
        `SELECT creative_code, SUM(orders)::bigint AS orders, SUM(revenue_cents)::bigint AS revenue
         FROM sales_records WHERE ${filter} GROUP BY creative_code ORDER BY SUM(revenue_cents) DESC, creative_code LIMIT 500`,
        ...values,
      );
      return rows.map((r) => ({ irisPage1: "", vendor: "", irisLink: "", label: r.creative_code, orders: Number(r.orders), revenueCents: Number(r.revenue) }));
    }
    const rows = await tx.$queryRawUnsafe<{ iris_page_1: string; vendor: string; iris_link: string; orders: bigint; revenue: bigint }[]>(
      `SELECT iris_page_1, vendor, iris_link, SUM(orders)::bigint AS orders, SUM(revenue_cents)::bigint AS revenue
       FROM sales_records WHERE ${filter} GROUP BY iris_page_1, vendor, iris_link ORDER BY SUM(revenue_cents) DESC, iris_page_1 LIMIT 500`,
      ...values,
    );
    return rows.map((r) => ({ irisPage1: r.iris_page_1, vendor: r.vendor, irisLink: r.iris_link, label: "", orders: Number(r.orders), revenueCents: Number(r.revenue) }));
  });
}

export type FilterOption = { value: string; label: string };

/** Values for each filter dropdown, from the rows in the date range (an organization's own rows only, for its view). */
export async function filterOptions(filters: SalesFilters): Promise<Record<FilterKey, FilterOption[]>> {
  const values: unknown[] = [filters.from, filters.to];
  const scope = filters.orgId ? ` AND ${ownCodesSql(`$${values.push(filters.orgId)}`)}` : "";
  return platformTx(async (tx) => {
    const out = {} as Record<FilterKey, FilterOption[]>;
    for (const f of FILTER_KEYS) {
      if (f.key === "item") {
        const rows = await tx.$queryRawUnsafe<{ value: string; name: string }[]>(
          `SELECT item_code AS value, MIN(item_name) AS name FROM sales_records
           WHERE sale_date BETWEEN $1::date AND $2::date AND item_code <> ''${scope}
           GROUP BY item_code ORDER BY item_code LIMIT 2000`,
          ...values,
        );
        out.item = rows.map((r) => ({ value: r.value, label: pubLabel(r.value, r.name) }));
        continue;
      }
      const rows = await tx.$queryRawUnsafe<{ value: string }[]>(
        `SELECT DISTINCT "${f.column}" AS value FROM sales_records
         WHERE sale_date BETWEEN $1::date AND $2::date AND "${f.column}" <> ''${scope}
         ORDER BY 1 LIMIT 2000`,
        ...values,
      );
      out[f.key] = rows.map((r) => ({ value: r.value, label: r.value }));
    }
    // Keep chosen values listed even when they have no sales in the new range.
    for (const f of FILTER_KEYS) {
      for (const value of filters[f.key]) if (!out[f.key].some((o) => o.value === value)) out[f.key].unshift({ value, label: value });
    }
    return out;
  });
}

/** Last saved day and when, for the "Last captured" line. */
export async function captureStatus(): Promise<{ lastDate: string | null; lastCapturedAt: Date | null; lastRows: number; firstDate: string | null }> {
  return platformTx(async (tx) => {
    const [range] = await tx.$queryRaw<{ first: Date | null; last: Date | null }[]>`SELECT MIN(sale_date) AS first, MAX(sale_date) AS last FROM sales_records`;
    const capture = await tx.salesCapture.findFirst({ where: { sourceId: "sales_daily", status: "SAVED" }, orderBy: { capturedAt: "desc" }, select: { capturedAt: true, rowCount: true } });
    return {
      firstDate: range?.first ? range.first.toISOString().slice(0, 10) : null,
      lastDate: range?.last ? range.last.toISOString().slice(0, 10) : null,
      lastCapturedAt: capture?.capturedAt ?? null,
      lastRows: capture?.rowCount ?? 0,
    };
  });
}
