/**
 * Which of Reporting's creative codes have been put through Promo Analyzer: code → the universal promo record
 * (`promos`, through its `promo_codes` creative and alias rows). Resolved at read time in one query for a whole page of
 * codes (no copied fields, no per-row reads). Codes match the way Reporting matches them (normalizeCode: upper case,
 * letters and digits only), so "IMCBLACK26 - 1" finds a promo coded "IMCBLACK26-1".
 *
 * The ◆ shows for every launched promo across PubCommand (Stephen, 2026-12-10): the viewer's own promos open the
 * promo record, another organization's the read-only shared page, and a promo PubCommand staff captured (market) the
 * market page. Draft promos (not launched yet) never show.
 */
import { platformTx } from "@pubcommand/db";
import { normalizeCode } from "../../../../../modules/promo-studio/performance";

export type CodePromoLink = { promoId: string; title: string; href: string };

/** The code keys of these codes, deduplicated, blanks and "0" left out. */
export function linkKeys(codes: readonly string[]): string[] {
  return [...new Set(codes.map(normalizeCode).filter((key) => key && key !== "0"))];
}

type Row = { codeKey: string; promoId: string; title: string; organizationId: string; ownership: string };

/** Where the viewer opens this promo: the console and the owner the record, a staff capture the market page, any other organization's promo the read-only shared page. */
export function promoHref(row: Pick<Row, "promoId" | "organizationId" | "ownership">, viewerOrgId: string | null): string {
  if (!viewerOrgId || row.organizationId === viewerOrgId) return `/promo-studio/${row.promoId}`;
  return row.ownership === "external" ? `/promo-studio/market/${row.promoId}` : `/promo-studio/shared/${row.promoId}`;
}

/**
 * Code key → the promo it belongs to and where the viewer opens it. `organizationId`: the viewing organization (its
 * own promo wins a shared code); null for the admin console. Deleted,
 * merged-away and draft promos (a promo project's promo before launch) are left out. When several promos share a
 * code, the viewer's own wins, then the oldest.
 */
export async function promosForCreativeCodes(codes: readonly string[], scope: { organizationId: string | null }): Promise<Map<string, CodePromoLink>> {
  const keys = linkKeys(codes);
  if (!keys.length) return new Map();
  const viewer = scope.organizationId;
  const rows = await platformTx((tx) =>
      tx.$queryRaw<Row[]>`
        SELECT pc.code_key AS "codeKey", p.id::text AS "promoId", p.title, p.organization_id::text AS "organizationId",
               p.ownership
        FROM promo_codes pc
        JOIN promos p ON p.id = pc.promo_id
        WHERE pc.code_key = ANY(${keys}::text[]) AND pc.kind IN ('creative', 'alias')
          AND p.deleted_at IS NULL AND p.merged_into_id IS NULL AND p.lifecycle <> 'draft'
        ORDER BY (p.organization_id = ${viewer}::uuid) DESC NULLS LAST, p.created_at ASC, p.id ASC`,
  );
  const out = new Map<string, CodePromoLink>();
  for (const row of rows) {
    if (out.has(row.codeKey)) continue;
    out.set(row.codeKey, { promoId: row.promoId, title: row.title, href: promoHref(row, viewer) });
  }
  return out;
}
