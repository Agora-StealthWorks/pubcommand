import { randomBytes } from "node:crypto";
import { execSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma } from "@pubcommand/db";

/**
 * Placeholders made from Reporting (source results_records, no copy) fold into the real promo with the same creative
 * code: console or same-organization placeholders fold, another organization's pair is flagged, a placeholder with copy
 * or a code on two promos is left alone, and saving a promo's codes folds at once. Creates its own organizations.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const { foldCodePlaceholders } = await import("./code-placeholders");
const { setCreativeCode, syncCodesFromPromoCode } = await import("./codes");

const sfx = randomBytes(3).toString("hex").toUpperCase();
const db = rawPrisma();
const ids = { plan: "", a: "", b: "", console: "", brandA: "", brandB: "", brandConsole: "" };
const key = { console: `PH${sfx}A1`, other: `PH${sfx}B2`, copy: `PH${sfx}C3`, two: `PH${sfx}D4`, sync: `PH${sfx}E5`, set: `PH${sfx}F6`, mismatch: `PH${sfx}G7` };
const pubs = { one: "", two: "", publisher: "" };
const p: Record<string, string> = {};

async function promo(orgId: string, brandId: string, title: string, codeKey: string | null, extra: Record<string, unknown> = {}): Promise<string> {
  return platformTx(async (tx) => {
    const row = await tx.promo.create({ data: { organizationId: orgId, brandId, title, inputType: "text", sourceText: "Real copy.", ...extra }, select: { id: true } });
    if (codeKey) await tx.promoCode.create({ data: { organizationId: orgId, promoId: row.id, kind: "creative", code: title, codeKey } });
    return row.id;
  });
}
const placeholder = (orgId: string, brandId: string, codeKey: string, extra: Record<string, unknown> = {}) =>
  promo(orgId, brandId, codeKey, codeKey, { sourceText: "", source: "results_records", promoCode: codeKey, ...extra });

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `ph-${sfx}`, name: "Placeholder test", seatLimit: 5, monthlyPriceCents: 0 } });
  const org = (name: string) => db.organization.create({ data: { name: `${name} ${sfx}`, slug: `ph-${name.toLowerCase()}-${sfx.toLowerCase()}`, planId: plan.id, seatLimit: 5 } });
  const [a, b, c] = [await org("A"), await org("B"), await org("Console")];
  const brand = (organizationId: string, name: string) => db.brand.create({ data: { organizationId, name, slug: `ph-${name.toLowerCase()}-${sfx.toLowerCase()}`, niche: "finance" } });
  Object.assign(ids, { plan: plan.id, a: a.id, b: b.id, console: c.id, brandA: (await brand(a.id, "BA")).id, brandB: (await brand(b.id, "BB")).id, brandConsole: (await brand(c.id, "BC")).id });

  p.consolePh = await placeholder(ids.console, ids.brandConsole, key.console);
  p.consoleReal = await promo(ids.a, ids.brandA, `PH${sfx}A-1`, key.console, { source: "intel-video:x" });
  p.otherPh = await placeholder(ids.b, ids.brandB, key.other);
  p.otherReal = await promo(ids.a, ids.brandA, `PH ${sfx} B 2`, key.other);
  p.copyPh = await placeholder(ids.a, ids.brandA, key.copy, { sourceText: "Someone pasted copy." });
  p.copyReal = await promo(ids.a, ids.brandA, `copy real ${sfx}`, key.copy);
  p.twoPh = await placeholder(ids.a, ids.brandA, key.two);
  p.twoReal1 = await promo(ids.a, ids.brandA, `two one ${sfx}`, key.two);
  p.twoReal2 = await promo(ids.a, ids.brandA, `two two ${sfx}`, key.two);
  p.syncPh = await placeholder(ids.a, ids.brandA, key.sync);
  p.setPh = await placeholder(ids.a, ids.brandA, key.set);
  await platformTx(async (tx) => {
    const publisher = await tx.ispyPublisher.create({ data: { name: `PH pub ${sfx}`, type: "COMPETITOR" } });
    pubs.publisher = publisher.id;
    pubs.one = (await tx.ispyPublication.create({ data: { publisherId: publisher.id, name: `PH one ${sfx}`, code: `P1${sfx}` } })).id;
    pubs.two = (await tx.ispyPublication.create({ data: { publisherId: publisher.id, name: `PH two ${sfx}`, code: `P2${sfx}` } })).id;
  });
  p.mismatchPh = await placeholder(ids.console, ids.brandConsole, key.mismatch, { publicationRefId: pubs.one });
  p.mismatchReal = await promo(ids.a, ids.brandA, `mismatch real ${sfx}`, key.mismatch, { publicationRefId: pubs.two });
});

afterAll(async () => {
  await db.promo.updateMany({ where: { organizationId: { in: [ids.a, ids.b, ids.console] } }, data: { mergedIntoId: null } });
  await db.organization.deleteMany({ where: { id: { in: [ids.a, ids.b, ids.console] } } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
  await platformTx((tx) => tx.ispyPublisher.deleteMany({ where: { id: pubs.publisher } }));
});

const state = (id: string) => platformTx((tx) => tx.promo.findUnique({ where: { id }, select: { mergedIntoId: true, deletedAt: true } }));

describe("foldCodePlaceholders", () => {
  it("folds a console placeholder into the real promo, flags another organization's, leaves copy and ambiguous codes", async () => {
    const r = await foldCodePlaceholders({ codeKeys: Object.values(key), consoleOrganizationId: ids.console });
    expect(r.errors).toEqual([]);
    expect((await state(p.consolePh!))?.mergedIntoId).toBe(p.consoleReal);
    expect((await state(p.consolePh!))?.deletedAt).not.toBeNull();
    expect(await state(p.consoleReal!)).toEqual({ mergedIntoId: null, deletedAt: null });

    expect((await state(p.otherPh!))?.mergedIntoId).toBeNull();
    const flags = await platformTx((tx) => tx.promoDuplicateFlag.findMany({ where: { OR: [{ leftPromoId: p.otherPh }, { rightPromoId: p.otherPh }] }, select: { rule: true } }));
    expect(flags).toEqual([{ rule: "same_code_placeholder" }]);

    expect((await state(p.copyPh!))?.mergedIntoId).toBeNull();
    expect((await state(p.twoPh!))?.mergedIntoId).toBeNull();
    expect(r.ambiguous).toBe(1);
    expect(r.folded).toBe(1);

    // A console placeholder of another publication is flagged, not moved into the organization.
    expect((await state(p.mismatchPh!))?.mergedIntoId).toBeNull();
    expect(r.flagged).toBe(2);
    const orgAudit = await db.auditLog.findFirst({ where: { organizationId: ids.a, action: "promo.placeholder_folded", targetId: p.consoleReal }, select: { id: true } });
    expect(orgAudit).not.toBeNull();

    const audit = await platformTx((tx) => tx.platformAuditLog.findFirst({ where: { action: "promo.placeholder_folded", targetId: p.consolePh }, select: { targetType: true } }));
    expect(audit?.targetType).toBe("promo");

    const again = await foldCodePlaceholders({ codeKeys: Object.values(key), consoleOrganizationId: ids.console });
    expect(again.folded).toBe(0);
    expect(again.flagged).toBe(0);
  });

  it("folds at once when a promo's codes are saved", async () => {
    const real = await promo(ids.a, ids.brandA, `sync real ${sfx}`, null, { promoCode: `PH-${sfx}-E5` });
    await syncCodesFromPromoCode(ids.a, real, `PH-${sfx}-E5`);
    expect((await state(p.syncPh!))?.mergedIntoId).toBe(real);
  });

  it("folds when a creative code is set by hand, but not while the placeholder itself is saved", async () => {
    await setCreativeCode(ids.a, p.setPh!, key.set);
    expect((await state(p.setPh!))?.mergedIntoId).toBeNull();
    const real = await promo(ids.a, ids.brandA, `set real ${sfx}`, null);
    await setCreativeCode(ids.a, real, `PH ${sfx} F6`);
    expect((await state(p.setPh!))?.mergedIntoId).toBe(real);
  });
});
