/**
 * Which of Reporting's creative codes have been put through Promo Analyzer: code → the universal promo record
 * (`promos`, through its `promo_codes` creative and alias rows). Resolved at read time in one query for a whole page of
 * codes (no copied fields, no per-row reads). Codes match the way Reporting matches them (normalizeCode: upper case,
 * letters and digits only), so "IMCBLACK26 - 1" finds a promo coded "IMCBLACK26-1".
 */
import { NOT_DRAFT_PROMO, platformTx } from "@pubcommand/db";
import { normalizeCode } from "../../../../../modules/promo-studio/performance";

export type CodePromoLink = { promoId: string; title: string };

/** The code keys of these codes, deduplicated, blanks and "0" left out. */
export function linkKeys(codes: readonly string[]): string[] {
  return [...new Set(codes.map(normalizeCode).filter((key) => key && key !== "0"))];
}

/**
 * Code key → the promo it belongs to. `organizationId`: only promos owned by that organization (an organization's view);
 * null for the admin console, where platform staff see every organization's promos. Deleted, merged-away and draft
 * promos (a promo project's promo before launch) are left out. When several promos share a code, the oldest wins.
 */
export async function promosForCreativeCodes(codes: readonly string[], scope: { organizationId: string | null }): Promise<Map<string, CodePromoLink>> {
  const keys = linkKeys(codes);
  if (!keys.length) return new Map();
  const rows = await platformTx((tx) =>
    tx.promoCode.findMany({
      where: {
        codeKey: { in: keys },
        kind: { in: ["creative", "alias"] },
        ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
        promo: { ...NOT_DRAFT_PROMO, deletedAt: null, mergedIntoId: null },
      },
      orderBy: [{ promo: { createdAt: "asc" } }, { promoId: "asc" }],
      select: { codeKey: true, promo: { select: { id: true, title: true } } },
    }),
  );
  const out = new Map<string, CodePromoLink>();
  for (const row of rows) if (!out.has(row.codeKey)) out.set(row.codeKey, { promoId: row.promo.id, title: row.promo.title });
  return out;
}
