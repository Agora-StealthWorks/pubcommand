/**
 * Live Reporting: today's order flow (Eastern time). Amounts are US dollars as numbers, the way the order feeds send
 * them. Shared by the server and the browser (no Node imports here).
 */

export type RankedRow = { name: string; orders: number; revenue: number };

export type PromoRow = {
  campaign: string;
  code: string;
  /** The promo link name and URL from the feed (the page the order came through). */
  linkName: string;
  url: string;
  source: string;
  method: string;
  orders: number;
  revenue: number;
  /** The PubCommand promo record for this code, when one matches (resolved at read time, never stored). */
  promoId?: string;
  promoTitle?: string;
  /** Where the viewer opens the promo (own record, shared page or market page). */
  promoHref?: string;
};

/** One group's live board (Joe's Oxford "Live Order Tracker" shape). */
export type LiveBoard = {
  revenue: number;
  orders: number;
  /** Revenue per Eastern hour, 24 entries (0 = midnight). */
  hours: number[];
  publications: RankedRow[];
  offers: RankedRow[];
  promos: PromoRow[];
  checkedAt: string;
};

/** One group on the all-groups view (Joe's "Agora Dash" card). */
export type GroupTotal = {
  id: string;
  name: string;
  feedLabel: string;
  connected: boolean;
  ok: boolean;
  revenue: number;
  orders: number;
  /** Revenue per Eastern hour when the feed gives it; null for batch totals. */
  hours: number[] | null;
  /** Why the numbers are missing or stale (not connected, an error…). */
  note: string;
  /** True when the viewer can open this group's full board (Oxford-style page). */
  hasBoard: boolean;
  /** The group has a full board, but it is locked to its organization and this viewer is not in it. */
  locked: boolean;
};

export type AllGroups = {
  total: number;
  totalOrders: number;
  hours: number[];
  groups: GroupTotal[];
  checkedAt: string;
};

export type SourceKind = "none" | "sandlot_board" | "sandlot_group" | "keen" | "trackasaurus";

export const SOURCE_KINDS: { value: SourceKind; label: string; hint: string }[] = [
  { value: "none", label: "Not connected", hint: "Shows the card with no numbers." },
  { value: "sandlot_board", label: "Board endpoint (Joe's Sandlot format)", hint: "A URL that returns a full board (like /oxford/api/data) and its access token." },
  { value: "sandlot_group", label: "Group totals endpoint (Joe's Sandlot format)", hint: "A URL that returns every group's totals (like /agora/api/totals); this group's key is read from it." },
  { value: "keen", label: "Keen order stream", hint: "Keen project ID and read key; field names can be changed under Advanced." },
  { value: "trackasaurus", label: "Trackasaurus (not built yet)", hint: "Needs Trackasaurus API access." },
];

/** True when this kind gives a full board (hours, publications, offers, promo codes). */
export function kindHasBoard(kind: string): boolean {
  return kind === "sandlot_board" || kind === "keen";
}

export function emptyHours(): number[] {
  return Array.from({ length: 24 }, () => 0);
}
