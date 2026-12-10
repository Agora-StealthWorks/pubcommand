/**
 * Which of Reporting's creative codes have been put through Promo Analyzer: code → the universal promo record
 * (`promos`, through its `promo_codes` creative and alias rows). Resolved at read time in one query for a whole page of
 * codes (no copied fields, no per-row reads). Codes match the way Reporting matches them (normalizeCode: upper case,
 * letters and digits only), so "IMCBLACK26 - 1" finds a promo coded "IMCBLACK26-1".
 *
 * The ◆ shows for every launched promo the viewer can open, across PubCommand (Stephen, 2026-12-10), not only the
 * viewer's own: its own promos open the promo record, another organization's open the read-only shared page, and a
 * promo PubCommand staff captured (market) opens the market page. Draft promos (not launched yet) never show.
 */
import { platformTx } from "@pubcommand/db";
import { normalizeCode } from "../../../../../modules/promo-studio/performance";
import { readPlatformSharing } from "../promo-model/sharing";

export type CodePromoLink = { promoId: string; title: string; href: string };

/** The code keys of these codes, deduplicated, blanks and "0" left out. */
export function linkKeys(codes: readonly string[]): string[] {
  return [...new Set(codes.map(normalizeCode).filter((key) => key && key !== "0"))];
}

type Row = { codeKey: string; promoId: string; title: string; organizationId: string; ownership: string; visibility: string | null; shares: boolean };

/** Where the viewer opens this promo, or null when it may not (the shared and market pages check again on open). */
export function promoHref(row: Pick<Row, "promoId" | "organizationId" | "ownership" | "visibility" | "shares">, viewerOrgId: string | null, platformSharing: boolean): string | null {
  const record = `/promo-studio/${row.promoId}`;
  if (!viewerOrgId) return record; // the console: every promo, any visibility
  if (row.visibility === "platform") return null; // "Platform admins only"
  if (row.organizationId === viewerOrgId) return record;
  // Another organization's promo (or a staff capture): only when shared with all organizations. A promo found by a
  // creative code defaults to "All organizations" (visibility.ts), so only a staff choice of "Organization only" hides it.
  if (row.visibility === "organization") return null;
  if (row.ownership === "external") return `/promo-studio/market/${row.promoId}`;
  if (!platformSharing || !row.shares) return null;
  return `/promo-studio/shared/${row.promoId}`;
}

/**
 * Code key → the promo it belongs to and where the viewer opens it. `organizationId`: the viewing organization (its
 * own promos first, then other organizations' shared ones); null for the admin console (every promo). Deleted,
 * merged-away and draft promos (a promo project's promo before launch) are left out. When several promos share a
 * code, the viewer's own wins, then the oldest.
 */
export async function promosForCreativeCodes(codes: readonly string[], scope: { organizationId: string | null }): Promise<Map<string, CodePromoLink>> {
  const keys = linkKeys(codes);
  if (!keys.length) return new Map();
  const viewer = scope.organizationId;
  const [rows, platformSharing] = await Promise.all([
    platformTx((tx) =>
      tx.$queryRaw<Row[]>`
        SELECT pc.code_key AS "codeKey", p.id::text AS "promoId", p.title, p.organization_id::text AS "organizationId",
               p.ownership, p.visibility, COALESCE(s.share_sent_promos, true) AS "shares"
        FROM promo_codes pc
        JOIN promos p ON p.id = pc.promo_id
        LEFT JOIN org_settings s ON s.organization_id = p.organization_id
        WHERE pc.code_key = ANY(${keys}::text[]) AND pc.kind IN ('creative', 'alias')
          AND p.deleted_at IS NULL AND p.merged_into_id IS NULL AND p.lifecycle <> 'draft'
        ORDER BY (p.organization_id = ${viewer}::uuid) DESC NULLS LAST, p.created_at ASC, p.id ASC`,
    ),
    viewer ? readPlatformSharing() : Promise.resolve(true),
  ]);
  const out = new Map<string, CodePromoLink>();
  for (const row of rows) {
    if (out.has(row.codeKey)) continue;
    const href = promoHref(row, viewer, platformSharing);
    if (href) out.set(row.codeKey, { promoId: row.promoId, title: row.title, href });
  }
  return out;
}
