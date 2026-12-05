/**
 * Calendar item types. Fixed list. A calendar item's type is `calendar_issues.issue_type` (one of ITEM_TYPES,
 * default "issue").
 *
 * - Schedule categories (ITEM_CATEGORIES): an Issue (the regular letter), an Update and a Livestream. A publication can
 *   have one publishing schedule per category (schedule.ts) and the Editorial planner fills their slots.
 * - Promo Launch: an item type only (the send that launches a promo project's promo). It has no publishing schedule
 *   and never fills a planner slot.
 */
export const ITEM_CATEGORIES = ["issue", "update", "livestream"] as const;
export type ItemCategory = (typeof ITEM_CATEGORIES)[number];

/** Every item type: the schedule categories plus Promo Launch. */
export const ITEM_TYPES = [...ITEM_CATEGORIES, "promo_launch"] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

export const ITEM_TYPE_LABELS: Record<ItemType, string> = { issue: "Issue", update: "Update", livestream: "Livestream", promo_launch: "Promo Launch" };
export const ITEM_TYPE_PLURALS: Record<ItemType, string> = { issue: "Issues", update: "Updates", livestream: "Livestreams", promo_launch: "Promo Launches" };
/** Lower-case nouns for sentences ("Plan this update"). */
export const ITEM_TYPE_NOUNS: Record<ItemType, string> = { issue: "issue", update: "update", livestream: "livestream", promo_launch: "promo launch" };
/** Small label colors (Update amber, Livestream teal, Promo Launch violet); a plain issue shows no label in most places. */
export const ITEM_TYPE_BADGE: Record<ItemType, string> = {
  issue: "bg-[#eef4ff] text-[#1e3a8a]",
  update: "bg-[#fef0c7] text-[#93370d]",
  livestream: "bg-[#ccfbef] text-[#125d56]",
  promo_launch: "bg-[#efe9ff] text-[#5b21b6]",
};

export const ITEM_CATEGORY_LABELS: Record<ItemCategory, string> = { issue: "Issue", update: "Update", livestream: "Livestream" };
export const ITEM_CATEGORY_PLURALS: Record<ItemCategory, string> = { issue: "Issues", update: "Updates", livestream: "Livestreams" };
/** Lower-case nouns for sentences ("Plan this update"). */
export const ITEM_CATEGORY_NOUNS: Record<ItemCategory, string> = { issue: "issue", update: "update", livestream: "livestream" };
export const ITEM_CATEGORY_BADGE: Record<ItemCategory, string> = {
  issue: ITEM_TYPE_BADGE.issue,
  update: ITEM_TYPE_BADGE.update,
  livestream: ITEM_TYPE_BADGE.livestream,
};

export function isItemCategory(value: unknown): value is ItemCategory {
  return typeof value === "string" && (ITEM_CATEGORIES as readonly string[]).includes(value);
}

export function isItemType(value: unknown): value is ItemType {
  return typeof value === "string" && (ITEM_TYPES as readonly string[]).includes(value);
}

function squash(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_-]+/g, "");
}

/** A schedule category key or label ("update", "Update", "Live stream") → the category, or null when it is none of them. */
export function parseItemCategory(value: unknown): ItemCategory | null {
  if (typeof value !== "string") return null;
  const v = squash(value);
  if (v === "issue") return "issue";
  if (v === "update") return "update";
  if (v === "livestream") return "livestream";
  return null;
}

/** An item type key or label ("promo_launch", "Promo Launch", "Update") → the type, or null when it is none of them. */
export function parseItemType(value: unknown): ItemType | null {
  const category = parseItemCategory(value);
  if (category) return category;
  if (typeof value !== "string") return null;
  return squash(value) === "promolaunch" ? "promo_launch" : null;
}

/** A stored type → its schedule category; anything else (Promo Launch, null, old free text) reads as an Issue. The
 * Planner leaves Promo Launch items out in its query (features/calendar/planner.ts), so they never fill a slot. */
export function itemCategoryOf(issueType: string | null | undefined): ItemCategory {
  return isItemCategory(issueType) ? issueType : "issue";
}

/** A stored type → the item type; anything else (null, old free text) is an Issue. */
export function itemTypeOf(issueType: string | null | undefined): ItemType {
  return isItemType(issueType) ? issueType : "issue";
}

/** The type's label ("Issue", "Update", "Livestream", "Promo Launch"). */
export function itemCategoryLabel(issueType: string | null | undefined): string {
  return ITEM_TYPE_LABELS[itemTypeOf(issueType)];
}

/**
 * The List's quick add: "event" (the default), "promo_launch", or "refused" for an issue, update or livestream (those
 * are planned in the Editorial Calendar).
 */
export function quickAddKind(value: unknown): "event" | "promo_launch" | "refused" {
  const type = parseItemType(value);
  if (!type) return "event";
  return type === "promo_launch" ? "promo_launch" : "refused";
}

/** Live items: the calendar item types that are live events (the List's week strip, its "Live events" filter). */
export const LIVE_ITEM_TYPES: readonly ItemType[] = ["livestream", "promo_launch"];

/** The List's "Live events" type filter (?itype=live): events, livestreams and promo launches. */
export const LIVE_FILTER = "live";
