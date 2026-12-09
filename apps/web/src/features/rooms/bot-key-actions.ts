"use server";

import { appendOrgAudit } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { assertAgentMay } from "@/lib/auth";
import { RoomsBotError, roomsBotClient } from "./bot-client";
import { BOT_KEY, botKeyStatus, removeBotKey, saveBotKey } from "./bot-key";
import { roomsAction, withMessage } from "./guard";
import { apiErrorMessage } from "./server";

/**
 * Live Rooms → Bots → "Use with AI agents": store or remove the brand's bot key (rooms.manage).
 * A pasted key is checked with Webinar Rooms first (GET /api/bot/channels names its bot), and the
 * bot must be one of this brand's. The key never goes into a redirect, a log or an audit row.
 */

const BACK = "/rooms/bots";

type Ctx = Awaited<ReturnType<typeof roomsAction>>;

function audit(ctx: Ctx, action: string, botId: string) {
  return appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action, targetType: "room_bot", targetId: botId, metadata: { brandId: ctx.brand.id, app: "rooms" } });
}

export async function saveAgentBotKeyAction(formData: FormData) {
  const ctx = await roomsAction("rooms.manage", BACK);
  const raw = formData.get("key");
  const key = typeof raw === "string" ? raw.trim() : "";
  if (!BOT_KEY.test(key)) redirect(withMessage(BACK, "error", "Paste a bot key: it starts with wrb_. Lost it? Delete the bot and add it again."));
  let botId: string;
  try {
    const { bot } = await roomsBotClient(ctx.api.config.publicUrl, key).channels();
    const brandBots = await ctx.api.listBots(ctx.brand.id);
    if (!brandBots.some((b) => b.id === bot.id)) throw new RoomsBotError(403, "other_brand", `That key belongs to a bot of another brand. Switch to that brand, or paste a key of one of ${ctx.brand.name}'s bots.`);
    botId = bot.id;
  } catch (error) {
    const message = error instanceof RoomsBotError ? (error.status === 401 ? "Webinar Rooms does not know that key (wrong key, or the bot was deleted)." : error.message) : apiErrorMessage(error);
    redirect(withMessage(BACK, "error", message));
  }
  const { hint } = await saveBotKey({ organizationId: ctx.resolved.id, brandId: ctx.brand.id, botId, key, actorId: ctx.actorId });
  await audit(ctx, "rooms.bot.agent_key_saved", botId);
  redirect(withMessage(BACK, "notice", `Key saved (${hint}). AI agents can now use this bot.`));
}

export async function removeAgentBotKeyAction() {
  await assertAgentMay("delete", "rooms");
  const ctx = await roomsAction("rooms.manage", BACK);
  const stored = await botKeyStatus(ctx.resolved.id, ctx.brand.id);
  if (!stored) redirect(withMessage(BACK, "notice", "No key was stored."));
  await removeBotKey(ctx.resolved.id, ctx.brand.id);
  await audit(ctx, "rooms.bot.agent_key_removed", stored.botId);
  redirect(withMessage(BACK, "notice", "Stored key removed. AI agents can no longer post as this bot. The bot itself still works."));
}
