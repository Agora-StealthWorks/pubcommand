import { decryptSecret, encryptSecret, secretHint } from "@pubcommand/auth";
import { tenantDb } from "@pubcommand/db";

/**
 * The bot key a brand's AI agents post with (Live Rooms → Bots → "Use with AI agents"), stored in
 * rooms_bot_keys: one per brand, encrypted with AUTH_SECRET (AES-256-GCM, @pubcommand/auth
 * secret-box, purpose "rooms-bot-key"). Only "wrb_…1234" is ever shown again. The key is never
 * logged, audited or put in a URL, and the MCP tools (features/agents/rooms-bot-tools.ts) send it
 * only as the Authorization header to Webinar Rooms.
 */

export const BOT_KEY_PURPOSE = "rooms-bot-key";
/** The Webinar Rooms bot key format (src/lib/bots.ts there: wrb_ + 24 random bytes, base64url). */
export const BOT_KEY = /^wrb_[\w-]{20,200}$/;

function authSecret(): string {
  const value = process.env.AUTH_SECRET ?? "";
  if (value.length < 16) throw new Error("AUTH_SECRET must be at least 16 characters.");
  return value;
}

/** "wrb_…1234": what the Bots page shows for a stored key. */
export function botKeyHint(key: string): string {
  return `wrb_${secretHint(key)}`;
}

export type BotKeyStatus = { botId: string; hint: string; updatedAt: Date };

/** The stored key's bot and hint (never the key), or null. */
export async function botKeyStatus(organizationId: string, brandId: string): Promise<BotKeyStatus | null> {
  const row = await tenantDb(organizationId).roomsBotKey.findFirst({ where: { brandId }, select: { botId: true, keyHint: true, updatedAt: true } });
  return row ? { botId: row.botId, hint: row.keyHint, updatedAt: row.updatedAt } : null;
}

/** Stores (or replaces) the brand's bot key. The caller has checked the bot belongs to the brand. */
export async function saveBotKey(input: { organizationId: string; brandId: string; botId: string; key: string; actorId: string | null }): Promise<{ hint: string }> {
  const key = input.key.trim();
  if (!BOT_KEY.test(key)) throw new Error("Not a Webinar Rooms bot key.");
  const data = { botId: input.botId, keyEnc: encryptSecret(key, authSecret(), BOT_KEY_PURPOSE), keyHint: botKeyHint(key) };
  const db = tenantDb(input.organizationId);
  const updated = await db.roomsBotKey.updateMany({ where: { brandId: input.brandId }, data });
  if (!updated.count) await db.roomsBotKey.create({ data: { organizationId: input.organizationId, brandId: input.brandId, ...data, createdById: input.actorId } });
  return { hint: data.keyHint };
}

/** Deletes the brand's stored key (all of them, or only when it is for this bot). Returns how many went. */
export async function removeBotKey(organizationId: string, brandId: string, botId?: string): Promise<number> {
  const result = await tenantDb(organizationId).roomsBotKey.deleteMany({ where: { brandId, ...(botId ? { botId } : {}) } });
  return result.count;
}

/** The plain key, for the MCP tools only. Null when none is stored; throws when it can no longer be read. */
export async function loadBotKey(organizationId: string, brandId: string): Promise<{ botId: string; key: string } | null> {
  const row = await tenantDb(organizationId).roomsBotKey.findFirst({ where: { brandId }, select: { botId: true, keyEnc: true } });
  if (!row) return null;
  const key = decryptSecret(row.keyEnc, authSecret(), BOT_KEY_PURPOSE);
  if (!key) throw new Error("The stored bot key cannot be read (AUTH_SECRET changed?). Save it again on Live Rooms → Bots.");
  return { botId: row.botId, key };
}

/** The brands (of these) that have a stored key. */
export async function brandsWithBotKeys(organizationId: string, brandIds: string[]): Promise<Set<string>> {
  if (!brandIds.length) return new Set();
  const rows = await tenantDb(organizationId).roomsBotKey.findMany({ where: { brandId: { in: brandIds } }, select: { brandId: true } });
  return new Set(rows.map((r) => r.brandId));
}
