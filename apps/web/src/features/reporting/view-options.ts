/** Group-by and Pub Type choices, shared by the server page and the browser filter bar (no server imports). */

export type Group = "creative" | "pub" | "affiliate";
export const GROUPS: { key: Group; label: string; column: string; plural: string }[] = [
  { key: "creative", label: "Creative code", column: "creative_code", plural: "Creative codes" },
  { key: "pub", label: "Pub", column: "item_code", plural: "Pubs" },
  { key: "affiliate", label: "Affiliate", column: "affiliate", plural: "Affiliates" },
];

/** The Pub Type buttons. A row matches on its Pub Type with case, spaces and dashes ignored. */
export const PUB_TYPES = [
  { key: "all", label: "All", match: null },
  { key: "front", label: "Front-End", match: "frontend" },
  { key: "back", label: "Back-End", match: "backend" },
  { key: "product", label: "Product", match: "product" },
] as const;
export type PubTypeKey = (typeof PUB_TYPES)[number]["key"];

/**
 * The Market buttons: All, Financial or Health. A sales row's market is its affiliate's publisher in the Publications
 * registry (feed HEALTH, or a child of a HEALTH group, is Health); everything else, unmatched affiliates included, is
 * Financial. The console starts on All; an organization starts on its brand's niche.
 */
export const MARKETS = [
  { key: "all", label: "All" },
  { key: "financial", label: "Financial" },
  { key: "health", label: "Health" },
] as const;
export type MarketKey = (typeof MARKETS)[number]["key"];

/** A brand niche → the market an organization's Sales page opens on. */
export function marketOfNiche(niche: string | null | undefined): MarketKey {
  return niche === "health" ? "health" : niche === "finance" ? "financial" : "all";
}
