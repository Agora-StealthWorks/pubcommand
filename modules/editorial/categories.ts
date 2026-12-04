/**
 * The three kinds of calendar item a publication sends: an Issue (the regular letter), an Update and a
 * Livestream. Fixed list. A calendar item's type is `calendar_issues.issue_type` (one of these keys, default
 * "issue"), and a publication can have one publishing schedule per category (schedule.ts).
 */
export const ITEM_CATEGORIES = ["issue", "update", "livestream"] as const;
export type ItemCategory = (typeof ITEM_CATEGORIES)[number];

export const ITEM_CATEGORY_LABELS: Record<ItemCategory, string> = { issue: "Issue", update: "Update", livestream: "Livestream" };
export const ITEM_CATEGORY_PLURALS: Record<ItemCategory, string> = { issue: "Issues", update: "Updates", livestream: "Livestreams" };
/** Lower-case nouns for sentences ("Plan this update"). */
export const ITEM_CATEGORY_NOUNS: Record<ItemCategory, string> = { issue: "issue", update: "update", livestream: "livestream" };
/** Small label colors (Update amber, Livestream teal); Issue has none, so a plain issue stays plain. */
export const ITEM_CATEGORY_BADGE: Record<ItemCategory, string> = {
  issue: "bg-[#eef4ff] text-[#1e3a8a]",
  update: "bg-[#fef0c7] text-[#93370d]",
  livestream: "bg-[#ccfbef] text-[#125d56]",
};

export function isItemCategory(value: unknown): value is ItemCategory {
  return typeof value === "string" && (ITEM_CATEGORIES as readonly string[]).includes(value);
}

/** A key or label ("update", "Update", "Live stream") → the category, or null when it is none of them. */
export function parseItemCategory(value: unknown): ItemCategory | null {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase().replace(/[\s_-]+/g, "");
  if (v === "issue") return "issue";
  if (v === "update") return "update";
  if (v === "livestream") return "livestream";
  return null;
}

/** A stored type → its category; anything else (null, old free text) is an Issue. */
export function itemCategoryOf(issueType: string | null | undefined): ItemCategory {
  return isItemCategory(issueType) ? issueType : "issue";
}

export function itemCategoryLabel(issueType: string | null | undefined): string {
  return ITEM_CATEGORY_LABELS[itemCategoryOf(issueType)];
}
