import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawPrisma, tenantDb } from "@pubcommand/db";
import { botKeyStatus, brandsWithBotKeys, loadBotKey, removeBotKey, saveBotKey } from "./bot-key";

/**
 * Live Rooms → Bots → "Use with AI agents" key storage against the local database: the key is stored
 * encrypted (never in the clear), shown only as a hint, replaced in place, scoped to its organization,
 * and removed with its bot. Creates its own organizations.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
process.env.AUTH_SECRET ??= "test-auth-secret-0123456789abcdef";

const suffix = randomBytes(4).toString("hex");
const ids = { plan: "", org: "", other: "", brand: "", otherBrand: "" };
const KEY = `wrb_${"A".repeat(20)}${suffix}9876`;

describe("room bot key storage", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `rbk-${suffix}`, name: "Room bot keys test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `RBK ${suffix}`, slug: `rbk-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const other = await db.organization.create({ data: { name: `RBK2 ${suffix}`, slug: `rbk2-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Keys Brand", slug: `rbk-${suffix}` } });
    const otherBrand = await db.brand.create({ data: { organizationId: other.id, name: "Other Brand", slug: `rbk2-${suffix}` } });
    Object.assign(ids, { plan: plan.id, org: org.id, other: other.id, brand: brand.id, otherBrand: otherBrand.id });
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: { in: [ids.org, ids.other] } } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
  });

  it("stores the key encrypted and shows only its hint", async () => {
    const { hint } = await saveBotKey({ organizationId: ids.org, brandId: ids.brand, botId: "bot_1", key: KEY, actorId: null });
    expect(hint).toBe("wrb_…9876");
    const row = await tenantDb(ids.org).roomsBotKey.findFirst({ where: { brandId: ids.brand } });
    expect(row?.keyEnc).toMatch(/^v1\./);
    expect(JSON.stringify(row)).not.toContain(KEY.slice(4, 24));
    expect(await botKeyStatus(ids.org, ids.brand)).toMatchObject({ botId: "bot_1", hint: "wrb_…9876" });
    expect(await loadBotKey(ids.org, ids.brand)).toEqual({ botId: "bot_1", key: KEY });
  });

  it("refuses anything that is not a bot key", async () => {
    await expect(saveBotKey({ organizationId: ids.org, brandId: ids.brand, botId: "bot_1", key: "psk_notabotkey000000000000", actorId: null })).rejects.toThrow(/bot key/);
  });

  it("replaces the brand's key in place (one per brand)", async () => {
    const next = `wrb_${"B".repeat(24)}1111`;
    await saveBotKey({ organizationId: ids.org, brandId: ids.brand, botId: "bot_2", key: next, actorId: null });
    expect(await tenantDb(ids.org).roomsBotKey.count({ where: { brandId: ids.brand } })).toBe(1);
    expect(await loadBotKey(ids.org, ids.brand)).toEqual({ botId: "bot_2", key: next });
  });

  it("keeps each organization's keys to itself", async () => {
    expect(await loadBotKey(ids.other, ids.brand)).toBeNull();
    expect(await brandsWithBotKeys(ids.other, [ids.brand, ids.otherBrand])).toEqual(new Set());
    expect(await brandsWithBotKeys(ids.org, [ids.brand])).toEqual(new Set([ids.brand]));
    expect(await removeBotKey(ids.other, ids.brand)).toBe(0);
  });

  it("removes the key only for its own bot when a bot is named", async () => {
    expect(await removeBotKey(ids.org, ids.brand, "bot_other")).toBe(0);
    expect(await removeBotKey(ids.org, ids.brand, "bot_2")).toBe(1);
    expect(await botKeyStatus(ids.org, ids.brand)).toBeNull();
  });
});
