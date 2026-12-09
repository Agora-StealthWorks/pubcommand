"use server";

import { appendOrgAudit } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { assertAgentMay } from "@/lib/auth";
import { badgeApiBody, badgeAudit, parseBadgeForm } from "../../../../../modules/rooms/badges";
import { brandMembersById } from "./badge-members";
import { RoomsApiError } from "./client";
import { roomsAction, withMessage } from "./guard";
import { apiErrorMessage, brandRoom, roomPublications } from "./server";

/**
 * Live Rooms → User badges, and the room Chat tab's moderator chat switch. Each action: permission
 * check, brand check (brandRef = the current brand), the Webinar Rooms admin API call, then an
 * organization audit row (counts only: never member ids or emails).
 */

type Ctx = Awaited<ReturnType<typeof roomsAction>>;

function text(formData: FormData, key: string, max = 200): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

async function attempt<T>(step: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
  try {
    return { ok: true, value: await step() };
  } catch (error) {
    return { ok: false, error: apiErrorMessage(error) };
  }
}

function audit(ctx: Ctx, action: string, targetType: string, targetId: string, metadata: Record<string, string | number | boolean | null> = {}) {
  return appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action, targetType, targetId, metadata: { brandId: ctx.brand.id, app: "rooms", ...metadata } });
}

/** A badge of this brand, or "not found" (never another brand's badge). */
async function brandBadge(ctx: Ctx, badgeId: string) {
  const badge = (await ctx.api.listBadges(ctx.brand.id)).find((b) => b.id === badgeId);
  if (!badge) throw new RoomsApiError(404, "not_found", "That badge is not in this brand.");
  return badge;
}

/** Add a badge, or save one (badgeId). */
export async function saveBadgeAction(formData: FormData) {
  const badgeId = text(formData, "badgeId", 64);
  const back = badgeId ? `/rooms/badges?edit=${encodeURIComponent(badgeId)}` : "/rooms/badges";
  const ctx = await roomsAction("rooms.write", back);
  const result = await attempt(async () => {
    const picked = formData.getAll("memberIds").filter((v): v is string => typeof v === "string");
    const [pubs, members] = await Promise.all([roomPublications(ctx.resolved.id, ctx.brand.id), brandMembersById(ctx.resolved.id, ctx.brand.id, picked)]);
    const parsed = parseBadgeForm(formData, { publicationIds: pubs.all.map((p) => p.id), memberIds: members.map((m) => m.id) });
    if (!parsed.ok) throw new RoomsApiError(400, "form", parsed.error);
    if (badgeId) {
      await brandBadge(ctx, badgeId);
      return { badge: await ctx.api.updateBadge(badgeId, badgeApiBody(parsed.values, "update")), values: parsed.values, created: false };
    }
    const body = badgeApiBody(parsed.values, "create");
    return { badge: await ctx.api.createBadge({ ...body, brandRef: ctx.brand.id, name: parsed.values.name }), values: parsed.values, created: true };
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  const { badge, values, created } = result.value;
  await audit(ctx, created ? "rooms.badge.created" : "rooms.badge.updated", "room_badge", badge.id, { name: badge.name, ...badgeAudit(values) });
  redirect(withMessage(`/rooms/badges?edit=${encodeURIComponent(badge.id)}`, "notice", created ? `Badge "${badge.name}" added.` : `Badge "${badge.name}" saved.`));
}

export async function deleteBadgeAction(formData: FormData) {
  await assertAgentMay("delete", "rooms");
  const badgeId = text(formData, "badgeId", 64);
  const back = "/rooms/badges";
  const ctx = await roomsAction("rooms.write", back);
  const result = await attempt(async () => {
    const badge = await brandBadge(ctx, badgeId);
    await ctx.api.deleteBadge(badgeId);
    return badge;
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.badge.deleted", "room_badge", badgeId, { name: result.value.name, rule: result.value.rule });
  redirect(withMessage(back, "notice", `Badge "${result.value.name}" deleted. Old messages no longer show it.`));
}

/** Room → Chat → Moderator chat: the staff-only chat above the room chat, on or off. */
export async function saveModChatAction(formData: FormData) {
  const roomId = text(formData, "roomId", 64);
  const back = `/rooms/${roomId}/chat#mod-chat`;
  const ctx = await roomsAction("rooms.write", back);
  const modChat = text(formData, "modChat") === "on";
  const result = await attempt(async () => {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    return ctx.api.updateRoom(roomId, { modChat });
  });
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await audit(ctx, "rooms.room.updated", "room", roomId, { modChat });
  redirect(withMessage(back, "notice", modChat ? "Moderator chat is on." : "Moderator chat is off."));
}
