/**
 * Live Rooms chat roles. One per organization membership (`memberships.chatroom_role`, a DB CHECK
 * keeps it to these values). Set in Console → Users and organization Settings → Users; staff
 * sign-in to Live Rooms (`/api/live-rooms/staff-sign-in`) sends every role other than "none".
 */

export const CHATROOM_ROLES = ["none", "moderator", "host", "admin", "guest_expert"] as const;

export type ChatroomRole = (typeof CHATROOM_ROLES)[number];

export const CHATROOM_ROLE_LABELS: Record<ChatroomRole, string> = {
  none: "None",
  moderator: "Moderator",
  host: "Host",
  admin: "Admin",
  guest_expert: "Guest expert",
};

export function isChatroomRole(value: unknown): value is ChatroomRole {
  return typeof value === "string" && (CHATROOM_ROLES as readonly string[]).includes(value);
}

/** The label for a stored value (an unknown value shows as None). */
export function chatroomRoleLabel(value: string | null | undefined): string {
  return isChatroomRole(value) ? CHATROOM_ROLE_LABELS[value] : CHATROOM_ROLE_LABELS.none;
}

export const CHATROOM_LABEL_MAX = 24;

/** A chat label as typed: spaces tidied; null when too long or with characters a name never needs. */
export function cleanChatroomLabel(value: unknown): string | null {
  const label = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if ([...label].length > CHATROOM_LABEL_MAX || /[<>\p{Cc}]/u.test(label)) return null;
  return label;
}

export const CHATROOM_LABEL_HELP = `Shown on their chat messages instead of the role, like "Publisher" (${CHATROOM_LABEL_MAX} characters at most). Empty uses the role's name.`;
