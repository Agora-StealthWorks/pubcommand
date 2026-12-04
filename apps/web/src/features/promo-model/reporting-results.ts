/**
 * A promo's results and mail dates from Reporting (docs/REPORTING.md "Promo results from Reporting"). Reporting's sales
 * rows (`sales_records`, a platform table) are the one source of real results for every promo whose creative codes
 * have sales there; the organization's own Performance import (Google Sheet or upload, `promo_performance`) is only the
 * fallback for promos with no Reporting rows.
 *
 * - Codes are matched the way Reporting and the pull job match them: upper case, letters and digits only
 *   (normalizeCode), so "TPU UNICORN - 1" matches "TPUUNICORN1". A promo's codes are its promo_codes creative and alias
 *   rows plus the codes in promos.promo_code.
 * - Everything is read at query time from sales_records (no cached copy to keep in step), through the expression index
 *   `sales_records_code_key_idx` (migration 20261201230000): every query filters on exactly
 *   `regexp_replace(upper(creative_code), '[^A-Z0-9]', '', 'g') = ANY(keys)`. SQL is inline with plain parameters
 *   (AGENTS.md: no Prisma.sql fragments).
 * - Money (first-30-day orders and revenue) is returned only when the caller says the viewer is the promo's owner
 *   organization; other organizations get grades, ranks, lists and dates only.
 */
import { NOT_DRAFT_PROMO, platformTx, tenantDb } from "@pubcommand/db";
import { normalizeCode, promoCodeKeys } from "../../../../../modules/promo-studio/performance";
import { tierOfRank, type DirectoryTier } from "./directory-core";
import { currentPullMap, PULL_SELECT, pullFor, type PullRow } from "./directory-pulls";
import { rankGrade } from "./grades";
import { isRerun } from "./pull";
import type { PromoBucket } from "./view-types";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const keysOf = (keys: Iterable<string | null | undefined>) => [...new Set([...keys].filter((k): k is string => Boolean(k) && k !== "0"))];

/** The code keys of a promo: promo_codes creative and alias rows, then the codes listed in promos.promo_code. */
export function promoKeys(promo: { promoCode: string | null; codes?: readonly { codeKey: string }[] }): string[] {
  return keysOf([...(promo.codes ?? []).map((c) => c.codeKey), ...promoCodeKeys(promo.promoCode)]);
}

/** Every distinct mail date (YYYY-MM-DD, ascending) of each code key that has one in Reporting. One grouped read. */
export async function loadReportingMailDates(codeKeys: Iterable<string | null | undefined>): Promise<Map<string, string[]>> {
  const keys = keysOf(codeKeys);
  if (!keys.length) return new Map();
  const rows = await platformTx((tx) =>
    tx.$queryRaw<{ key: string; dates: Date[] }[]>`
      SELECT regexp_replace(upper(creative_code), '[^A-Z0-9]', '', 'g') AS key, array_agg(DISTINCT mail_date ORDER BY mail_date) AS dates
      FROM sales_records
      WHERE regexp_replace(upper(creative_code), '[^A-Z0-9]', '', 'g') = ANY(${keys}::text[]) AND mail_date IS NOT NULL
      GROUP BY 1`,
  );
  return new Map(rows.map((r) => [r.key, r.dates.map(iso)]));
}

/** Each code key's first sale date in Reporting (ISO day), for codes with any sale. One indexed read. */
export async function loadReportingFirstSales(codeKeys: Iterable<string | null | undefined>): Promise<Map<string, string>> {
  const keys = keysOf(codeKeys);
  if (!keys.length) return new Map();
  const rows = await platformTx((tx) =>
    tx.$queryRaw<{ key: string; first: Date }[]>`
      SELECT regexp_replace(upper(creative_code), '[^A-Z0-9]', '', 'g') AS key, min(sale_date) AS first
      FROM sales_records
      WHERE regexp_replace(upper(creative_code), '[^A-Z0-9]', '', 'g') = ANY(${keys}::text[])
      GROUP BY 1`,
  );
  return new Map(rows.map((r) => [r.key, iso(r.first)]));
}

/** The code keys (of these) that have any sales row in Reporting. One indexed read. */
export async function loadReportingKeys(codeKeys: Iterable<string | null | undefined>): Promise<Set<string>> {
  const keys = keysOf(codeKeys);
  if (!keys.length) return new Set();
  const rows = await platformTx((tx) =>
    tx.$queryRaw<{ key: string }[]>`
      SELECT DISTINCT regexp_replace(upper(creative_code), '[^A-Z0-9]', '', 'g') AS key
      FROM sales_records
      WHERE regexp_replace(upper(creative_code), '[^A-Z0-9]', '', 'g') = ANY(${keys}::text[])`,
  );
  return new Set(rows.map((r) => r.key));
}

/** Distinct mail months (YYYY-MM, ascending) of these keys' Reporting mail dates. */
export function mailMonthsOf(keys: readonly string[], mailDates: ReadonlyMap<string, readonly string[]>): string[] {
  return [...new Set(keys.flatMap((k) => mailDates.get(k) ?? []).map((d) => d.slice(0, 7)))].sort();
}

export type PromoReportingResult = {
  /** The creative codes as Reporting writes them. */
  codes: string[];
  /** Sales rows, first and last sale: the owner organization's view only (null on another organization's view). */
  rows: number | null;
  firstSale: string | null;
  lastSale: string | null;
  /** Distinct mail months (YYYY-MM), ascending: the first is the Mail date, the rest are re-mailings. */
  mailMonths: string[];
  /** Distinct lists (vendors) with sales. */
  lists: number;
  /** The same-list pull (promo_pulls, current), as the Predicted pull card shows it. Null until measured. */
  pull: { rank: number; grade: string | null; tier: DirectoryTier; lists: number; measured: string; bucket: PromoBucket; rerun: boolean } | null;
  /**
   * First 30 days from the first sale, USD, summed ONLY over sales rows whose item code is a pub code of a registry
   * publication of the viewer's organization (a publisher or publication linked to it). Null when no row qualifies or
   * no viewer was given: typing another organization's creative code never reveals its money.
   */
  money: { orders: number; revenue: number; /** All time: every sale of the codes (same own-publication rule). */ ordersAll: number; revenueAll: number } | null;
};

/**
 * The Reporting results of these code keys together (one promo), or null when Reporting has no sales row for any of
 * them. `moneyFor`: the viewing organization whose own sales may be summed (null: never any money).
 */
export async function loadReportingResult(codeKeys: Iterable<string | null | undefined>, options: { bucket?: PromoBucket | null; moneyFor: string | null; moneyAll?: boolean; detail?: boolean }): Promise<PromoReportingResult | null> {
  const keys = keysOf(codeKeys);
  if (!keys.length) return null;
  const moneyFor = options.moneyFor ?? null;
  // The console (platform staff, who see all of Reporting anyway): money over every sales row of the codes.
  const moneyAll = options.moneyAll === true;
  const { summary, pulls } = await platformTx(async (tx) => {
    const [summary, pulls] = await Promise.all([
      tx.$queryRaw<{ rows: number; firstSale: Date; lastSale: Date; mailDates: Date[]; lists: number; ownRows: number; orders30: number; revenue30Cents: number; ordersAll: number; revenueAllCents: number; codes: string[] }[]>`
        WITH own_codes AS (
          -- The viewer's pub codes: publications of a publisher (or publication) linked to the viewer's organization,
          -- the same join as orgReportsThroughReporting. Empty when there is no viewer.
          SELECT DISTINCT pub.code FROM ispy_publications pub
          JOIN ispy_publishers pp ON pp.id = pub.publisher_id AND pp.deleted_at IS NULL
          WHERE ${moneyFor}::uuid IS NOT NULL AND pub.deleted_at IS NULL AND pub.code IS NOT NULL AND pub.code <> ''
            AND (pub.linked_organization_id = ${moneyFor}::uuid OR pp.linked_organization_id = ${moneyFor}::uuid)
        ), s AS (
          SELECT r.creative_code, r.sale_date, r.mail_date, r.vendor, r.orders, r.revenue_cents,
            (${moneyAll}::boolean OR EXISTS (SELECT 1 FROM own_codes oc WHERE oc.code = r.item_code)) AS own
          FROM sales_records r
          WHERE regexp_replace(upper(r.creative_code), '[^A-Z0-9]', '', 'g') = ANY(${keys}::text[])
        ), f AS (SELECT min(sale_date) FILTER (WHERE own) AS first FROM s)
        SELECT count(*)::int AS rows, min(s.sale_date) AS "firstSale", max(s.sale_date) AS "lastSale",
          COALESCE(array_agg(DISTINCT s.mail_date ORDER BY s.mail_date) FILTER (WHERE s.mail_date IS NOT NULL), ARRAY[]::date[]) AS "mailDates",
          count(DISTINCT NULLIF(btrim(s.vendor), ''))::int AS lists,
          (count(*) FILTER (WHERE s.own))::int AS "ownRows",
          COALESCE(sum(s.orders) FILTER (WHERE s.own AND s.sale_date < f.first + 30), 0)::float8 AS orders30,
          COALESCE(sum(s.revenue_cents) FILTER (WHERE s.own AND s.sale_date < f.first + 30), 0)::float8 AS "revenue30Cents",
          COALESCE(sum(s.orders) FILTER (WHERE s.own), 0)::float8 AS "ordersAll",
          COALESCE(sum(s.revenue_cents) FILTER (WHERE s.own), 0)::float8 AS "revenueAllCents",
          array_agg(DISTINCT s.creative_code ORDER BY s.creative_code) AS codes
        FROM s CROSS JOIN f
        GROUP BY f.first`,
      tx.promoPull.findMany({ where: { codeKey: { in: keys }, kind: "current" }, select: { ...PULL_SELECT, firstSale: true, isRerun: true } }),
    ]);
    return { summary: summary[0] ?? null, pulls };
  });
  if (!summary || !summary.rows) return null;
  const mailMonths = [...new Set(summary.mailDates.map((d) => iso(d).slice(0, 7)))];
  const map = currentPullMap(pulls as PullRow[]);
  // The promo's own bucket first; without one, the first code with a pull (front-end, then back-end).
  let pull = null as PromoReportingResult["pull"];
  for (const key of keys) {
    const found = pullFor(map, key, options.bucket ?? null);
    if (!found) continue;
    const row = pulls.find((p) => p.codeKey === key && p.bucket === found.bucket);
    const mailMonth = mailMonths[0] ? `${mailMonths[0]}-01` : row?.mailMonth ? iso(row.mailMonth) : null;
    const rerun = Boolean(row?.isRerun) || (row ? isRerun(iso(row.firstSale), mailMonth) : false);
    pull = { rank: found.rank, grade: rankGrade(found.rank), tier: tierOfRank(found.rank)!, lists: found.lists, measured: found.measured, bucket: found.bucket, rerun };
    break;
  }
  return {
    codes: summary.codes,
    // Another organization's view (detail false): only the grade, lists and mail dates.
    rows: options.detail === false ? null : summary.rows,
    firstSale: options.detail === false ? null : iso(summary.firstSale),
    lastSale: options.detail === false ? null : iso(summary.lastSale),
    mailMonths,
    lists: summary.lists,
    pull,
    money: (moneyAll || moneyFor) && summary.ownRows > 0 ? { orders: Number(summary.orders30), revenue: Number(summary.revenue30Cents) / 100, ordersAll: Number(summary.ordersAll), revenueAll: Number(summary.revenueAllCents) / 100 } : null,
  };
}

/**
 * One promo's Reporting result (its codes from promo_codes and promos.promo_code). `moneyFor`: the viewing organization;
 * money only from sales of that organization's own publications (null: no money).
 */
export async function loadPromoReporting(organizationId: string, promoId: string, options: { moneyFor: string | null; moneyAll?: boolean; detail?: boolean }): Promise<PromoReportingResult | null> {
  const promo = await tenantDb(organizationId).promo.findFirst({
    where: { ...NOT_DRAFT_PROMO, id: promoId },
    select: { promoCode: true, bucket: true, promoType: true, codes: { where: { kind: { in: ["creative", "alias"] } }, select: { codeKey: true } } },
  });
  if (!promo) return null;
  const bucket = promo.bucket === "front_end" || promo.bucket === "back_end" ? promo.bucket : null;
  return loadReportingResult(promoKeys(promo), { bucket, moneyFor: options.moneyFor, moneyAll: options.moneyAll, detail: options.detail });
}

/**
 * Results per promo from Reporting, for brand-level reads (real-world scores, tiers, training pairs, calibration, best
 * performers): `reported` holds every promo with Reporting sales rows (those never fall back to the Performance
 * import); `percentile` (0..1, the same-list pull rank) and `tier` are set once the pull is measured.
 */
export async function reportingPerformance(promos: readonly { id: string; promoCode: string | null; bucket?: string | null; codes?: readonly { codeKey: string }[] }[]): Promise<Map<string, { percentile: number | null; tier: DirectoryTier | null }>> {
  const keysByPromo = new Map(promos.map((p) => [p.id, promoKeys(p)]));
  const all = [...new Set([...keysByPromo.values()].flat())];
  if (!all.length) return new Map();
  const [reported, pulls] = await Promise.all([
    loadReportingKeys(all),
    platformTx((tx) => tx.promoPull.findMany({ where: { codeKey: { in: all }, kind: "current" }, select: PULL_SELECT })),
  ]);
  const map = currentPullMap(pulls);
  const out = new Map<string, { percentile: number | null; tier: DirectoryTier | null }>();
  for (const p of promos) {
    const keys = keysByPromo.get(p.id) ?? [];
    if (!keys.some((k) => reported.has(k))) continue;
    const bucket = p.bucket === "front_end" || p.bucket === "back_end" ? p.bucket : null;
    const pull = keys.map((k) => pullFor(map, k, bucket)).find(Boolean) ?? null;
    out.set(p.id, { percentile: pull?.rank ?? null, tier: tierOfRank(pull?.rank) });
  }
  return out;
}

/**
 * True when this organization's publications report through Reporting: a registry publication of a publisher (or
 * publication) linked to the organization has sales rows under its pub code (sales_records.item_code). Its promos'
 * results come from Reporting, so the Performance page's Google Sheet connection is not needed.
 */
export async function orgReportsThroughReporting(organizationId: string): Promise<boolean> {
  const [row] = await platformTx((tx) =>
    tx.$queryRaw<{ ok: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM ispy_publications pub
        JOIN ispy_publishers pp ON pp.id = pub.publisher_id AND pp.deleted_at IS NULL
        WHERE pub.deleted_at IS NULL AND pub.code IS NOT NULL AND pub.code <> ''
          AND (pub.linked_organization_id = ${organizationId}::uuid OR pp.linked_organization_id = ${organizationId}::uuid)
          AND EXISTS (SELECT 1 FROM sales_records s WHERE s.item_code = pub.code)
      ) AS ok`,
  );
  return row?.ok === true;
}

/**
 * Creative codes Reporting has for a publication's pub code (item code), newest first: the upload form's suggestions.
 * Codes only (no money). Only for a publication of a publisher linked to `organizationId` (or any, for the console).
 */
export async function suggestCreativeCodes(input: { publicationId: string; organizationId: string; console: boolean; limit?: number }): Promise<string[]> {
  const limit = Math.min(Math.max(input.limit ?? 40, 1), 200);
  const rows = await platformTx((tx) =>
    tx.$queryRaw<{ code: string }[]>`
      SELECT s.creative_code AS code
      FROM ispy_publications pub
      JOIN ispy_publishers pp ON pp.id = pub.publisher_id AND pp.deleted_at IS NULL
      JOIN sales_records s ON s.item_code = pub.code
      WHERE pub.id = ${input.publicationId}::uuid AND pub.deleted_at IS NULL AND pub.code IS NOT NULL AND pub.code <> ''
        AND (${input.console}::boolean OR pub.linked_organization_id = ${input.organizationId}::uuid OR pp.linked_organization_id = ${input.organizationId}::uuid)
        AND btrim(s.creative_code) NOT IN ('', '0')
      GROUP BY s.creative_code
      ORDER BY max(s.sale_date) DESC, s.creative_code
      LIMIT ${limit}`,
  );
  // One entry per code key (the first spelling seen, newest first).
  const seen = new Set<string>();
  return rows.map((r) => r.code.trim()).filter((code) => {
    const key = normalizeCode(code);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
