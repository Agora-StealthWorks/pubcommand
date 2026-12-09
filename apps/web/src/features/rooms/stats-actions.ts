"use server";

import { appendPlatformAudit } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { assertAgentMay } from "@/lib/auth";
import { roomsAction, withMessage } from "./guard";
import { apiErrorMessage, brandRoom } from "./server";
import { mayResetRoomStats } from "./stats-admin";

/**
 * A room's Stats tab → Reset stats / Undo reset. PubCommand platform admins only: the page hides
 * the button from everyone else and these actions check again. Nothing is deleted in Webinar
 * Rooms: a reset only makes stats count from now. Logged in the platform audit (targetType room).
 */

function text(formData: FormData, key: string, max = 200): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** Back to the Stats tab, keeping the range the admin was looking at. */
function backTo(roomId: string, formData: FormData): string {
  const query = text(formData, "query", 400).replace(/^\?/, "");
  const params = new URLSearchParams(query);
  params.delete("error");
  params.delete("notice");
  const qs = params.toString();
  return `/rooms/${encodeURIComponent(roomId)}/stats${qs ? `?${qs}` : ""}`;
}

async function statsResetStep(formData: FormData, undo: boolean) {
  const roomId = text(formData, "roomId", 64);
  const back = backTo(roomId, formData);
  await assertAgentMay("admin", "rooms");
  const ctx = await roomsAction("rooms.manage", back);
  if (!(await mayResetRoomStats(ctx))) redirect(withMessage(back, "error", "Only PubCommand platform admins can reset a room's stats."));
  if (!undo && formData.get("confirm") !== "on") redirect(withMessage(back, "error", "Tick Sure to reset the stats."));
  let result: { ok: true; statsResetAt: string | null } | { ok: false; error: string };
  try {
    await brandRoom(ctx.api, roomId, ctx.brand.id);
    const answer = undo ? await ctx.api.undoStatsReset(roomId) : await ctx.api.resetStats(roomId);
    result = { ok: true, statsResetAt: answer.statsResetAt ?? null };
  } catch (error) {
    result = { ok: false, error: apiErrorMessage(error) };
  }
  if (!result.ok) redirect(withMessage(back, "error", result.error));
  await appendPlatformAudit({
    actorId: ctx.actorId,
    action: undo ? "rooms.stats_reset_undone" : "rooms.stats_reset",
    targetType: "room",
    targetId: roomId,
    metadata: { organizationId: ctx.resolved.id, brandId: ctx.brand.id, app: "rooms", statsResetAt: result.statsResetAt },
  });
  redirect(withMessage(back, "notice", undo ? "Reset undone. Stats count everything again." : "Stats reset. They count from now on."));
}

/** Reset a room's stats: they count from now on (needs the Sure tick box). */
export async function resetRoomStatsAction(formData: FormData) {
  await statsResetStep(formData, false);
}

/** Undo a stats reset: stats count everything again. */
export async function undoRoomStatsResetAction(formData: FormData) {
  await statsResetStep(formData, true);
}
