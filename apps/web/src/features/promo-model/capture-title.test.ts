import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { capturePromoTitle, NAME_NEEDED, sameText, typedPromoName } from "./capture-title";

/**
 * A captured promo's name (VidRipper / Intel video, Intel email, iSpy): the creative code, else a name a person gave
 * it, never the headline; with neither, it is not sent. The promo-model.retitle-captures job renames promos still
 * titled by their headline to their creative code (dry run writes nothing; audited). The database part creates its
 * own organization, captures and promos (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const { platformTx, rawPrisma, tenantDb } = await import("@pubcommand/db");
const { retitleCaptures, retitleFor, titleIsHeadline } = await import("./retitle-captures");

describe("capturePromoTitle", () => {
  it("prefers the creative code, then a typed name, never the headline", () => {
    expect(capturePromoTitle({ creativeCode: "IMCBLACK26-1", promoName: "Black Friday", headline: "THE BLACKOUT" })).toBe("IMCBLACK26-1");
    expect(capturePromoTitle({ creativeCode: " ", promoName: "Black Friday", headline: "THE BLACKOUT" })).toBe("Black Friday");
    expect(capturePromoTitle({ promoName: "the  blackout ", headline: "THE BLACKOUT" })).toBeNull();
    expect(capturePromoTitle({ promoName: "Page title", headline: null, notNames: ["page TITLE"] })).toBeNull();
    expect(capturePromoTitle({ headline: "THE BLACKOUT" })).toBeNull();
    expect(capturePromoTitle({ promoName: "x".repeat(300) })).toHaveLength(200);
    expect(NAME_NEEDED).toMatch(/^Name this promo \(or add its creative code\)/);
  });

  it("typedPromoName and sameText ignore case and spacing", () => {
    expect(sameText(" A  b ", "a B")).toBe(true);
    expect(sameText("", "")).toBe(false);
    expect(typedPromoName("  ")).toBeNull();
    expect(typedPromoName(" My   promo ")).toBe("My promo");
    expect(typedPromoName("HEADLINE", ["headline"])).toBeNull();
  });
});

describe("retitleFor", () => {
  it("renames a headline title to the first creative code; leaves named promos and promos with no code", () => {
    expect(retitleFor({ title: "THE AI GAMBOTS", headlines: ["The AI Gambots"], codes: [null, "GAMBOTS26-1"] })).toEqual({ title: "GAMBOTS26-1" });
    expect(retitleFor({ title: "Banyan Hill: The stock", headlines: ["THE STOCK"], codes: ["C1"] })).toEqual({ title: "C1" });
    expect(retitleFor({ title: "Our name", headlines: ["THE STOCK"], codes: ["C1"] })).toEqual({ skip: "not_headline" });
    expect(retitleFor({ title: "THE STOCK", headlines: ["THE STOCK"], codes: [null, " "] })).toEqual({ skip: "no_code" });
    expect(titleIsHeadline("x", [null, undefined, ""])).toBe(false);
  });
});

describe("the promo-model.retitle-captures job", () => {
  const sfx = randomBytes(4).toString("hex");
  const db = rawPrisma();
  const ids = { plan: "", org: "", p1: "", p2: "", p3: "", p4: "", p5: "" };
  const t = () => tenantDb(ids.org);

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const plan = await db.plan.create({ data: { key: `rt-${sfx}`, name: "Retitle test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `RT ${sfx}`, slug: `rt-${sfx}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "RT Brand", slug: `rt-${sfx}`, niche: "finance" } });
    Object.assign(ids, { plan: plan.id, org: org.id });
    const video = (data: { headline: string; promoName?: string; creativeCode?: string }) =>
      t().intelVideo.create({ data: { organizationId: org.id, brandId: brand.id, url: `https://example.com/${randomBytes(3).toString("hex")}`, ...data } });
    const promo = async (title: string, source: string, promoCode: string | null = null) =>
      (await t().promo.create({ data: { organizationId: org.id, brandId: brand.id, title, source, promoCode, sourceText: "Dear Reader." } })).id;
    const coded = await video({ headline: "The AI Gambots", promoName: "The AI Gambots", creativeCode: "GAMBOTS26-1" });
    const uncoded = await video({ headline: "The Blackout" });
    const named = await video({ headline: "The Retirement Shock", creativeCode: "RS-1" });
    const email = await t().intelEmail.create({
      data: { organizationId: org.id, brandId: brand.id, source: "paste", dedupeKey: `rt-${sfx}`, subject: "Stock alert", fromAddress: "a@b.example", receivedAt: new Date(), textBody: "Body" },
    });
    ids.p1 = await promo("THE AI GAMBOTS", `intel-video:${coded.id}`);
    ids.p2 = await promo("THE BLACKOUT", `intel-video:${uncoded.id}`);
    ids.p3 = await promo("Retirement promo", `intel-video:${named.id}`);
    ids.p4 = await promo("House: Stock alert", `intel-email:${email.id}`, "EM-7");
    ids.p5 = await promo("THE AI GAMBOTS", "upload", "UP-1");
  });

  afterAll(async () => {
    await db.organization.deleteMany({ where: { id: ids.org } });
    await db.plan.deleteMany({ where: { id: ids.plan } });
  });

  const titles = async () =>
    Object.fromEntries((await t().promo.findMany({ where: { id: { in: [ids.p1, ids.p2, ids.p3, ids.p4, ids.p5] } }, select: { id: true, title: true } })).map((p) => [p.id, p.title]));

  it("a dry run counts and writes nothing", async () => {
    const r = await retitleCaptures({ dryRun: true, organizationId: ids.org });
    expect(r).toMatchObject({ checked: 4, renamed: 2, noCode: 1, notHeadline: 1, dryRun: true });
    expect((await titles())[ids.p1]).toBe("THE AI GAMBOTS");
  });

  it("renames headline titles to the creative code, leaves the rest, and audits each rename", async () => {
    const r = await retitleCaptures({ organizationId: ids.org });
    expect(r).toMatchObject({ renamed: 2, dryRun: false });
    expect(await titles()).toEqual({ [ids.p1]: "GAMBOTS26-1", [ids.p2]: "THE BLACKOUT", [ids.p3]: "Retirement promo", [ids.p4]: "EM-7", [ids.p5]: "THE AI GAMBOTS" });
    const audits = await platformTx((tx) => tx.auditLog.findMany({ where: { organizationId: ids.org, action: "promo.updated" }, select: { targetType: true, targetId: true } }));
    expect(audits.map((a) => a.targetId).sort()).toEqual([ids.p1, ids.p4].sort());
    expect(audits.every((a) => a.targetType === "promo")).toBe(true);
    // Idempotent.
    expect((await retitleCaptures({ organizationId: ids.org })).renamed).toBe(0);
  });
});
