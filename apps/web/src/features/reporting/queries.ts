/**
 * Reporting → Sales queries: one SQL GROUP BY per view, filtered on the server so sorting and totals cover every
 * row, not just the page shown.
 */
import { platformTx } from "@pubcommand/db";
import { nyDate, pubLabel } from "./fields";
import { GROUPS, MARKETS, PUB_TYPES, type Group, type MarketKey, type PubTypeKey } from "./view-options";

export { GROUPS, MARKETS, PUB_TYPES, type Group, type MarketKey, type PubTypeKey };

export const FILTER_KEYS = [
  { key: "aff", label: "Affiliate", column: "affiliate" },
  { key: "item", label: "Item code", column: "item_code" },
  { key: "cc", label: "Creative code", column: "creative_code" },
  { key: "ct", label: "Channel type", column: "channel_type" },
  { key: "ch", label: "Channel", column: "channel" },
  { key: "ven", label: "Vendor", column: "vendor" },
] as const;

/**
 * The sales rows with their affiliate read from the universal record (Console → Publications), not only the sheet's
 * text. The affiliate is the seller ("Oxford Financial Group", "AF: Paradigm Press" when an affiliate sold it), so it is
 * resolved by name, never by the product's pub code: the text without its "AF: " prefix, case and outer spaces ignored,
 * is matched to a live publisher's name or alias, else a live brand's name or alias, and shown as that record's
 * current name (the prefix kept). Unmatched text shows as written. So a renamed publisher, or a brand folded into
 * another (its name kept as an alias, features/publications/move-brand.ts), shows under the one record everywhere
 * Reporting groups or filters by affiliate. The same match gives each row its market: "health" when that publisher
 * (a brand's: its publisher) has the Health feed, or sits anywhere under a live Health-only group (a group
 * with several niches, like Agora with FinPub and Health, passes nothing down: each member keeps its own feed); else "financial", unmatched rows
 * included. Text, not Prisma.sql fragments (AGENTS.md); used as `FROM ${SALES}` with the same column names as
 * sales_records, plus market.
 */
export const SALES = `(
  WITH RECURSIVE names AS (
    SELECT DISTINCT ON (n) n, name, publisher_id FROM (
      SELECT lower(btrim(p.name)) AS n, p.name, p.id AS publisher_id, 0 AS rank, p.created_at FROM ispy_publishers p WHERE p.deleted_at IS NULL
      UNION ALL SELECT lower(btrim(a)), p.name, p.id, 1, p.created_at FROM ispy_publishers p, unnest(p.aliases) AS a WHERE p.deleted_at IS NULL
      UNION ALL SELECT lower(btrim(b.name)), b.name, b.publisher_id, 2, b.created_at FROM ispy_brands b WHERE b.deleted_at IS NULL
      UNION ALL SELECT lower(btrim(a)), b.name, b.publisher_id, 3, b.created_at FROM ispy_brands b, unnest(b.aliases) AS a WHERE b.deleted_at IS NULL
    ) x WHERE n <> '' ORDER BY n, rank, created_at
  ), health AS (
    SELECT p.id FROM ispy_publishers p WHERE p.feed = 'HEALTH' AND p.deleted_at IS NULL AND NOT (p.type = 'GROUP' AND 'FINPUB' = ANY(p.feeds))
    UNION SELECT c.id FROM ispy_publishers c JOIN health h ON c.parent_id = h.id WHERE c.deleted_at IS NULL
  )
  SELECT r.sale_date, r.item_code, r.item_name, r.creative_code, r.channel_type, r.channel, r.vendor, r.pub_type, r.mail_date,
         r.iris_page_1, r.iris_link, r.orders, r.revenue_cents,
         CASE WHEN nm.name IS NULL THEN r.affiliate WHEN r.affiliate ~* '^\\s*AF:' THEN 'AF: ' || nm.name ELSE nm.name END AS affiliate,
         CASE WHEN nm.publisher_id IN (SELECT id FROM health) THEN 'health' ELSE 'financial' END AS market
  FROM sales_records r
  LEFT JOIN names nm ON r.affiliate <> '' AND nm.n = lower(btrim(regexp_replace(r.affiliate, '^\\s*AF:\\s*', '', 'i')))
) sales_records`;

export type FilterKey = (typeof FILTER_KEYS)[number]["key"];
const groupOf = (key: string): Group => GROUPS.find((g) => g.key === key)?.key ?? "creative";
export type SortKey = "key" | "pub" | "mail" | "orders" | "revenue" | "aov";

export type SalesFilters = { from: string; to: string; ptype: PubTypeKey; market: MarketKey } & Record<FilterKey, string[]>;

export type SalesView = { filters: SalesFilters; group: Group; sort: SortKey; dir: "asc" | "desc"; page: number };

export const PAGE_SIZE = 100;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Reporting reads scan every sales row in the chosen dates. A wide range (months or years) ran past Prisma's
 * default 5 s transaction limit and failed the whole page. Read-only, so a longer limit is safe.
 */
const REPORT_TX = { timeout: 30_000 };

type Params = Record<string, string | string[] | undefined>;

const list = (value: string | string[] | undefined) => (Array.isArray(value) ? value : value ? [value] : []).map((v) => v.slice(0, 300)).filter(Boolean).slice(0, 200);
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

/**
 * The URL → a safe view. Default: yesterday (New York), all pub types, the given market (the console: All; an
 * organization: its brand's niche), grouped by creative code, revenue high to low.
 */
export function parseView(params: Params, now = new Date(), defaultMarket: MarketKey = "all"): SalesView {
  let from = one(params.from);
  let to = one(params.to);
  if (!DAY.test(to)) to = nyDate(now, -1);
  if (!DAY.test(from)) from = to;
  if (from > to) [from, to] = [to, from];
  const ptypeText = one(params.ptype);
  const marketText = one(params.mkt);
  const market = MARKETS.find((m) => m.key === marketText)?.key ?? defaultMarket;
  const filters = { from, to, ptype: PUB_TYPES.find((t) => t.key === ptypeText)?.key ?? "all", market } as SalesFilters;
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
  // Always written: an organization's default market is not "all", so leaving it out would change the view.
  params.set("mkt", view.filters.market);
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
  if (filters.market !== "all") parts.push(`market = ${param(filters.market)}`);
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
    pub: `(ARRAY_AGG(code ORDER BY revenue_cents DESC, orders DESC, code))[1]`,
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
    // The Pub shown for a row is its primary pub: the one that brought in the most revenue in that row
    // (then the most orders, then the code), not the first alphabetically. "+N more" counts the others.
    const rows = await tx.$queryRawUnsafe<RawGroup[]>(
      `WITH per_pub AS (
         SELECT ${keyColumn} AS "key", item_code AS code, MIN(item_name) AS name, MIN(mail_date) AS mail_date,
                SUM(orders)::bigint AS orders, SUM(revenue_cents)::bigint AS revenue_cents
         FROM ${SALES} WHERE ${filter}
         GROUP BY ${keyColumn}, item_code
       )
       SELECT "key", (ARRAY_AGG(code ORDER BY revenue_cents DESC, orders DESC, code))[1] AS item_code,
              (ARRAY_AGG(name ORDER BY revenue_cents DESC, orders DESC, code))[1] AS item_name,
              COUNT(DISTINCT code) AS pubs, MIN(mail_date) AS mail_date, SUM(orders)::bigint AS orders, SUM(revenue_cents)::bigint AS revenue
       FROM per_pub
       GROUP BY "key"
       ORDER BY ${order} ${dir}, "key" ASC
       LIMIT ${PAGE_SIZE} OFFSET ${offset}`,
      ...values,
    );
    const [sum] = await tx.$queryRawUnsafe<{ orders: bigint | null; revenue: bigint | null; groups: bigint; rows: bigint }[]>(
      `SELECT SUM(orders)::bigint AS orders, SUM(revenue_cents)::bigint AS revenue,
              COUNT(DISTINCT ${keyColumn}) AS groups, COUNT(*) AS rows
       FROM ${SALES} WHERE ${filter}`,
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
  }, REPORT_TX);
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
         FROM ${SALES} WHERE ${filter} GROUP BY item_code ORDER BY SUM(revenue_cents) DESC, item_code LIMIT 500`,
        ...values,
      );
      return rows.map((r) => ({ irisPage1: "", vendor: "", irisLink: "", label: pubLabel(r.item_code, r.item_name), orders: Number(r.orders), revenueCents: Number(r.revenue) }));
    }
    if (group === "pub") {
      const rows = await tx.$queryRawUnsafe<{ creative_code: string; orders: bigint; revenue: bigint }[]>(
        `SELECT creative_code, SUM(orders)::bigint AS orders, SUM(revenue_cents)::bigint AS revenue
         FROM ${SALES} WHERE ${filter} GROUP BY creative_code ORDER BY SUM(revenue_cents) DESC, creative_code LIMIT 500`,
        ...values,
      );
      return rows.map((r) => ({ irisPage1: "", vendor: "", irisLink: "", label: r.creative_code, orders: Number(r.orders), revenueCents: Number(r.revenue) }));
    }
    const rows = await tx.$queryRawUnsafe<{ iris_page_1: string; vendor: string; iris_link: string; orders: bigint; revenue: bigint }[]>(
      `SELECT iris_page_1, vendor, iris_link, SUM(orders)::bigint AS orders, SUM(revenue_cents)::bigint AS revenue
       FROM ${SALES} WHERE ${filter} GROUP BY iris_page_1, vendor, iris_link ORDER BY SUM(revenue_cents) DESC, iris_page_1 LIMIT 500`,
      ...values,
    );
    return rows.map((r) => ({ irisPage1: r.iris_page_1, vendor: r.vendor, irisLink: r.iris_link, label: "", orders: Number(r.orders), revenueCents: Number(r.revenue) }));
  }, REPORT_TX);
}

export type FilterOption = { value: string; label: string };

/** Values for each filter dropdown, from the rows in the date range. */
export async function filterOptions(filters: SalesFilters): Promise<Record<FilterKey, FilterOption[]>> {
  const values: unknown[] = [filters.from, filters.to];
  // The dropdowns list only the chosen market's values.
  const and = filters.market === "all" ? "" : ` AND market = $${values.push(filters.market)}`;
  return platformTx(async (tx) => {
    const out = {} as Record<FilterKey, FilterOption[]>;
    for (const f of FILTER_KEYS) {
      if (f.key === "item") {
        const rows = await tx.$queryRawUnsafe<{ value: string; name: string }[]>(
          `SELECT item_code AS value, MIN(item_name) AS name FROM ${SALES}
           WHERE sale_date BETWEEN $1::date AND $2::date AND item_code <> ''${and}
           GROUP BY item_code ORDER BY item_code LIMIT 2000`,
          ...values,
        );
        out.item = rows.map((r) => ({ value: r.value, label: pubLabel(r.value, r.name) }));
        continue;
      }
      const rows = await tx.$queryRawUnsafe<{ value: string }[]>(
        `SELECT DISTINCT "${f.column}" AS value FROM ${SALES}
         WHERE sale_date BETWEEN $1::date AND $2::date AND "${f.column}" <> ''${and}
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
  }, REPORT_TX);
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
  }, REPORT_TX);
}
