/** Copy lab links and limits. No imports, so client components can use them. */

export const MIN_VARIANTS = 2;
export const MAX_VARIANTS = 5;
export const VARIANT_KEYS = ["A", "B", "C", "D", "E"] as const;
export type VariantKey = (typeof VARIANT_KEYS)[number];

export const COPY_LAB_PATH = "/promo-studio/copy-lab";

/**
 * "Open in Copy lab": a new comparison pre-filled with the promo's current version and the given draft version.
 * The same path works on organization sites and in the admin console.
 */
export function copyLabNewHref(promoId: string, versionId: string): string {
  return `${COPY_LAB_PATH}?new=1&promo=${encodeURIComponent(promoId)}&version=${encodeURIComponent(versionId)}`;
}
