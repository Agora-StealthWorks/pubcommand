/** Reporting → Mailings: group-by, filter and sort choices, shared by the server page and the browser (no server imports). */

import { formatUsd } from "../reporting/format";

export type MailGroup = "send" | "list" | "pub" | "sender" | "offer" | "day";
export const MAIL_GROUPS: { key: MailGroup; label: string; plural: string }[] = [
  { key: "send", label: "Send", plural: "Sends" },
  { key: "list", label: "List", plural: "Lists" },
  { key: "pub", label: "Publication", plural: "Publications" },
  { key: "sender", label: "Sender", plural: "Senders" },
  { key: "offer", label: "Offer", plural: "Offers" },
  { key: "day", label: "Day", plural: "Days" },
];

/** Filter dropdowns: URL key → label. */
export const MAIL_FILTERS = [
  { key: "snd", label: "Sender" },
  { key: "lst", label: "List" },
  { key: "pub", label: "Publication" },
  { key: "ct", label: "Campaign type" },
  { key: "lt", label: "List type" },
  { key: "off", label: "Offer" },
  { key: "own", label: "Offer owner" },
] as const;
export type MailFilterKey = (typeof MAIL_FILTERS)[number]["key"];

export const MAIL_SEEN = [
  { key: "all", label: "All" },
  { key: "yes", label: "Seen" },
  { key: "no", label: "Not seen" },
] as const;
export type MailSeenKey = (typeof MAIL_SEEN)[number]["key"];

export type MailSortKey = "key" | "date" | "sends" | "mailed" | "open" | "click" | "revenue" | "rpm";
export const MAIL_SORTS: readonly MailSortKey[] = ["key", "date", "sends", "mailed", "open", "click", "revenue", "rpm"];

/** 0.2735 → "27.4%". */
export function pct(value: number | null, digits = 1): string {
  return value == null ? "—" : `${(value * 100).toFixed(digits)}%`;
}

// Plain helpers live here, not in the "use client" rows file: a server page cannot call a function from a client file.
export function dayShort(day: string | null): string {
  return day ? new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "—";
}

/** Revenue per 1,000 mailed. */
export function rpm(revenueCents: number, mailed: number): string {
  return mailed > 0 ? formatUsd(Math.round((revenueCents / mailed) * 1000)) : "—";
}
