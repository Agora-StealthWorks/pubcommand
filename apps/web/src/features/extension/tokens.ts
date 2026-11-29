import { createHash, randomBytes } from "node:crypto";
import { appendPlatformAudit, rawPrisma, type Prisma } from "@pubcommand/db";

/**
 * Keys of the PubCommand browser extension. A person signs the extension in
 * on PubCommand's own page (app.<root>/extension/connect); the extension then
 * holds a `pcx_…` key for that person. Only its SHA-256 is stored. A key is not
 * tied to an organization: every call names the organization and brand, and
 * access is checked there and then (see workspaces.ts).
 */

export const EXTENSION_TOKEN_PREFIX = "pcx_";

export function hashExtensionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function bypass<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return rawPrisma().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
    return fn(tx);
  });
}

export async function createExtensionToken(userId: string): Promise<string> {
  const token = `${EXTENSION_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  const row = await bypass((tx) => tx.extensionToken.create({ data: { userId, prefix: token.slice(0, 12), tokenHash: hashExtensionToken(token) }, select: { id: true } }));
  await appendPlatformAudit({ actorId: userId, action: "extension.signed_in", targetType: "extension_token", targetId: row.id });
  return token;
}

/** The person behind a key: null when it is unknown, revoked, or the person can no longer sign in. */
export async function identifyExtensionToken(header: string | null): Promise<{ userId: string; tokenId: string; email: string; name: string | null } | null> {
  const token = header?.replace(/^Bearer\s+/i, "").trim() ?? "";
  if (!token.startsWith(EXTENSION_TOKEN_PREFIX) || token.length > 200) return null;
  const row = await bypass((tx) => tx.extensionToken.findUnique({ where: { tokenHash: hashExtensionToken(token) }, select: { id: true, userId: true, revokedAt: true } }));
  if (!row || row.revokedAt) return null;
  const user = await rawPrisma().user.findUnique({ where: { id: row.userId }, select: { id: true, email: true, name: true, disabledAt: true, deletedAt: true } });
  if (!user || user.disabledAt || user.deletedAt) return null;
  await bypass((tx) => tx.extensionToken.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } })).catch(() => undefined);
  return { userId: user.id, tokenId: row.id, email: user.email, name: user.name };
}

export async function revokeExtensionToken(tokenId: string, userId: string): Promise<void> {
  await bypass((tx) => tx.extensionToken.updateMany({ where: { id: tokenId, userId, revokedAt: null }, data: { revokedAt: new Date() } }));
  await appendPlatformAudit({ actorId: userId, action: "extension.signed_out", targetType: "extension_token", targetId: tokenId });
}

/** Sign the extension out everywhere for this person (every browser it is signed in on). */
export async function revokeAllExtensionTokens(userId: string): Promise<number> {
  const result = await bypass((tx) => tx.extensionToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }));
  await appendPlatformAudit({ actorId: userId, action: "extension.signed_out_everywhere", targetType: "extension_token", targetId: String(result.count) });
  return result.count;
}

export async function activeExtensionSignIns(userId: string): Promise<{ count: number; lastUsedAt: Date | null }> {
  const rows = await bypass((tx) => tx.extensionToken.findMany({ where: { userId, revokedAt: null }, orderBy: { lastUsedAt: "desc" }, select: { lastUsedAt: true } }));
  return { count: rows.length, lastUsedAt: rows[0]?.lastUsedAt ?? null };
}
