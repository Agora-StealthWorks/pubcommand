/**
 * Reporting → Mailings: the report's queries. Each send's names come from the Publications registry at read time (the
 * sender's publisher, the list, the publication); the sheet's text shows only for what is not linked yet. A send's
 * market is its sender's publisher's (Health feed, or under a Health group); everything else, unlinked senders
 * included, is Financial, the same rule as Sales. Rates are always worked out from the counts (total opens ÷ total
 * mailed), never averaged. SQL is written inline as text with plain parameters (AGENTS.md: no Prisma.sql fragments).
 */
import { platformTx } from "@pubcommand/db";
import { nyDate } from "../reporting/fields";
import { MARKETS, type MarketKey } from "../reporting/view-options";
import { displaySubject } from "./parse";
import { MAIL_FILTERS, MAIL_GROUPS, MAIL_SEEN, MAIL_SORTS, type MailFilterKey, type MailGroup, type MailSeenKey, type MailSortKey } from "./view-options";

export const MAILS = `(
  WITH RECURSIVE health AS (
    SELECT p.id FROM ispy_publishers p WHERE p.feed = 'HEALTH' AND p.deleted_at IS NULL AND NOT (p.type = 'GROUP' AND 'FINPUB' = ANY(p.feeds))
    UNION SELECT c.id FROM ispy_publishers c JOIN health h ON c.parent_id = h.id WHERE c.deleted_at IS NULL
  )
  SELECT s.id, s.mail_date, s.subject, s.list_code, s.elist_raw, s.campaign_type, s.list_type, s.mailed, s.opens, s.clicks,
         s.revenue_cents, s.publisher_id, s.list_id, s.publication_id, s.link_status,
         COALESCE(sp.name, btrim(regexp_replace(s.affiliate_raw, '^\\s*AF:\\s*', '', 'i'))) AS sender,
         COALESCE(l.name, NULLIF(btrim(substring(s.elist_raw from position(' - ' in s.elist_raw) + 3)), ''), s.list_code) AS list_name,
         COALESCE(pub.code, '') AS pub_code, COALESCE(pub.name, '') AS pub_name,
         CASE WHEN s.publisher_id IN (SELECT id FROM health) THEN 'health' ELSE 'financial' END AS market,
         (SELECT COUNT(*) FROM mailing_ispy_matches m WHERE m.send_id = s.id AND m.status IN ('auto', 'confirmed')) AS seen
  FROM mailing_sends s
  LEFT JOIN ispy_publishers sp ON sp.id = s.publisher_id AND sp.deleted_at IS NULL
  LEFT JOIN ispy_lists l ON l.id = s.list_id AND l.deleted_at IS NULL
  LEFT JOIN ispy_publications pub ON pub.id = s.publication_id AND pub.deleted_at IS NULL
) mails`;

/** An offer's owner name: its linked publisher, else the sheet's text without "AF: ". */
const OWNER = `COALESCE(op.name, btrim(regexp_replace(o.item_affiliate_raw, '^\\s*AF:\\s*', '', 'i')))`;

export type MailFilters = { from: string; to: string; market: MarketKey; seen: MailSeenKey } & Record<MailFilterKey, string[]>;
export type MailView = { filters: MailFilters; group: MailGroup; sort: MailSortKey; dir: "asc" | "desc"; page: number; lockedMarket: boolean };
export const MAIL_PAGE_SIZE = 100;

type Params = Record<string, string | string[] | undefined>;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const list = (value: string | string[] | undefined) => (Array.isArray(value) ? value : value ? [value] : []).map((v) => v.slice(0, 300)).filter(Boolean).slice(0, 200);
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

/**
 * The URL → a safe view. Default: the last 7 days through yesterday (New York), grouped by send, revenue high to low.
 * `market`: the console passes "all" (the buttons change it); an organization passes its niche and `lockMarket`, so it
 * only ever sees its own market's sends (Stephen, 2026-12-03).
 */
export function parseMailView(params: Params, options: { now?: Date; market?: MarketKey; lockMarket?: boolean } = {}): MailView {
  const now = options.now ?? new Date();
  let to = one(params.to);
  let from = one(params.from);
  if (!DAY.test(to)) to = nyDate(now, -1);
  if (!DAY.test(from)) from = nyDate(new Date(`${to}T12:00:00Z`), -6);
  if (from > to) [from, to] = [to, from];
  const lockedMarket = Boolean(options.lockMarket && options.market && options.market !== "all");
  const market = lockedMarket ? options.market! : (MARKETS.find((m) => m.key === one(params.mkt))?.key ?? options.market ?? "all");
  const seen = MAIL_SEEN.find((s) => s.key === one(params.seen))?.key ?? "all";
  const filters = { from, to, market, seen } as MailFilters;
  for (const f of MAIL_FILTERS) filters[f.key] = list(params[f.key]);
  const group = MAIL_GROUPS.find((g) => g.key === one(params.group))?.key ?? "send";
  const sort = MAIL_SORTS.find((s) => s === one(params.sort)) ?? "revenue";
  const dir = one(params.dir) === "asc" ? "asc" : "desc";
  const page = Math.max(1, Math.min(10_000, Number.parseInt(one(params.page), 10) || 1));
  return { filters, group, sort: group !== "send" && group !== "day" && sort === "date" ? "revenue" : sort, dir, page, lockedMarket };
}

export function mailViewParams(view: MailView, change: Partial<{ group: MailGroup; sort: MailSortKey; dir: "asc" | "desc"; page: number }> = {}): URLSearchParams {
  const params = new URLSearchParams({ from: view.filters.from, to: view.filters.to });
  for (const f of MAIL_FILTERS) for (const value of view.filters[f.key]) params.append(f.key, value);
  if (!view.lockedMarket) params.set("mkt", view.filters.market);
  if (view.filters.seen !== "all") params.set("seen", view.filters.seen);
  const group = change.group ?? view.group;
  if (group !== "send") params.set("group", group);
  params.set("sort", change.sort ?? view.sort);
  params.set("dir", change.dir ?? view.dir);
  const page = change.page ?? view.page;
  if (page > 1) params.set("page", String(page));
  return params;
}

/** WHERE clause over `mails`, values pushed onto `values`. Column names are fixed; every value is a parameter. */
function where(filters: MailFilters, values: unknown[]): string {
  const param = (value: unknown) => `$${values.push(value)}`;
  const parts = [`mails.mail_date BETWEEN ${param(filters.from)}::date AND ${param(filters.to)}::date`];
  if (filters.market !== "all") parts.push(`mails.market = ${param(filters.market)}`);
  const columns: Partial<Record<MailFilterKey, string>> = { snd: "mails.sender", lst: "mails.list_code", pub: "mails.pub_code", ct: "mails.campaign_type", lt: "mails.list_type" };
  for (const [key, column] of Object.entries(columns) as [MailFilterKey, string][]) {
    if (filters[key].length) parts.push(`${column} = ANY(${param(filters[key])}::text[])`);
  }
  if (filters.off.length) parts.push(`EXISTS (SELECT 1 FROM mailing_offers o WHERE o.send_id = mails.id AND o.offer_code = ANY(${param(filters.off)}::text[]))`);
  if (filters.own.length) parts.push(`EXISTS (SELECT 1 FROM mailing_offers o LEFT JOIN ispy_publishers op ON op.id = o.item_publisher_id WHERE o.send_id = mails.id AND ${OWNER} = ANY(${param(filters.own)}::text[]))`);
  if (filters.seen === "yes") parts.push(`mails.seen > 0`);
  if (filters.seen === "no") parts.push(`mails.seen = 0`);
  return parts.join(" AND ");
}

export type MailRow = {
  key: string;
  label: string;
  /** Send view: the list, publication and sender; other views: a short description. */
  detail: string;
  date: string | null;
  sends: number;
  mailed: number;
  opens: number;
  clicks: number;
  revenueCents: number;
  /** Send view: iSpy emails matched to the send. Others: sends seen in iSpy. */
  seen: number;
  /** Send view only. */
  listCode?: string;
  campaignType?: string;
  linked?: boolean;
};
export type MailTotals = { sends: number; mailed: number; opens: number; clicks: number; revenueCents: number; groups: number; seen: number };

type Raw = { key: string; label: string | null; detail: string | null; date: Date | null; sends: bigint; mailed: bigint; opens: bigint; clicks: bigint; revenue: bigint; seen: bigint; list_code?: string; campaign_type?: string; link_status?: string };

const ORDER: Record<MailSortKey, string> = {
  key: `label`,
  date: `date`,
  sends: `sends`,
  mailed: `mailed`,
  open: `(opens::numeric / NULLIF(mailed, 0))`,
  click: `(clicks::numeric / NULLIF(mailed, 0))`,
  revenue: `revenue`,
  rpm: `(revenue::numeric / NULLIF(mailed, 0))`,
};

function groupSql(group: MailGroup, filter: string, offerFilter = "TRUE"): string {
  const sums = `SUM(mails.mailed)::bigint AS mailed, SUM(mails.opens)::bigint AS opens, SUM(mails.clicks)::bigint AS clicks`;
  switch (group) {
    case "send":
      return `SELECT mails.id::text AS key, mails.subject AS label,
                concat_ws(' · ', mails.list_code || ' ' || mails.list_name, NULLIF(mails.pub_code, ''), mails.sender) AS detail,
                mails.mail_date AS date, 1::bigint AS sends, mails.mailed::bigint AS mailed, mails.opens::bigint AS opens,
                mails.clicks::bigint AS clicks, mails.revenue_cents::bigint AS revenue, mails.seen::bigint AS seen,
                mails.list_code, mails.campaign_type, mails.link_status
              FROM ${MAILS} WHERE ${filter}`;
    case "list":
      return `SELECT mails.list_code AS key, MAX(mails.list_name) AS label, MAX(mails.sender) AS detail, MAX(mails.mail_date) AS date,
                COUNT(*)::bigint AS sends, ${sums}, SUM(mails.revenue_cents)::bigint AS revenue, COUNT(*) FILTER (WHERE mails.seen > 0)::bigint AS seen
              FROM ${MAILS} WHERE ${filter} GROUP BY mails.list_code`;
    case "pub":
      return `SELECT mails.pub_code AS key, CASE WHEN mails.pub_code = '' THEN 'Not linked to a publication' ELSE MAX(mails.pub_code) || ' · ' || MAX(mails.pub_name) END AS label,
                MAX(mails.sender) AS detail, MAX(mails.mail_date) AS date,
                COUNT(*)::bigint AS sends, ${sums}, SUM(mails.revenue_cents)::bigint AS revenue, COUNT(*) FILTER (WHERE mails.seen > 0)::bigint AS seen
              FROM ${MAILS} WHERE ${filter} GROUP BY mails.pub_code`;
    case "sender":
      return `SELECT mails.sender AS key, mails.sender AS label, NULL AS detail, MAX(mails.mail_date) AS date,
                COUNT(*)::bigint AS sends, ${sums}, SUM(mails.revenue_cents)::bigint AS revenue, COUNT(*) FILTER (WHERE mails.seen > 0)::bigint AS seen
              FROM ${MAILS} WHERE ${filter} GROUP BY mails.sender`;
    case "day":
      return `SELECT to_char(mails.mail_date, 'YYYY-MM-DD') AS key, to_char(mails.mail_date, 'YYYY-MM-DD') AS label, NULL AS detail, mails.mail_date AS date,
                COUNT(*)::bigint AS sends, ${sums}, SUM(mails.revenue_cents)::bigint AS revenue, COUNT(*) FILTER (WHERE mails.seen > 0)::bigint AS seen
              FROM ${MAILS} WHERE ${filter} GROUP BY mails.mail_date`;
    case "offer":
      // An offer's mailed, opens and clicks are those of the sends that carried it; its revenue is its own.
      return `SELECT o.offer_code AS key, MAX(o.offer_raw) AS label, MAX(${OWNER}) AS detail, MAX(mails.mail_date) AS date,
                COUNT(DISTINCT mails.id)::bigint AS sends, ${sums}, SUM(o.revenue_cents)::bigint AS revenue, COUNT(DISTINCT mails.id) FILTER (WHERE mails.seen > 0)::bigint AS seen
              FROM ${MAILS} JOIN mailing_offers o ON o.send_id = mails.id LEFT JOIN ispy_publishers op ON op.id = o.item_publisher_id
              WHERE ${filter} AND ${offerFilter} GROUP BY o.offer_code`;
  }
}

export async function mailingsReport(view: MailView): Promise<{ rows: MailRow[]; totals: MailTotals }> {
  const values: unknown[] = [];
  const filter = where(view.filters, values);
  // Grouped by offer, the Offer and Offer owner filters also pick which offer lines count, not only which sends.
  const offerParts: string[] = [];
  if (view.filters.off.length) offerParts.push(`o.offer_code = ANY($${values.push(view.filters.off)}::text[])`);
  if (view.filters.own.length) offerParts.push(`${OWNER} = ANY($${values.push(view.filters.own)}::text[])`);
  const offerFilter = offerParts.join(" AND ") || "TRUE";
  const dir = view.dir === "asc" ? "ASC NULLS FIRST" : "DESC NULLS LAST";
  const offset = (view.page - 1) * MAIL_PAGE_SIZE;
  return platformTx(async (tx) => {
    const rows = await tx.$queryRawUnsafe<Raw[]>(
      `SELECT * FROM (${groupSql(view.group, filter, offerFilter)}) g ORDER BY ${ORDER[view.sort]} ${dir}, label ASC, key ASC LIMIT ${MAIL_PAGE_SIZE} OFFSET ${offset}`,
      ...values,
    );
    const [sum] = await tx.$queryRawUnsafe<{ sends: bigint; mailed: bigint | null; opens: bigint | null; clicks: bigint | null; revenue: bigint | null; seen: bigint }[]>(
      `SELECT COUNT(*)::bigint AS sends, SUM(mails.mailed)::bigint AS mailed, SUM(mails.opens)::bigint AS opens, SUM(mails.clicks)::bigint AS clicks,
              SUM(mails.revenue_cents)::bigint AS revenue, COUNT(*) FILTER (WHERE mails.seen > 0)::bigint AS seen
       FROM ${MAILS} WHERE ${filter}`,
      ...values,
    );
    const [count] = view.group === "send" ? [{ groups: sum?.sends ?? 0n }] : await tx.$queryRawUnsafe<{ groups: bigint }[]>(`SELECT COUNT(*)::bigint AS groups FROM (${groupSql(view.group, filter, offerFilter)}) g`, ...values);
    return {
      rows: rows.map((r) => ({
        key: r.key,
        label: view.group === "send" ? displaySubject(r.label ?? "") : (r.label ?? ""),
        detail: r.detail ?? "",
        date: r.date ? r.date.toISOString().slice(0, 10) : null,
        sends: Number(r.sends),
        mailed: Number(r.mailed),
        opens: Number(r.opens),
        clicks: Number(r.clicks),
        revenueCents: Number(r.revenue),
        seen: Number(r.seen),
        ...(view.group === "send" ? { listCode: r.list_code, campaignType: r.campaign_type, linked: r.link_status === "linked" } : {}),
      })),
      totals: {
        sends: Number(sum?.sends ?? 0),
        mailed: Number(sum?.mailed ?? 0),
        opens: Number(sum?.opens ?? 0),
        clicks: Number(sum?.clicks ?? 0),
        revenueCents: Number(sum?.revenue ?? 0),
        seen: Number(sum?.seen ?? 0),
        groups: Number(count?.groups ?? 0),
      },
    };
  });
}

export type MailOffer = { sendId: string; offerCode: string; offerRaw: string; codeKey: string; owner: string; revenueCents: number; linkClicks: number };

/** The offer lines of these sends, revenue high to low. */
export async function offersOfSends(sendIds: readonly string[]): Promise<MailOffer[]> {
  if (!sendIds.length) return [];
  const rows = await platformTx((tx) =>
    tx.$queryRawUnsafe<{ send_id: string; offer_code: string; offer_raw: string; code_key: string; owner: string; revenue: bigint; link_clicks: number }[]>(
      `SELECT o.send_id::text AS send_id, o.offer_code, o.offer_raw, o.code_key, ${OWNER} AS owner, o.revenue_cents AS revenue, o.link_clicks
       FROM mailing_offers o LEFT JOIN ispy_publishers op ON op.id = o.item_publisher_id
       WHERE o.send_id = ANY($1::uuid[]) ORDER BY o.revenue_cents DESC, o.offer_code`,
      [...sendIds],
    ),
  );
  return rows.map((r) => ({ sendId: r.send_id, offerCode: r.offer_code, offerRaw: r.offer_raw, codeKey: r.code_key, owner: r.owner ?? "", revenueCents: Number(r.revenue), linkClicks: r.link_clicks }));
}

export type MailFilterOption = { value: string; label: string };

/** Each filter dropdown's values, from the sends in the date range and market. */
export async function mailFilterOptions(filters: MailFilters): Promise<Record<MailFilterKey, MailFilterOption[]>> {
  const values: unknown[] = [filters.from, filters.to];
  const and = filters.market === "all" ? "" : ` AND mails.market = $${values.push(filters.market)}`;
  const base = `FROM ${MAILS} WHERE mails.mail_date BETWEEN $1::date AND $2::date${and}`;
  return platformTx(async (tx) => {
    const simple = async (column: string, label = column) =>
      (await tx.$queryRawUnsafe<{ value: string; label: string }[]>(`SELECT ${column} AS value, MAX(${label}) AS label ${base} AND ${column} <> '' GROUP BY ${column} ORDER BY 1 LIMIT 2000`, ...values)).map((r) => ({ value: r.value, label: r.label }));
    const out: Record<MailFilterKey, MailFilterOption[]> = {
      snd: await simple("mails.sender"),
      lst: await simple("mails.list_code", "mails.list_code || ' · ' || mails.list_name"),
      pub: await simple("mails.pub_code", "mails.pub_code || ' · ' || mails.pub_name"),
      ct: await simple("mails.campaign_type"),
      lt: await simple("mails.list_type"),
      off: (await tx.$queryRawUnsafe<{ value: string; label: string }[]>(`SELECT o.offer_code AS value, MAX(o.offer_raw) AS label ${base.replace(`FROM ${MAILS}`, `FROM ${MAILS} JOIN mailing_offers o ON o.send_id = mails.id`)} GROUP BY o.offer_code ORDER BY 1 LIMIT 2000`, ...values)).map((r) => ({ value: r.value, label: r.label })),
      own: (await tx.$queryRawUnsafe<{ value: string }[]>(`SELECT DISTINCT ${OWNER} AS value ${base.replace(`FROM ${MAILS}`, `FROM ${MAILS} JOIN mailing_offers o ON o.send_id = mails.id LEFT JOIN ispy_publishers op ON op.id = o.item_publisher_id`)} AND ${OWNER} <> '' ORDER BY 1 LIMIT 500`, ...values)).map((r) => ({ value: r.value, label: r.value })),
    };
    for (const f of MAIL_FILTERS) for (const value of filters[f.key]) if (!out[f.key].some((o) => o.value === value)) out[f.key].unshift({ value, label: value });
    return out;
  });
}

/** The latest mail date saved and when the sheet was last read, for the status line. */
export async function mailingsSaved(): Promise<{ first: string | null; last: string | null; readAt: Date | null }> {
  return platformTx(async (tx) => {
    const [range] = await tx.$queryRaw<{ first: Date | null; last: Date | null }[]>`SELECT MIN(mail_date) AS first, MAX(mail_date) AS last FROM mailing_sends`;
    const source = await tx.reportSource.findUnique({ where: { id: "mailings" }, select: { lastSyncAt: true } });
    return { first: range?.first?.toISOString().slice(0, 10) ?? null, last: range?.last?.toISOString().slice(0, 10) ?? null, readAt: source?.lastSyncAt ?? null };
  });
}
