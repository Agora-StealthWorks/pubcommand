import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

/**
 * The complete promo collection: the console sees every organization and brand (and the market library); an
 * organization's "Our promos" covers all its brands; "Sent by other organizations" follows the sharing rules (platform
 * switch, owner opt-out, sent rule, no external or console promos) and never carries money; the read-only profile
 * refuses what the list would not show. Creates its own organizations, brands, promos and pulls (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const { listDirectory, NO_FILTERS } = await import("./directory");
const { loadSharedPromo } = await import("./shared");
const { PROMO_SHARING_SETTING, readOrgSharing, setOrgSharing, setPlatformSharing } = await import("./sharing");

const suffix = randomBytes(4).toString("hex");
const tag = `Col${suffix}`;
const db = rawPrisma();
const ids = { plan: "", owner: "", ownerA: "", ownerB: "", viewer: "", viewerBrand: "", optOut: "", optOutBrand: "" };
const promo = { sentByPull: "", sentByMonth: "", unsent: "", external: "", optedOut: "", noCopy: "", viewerOwn: "" };
const code = `CQ${suffix.toUpperCase()}`;
const MONEY = /revenue|orders|price|sales|amount|money/i;
let platformBefore: unknown = null;

async function make(org: string, brand: string, data: Record<string, unknown>) {
  return (await tenantDb(org).promo.create({ data: { organizationId: org, brandId: brand, title: `${tag} promo`, sourceText: "Dear Reader, the copy.", ...data } })).id;
}

const list = (
  organizationId: string,
  scope: "ours" | "shared" | "market" | "all",
  { filters, ...extra }: { filters?: Partial<typeof NO_FILTERS>; console?: boolean; brandId?: string; brandIds?: string[] } = {},
) => listDirectory({ organizationId, scope, filters: { ...NO_FILTERS, q: tag, ...filters }, sort: "title", page: 1, ...extra });

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  platformBefore = (await db.platformSetting.findUnique({ where: { key: PROMO_SHARING_SETTING } }))?.value ?? null;
  const plan = await db.plan.create({ data: { key: `col-${suffix}`, name: "Collection test", seatLimit: 5, monthlyPriceCents: 0 } });
  const org = (name: string) => db.organization.create({ data: { name: `${name} ${suffix}`, slug: `col-${name.toLowerCase()}-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const owner = await org("Owner");
  const viewer = await org("Viewer");
  const optOut = await org("OptOut");
  const brand = (organizationId: string, name: string) => db.brand.create({ data: { organizationId, name, slug: `col-${name.toLowerCase()}-${suffix}`, niche: "finance" } });
  const ownerA = await brand(owner.id, "Alpha");
  const ownerB = await brand(owner.id, "Beta");
  const viewerBrand = await brand(viewer.id, "View");
  const optOutBrand = await brand(optOut.id, "Out");
  Object.assign(ids, { plan: plan.id, owner: owner.id, ownerA: ownerA.id, ownerB: ownerB.id, viewer: viewer.id, viewerBrand: viewerBrand.id, optOut: optOut.id, optOutBrand: optOutBrand.id });
  await db.orgSettings.create({ data: { organizationId: optOut.id, displayName: "Opt out", shareSentPromos: false } });

  promo.sentByPull = await make(owner.id, ownerA.id, { title: `${tag} A sent by pull`, promoCode: `${code}-1`, pricePoint: 49, effectivenessScore: 8 });
  await tenantDb(owner.id).promoCode.create({ data: { organizationId: owner.id, promoId: promo.sentByPull, kind: "creative", code: `${code}-1`, codeKey: `${code}1` } });
  promo.sentByMonth = await make(owner.id, ownerB.id, { title: `${tag} B sent by month`, mailMonth: new Date("2025-01-01T00:00:00Z") });
  promo.unsent = await make(owner.id, ownerA.id, { title: `${tag} C not sent`, mailMonth: new Date("2099-01-01T00:00:00Z") });
  promo.noCopy = await make(owner.id, ownerB.id, { title: `${tag} D no copy`, sourceText: "", mailMonth: new Date("2025-02-01T00:00:00Z") });
  promo.external = await make(owner.id, ownerA.id, { title: `${tag} E market`, ownership: "external", mailMonth: new Date("2025-03-01T00:00:00Z") });
  promo.optedOut = await make(optOut.id, optOutBrand.id, { title: `${tag} F opted out`, mailMonth: new Date("2025-01-01T00:00:00Z") });
  promo.viewerOwn = await make(viewer.id, viewerBrand.id, { title: `${tag} G viewer own`, mailMonth: new Date("2025-01-01T00:00:00Z") });
  await platformTx((tx) =>
    tx.promoPull.create({
      data: { codeKey: `${code}1`, creativeCode: `${code}-1`, bucket: "front_end", pull: 0.5, pullRank: 0.95, lists: 4, firstSale: new Date("2025-05-05"), mailMonth: new Date("2025-05-01"), windowEnd: new Date("2025-06-05"), kind: "current" },
    }),
  );
  await setPlatformSharing(true, null);
});

afterAll(async () => {
  await platformTx((tx) => tx.promoPull.deleteMany({ where: { codeKey: `${code}1` } }));
  if (platformBefore === null) await db.platformSetting.deleteMany({ where: { key: PROMO_SHARING_SETTING } });
  else await db.platformSetting.update({ where: { key: PROMO_SHARING_SETTING }, data: { value: platformBefore as object } });
  await db.organization.deleteMany({ where: { id: { in: [ids.owner, ids.viewer, ids.optOut] } } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

const idsOf = (rows: { id: string }[]) => rows.map((r) => r.id).sort();

describe("the console's complete collection", () => {
  it("lists every live promo of every organization and brand, with the owner on each row", async () => {
    const result = await list(ids.viewer, "ours", { console: true });
    expect(result.scope).toBe("all");
    expect(idsOf(result.rows)).toEqual(idsOf(Object.values(promo).map((id) => ({ id }))));
    const a = result.rows.find((r) => r.id === promo.sentByPull)!;
    expect(a).toMatchObject({ organizationId: ids.owner, organizationName: `Owner ${suffix}`, brandName: "Alpha", tier: "top10", hasCopy: true, mailDate: { value: "2025-05" } });
    expect(result.options.organizations!.map((o) => o.id)).toEqual(expect.arrayContaining([ids.owner, ids.viewer, ids.optOut]));
  });

  it("filters by organization, brand and copy", async () => {
    expect(idsOf((await list(ids.viewer, "all", { console: true, filters: { org: ids.owner, brand: ids.ownerB } })).rows)).toEqual([promo.sentByMonth, promo.noCopy].sort());
    expect(idsOf((await list(ids.viewer, "all", { console: true, filters: { copy: "missing" } })).rows)).toEqual([promo.noCopy]);
    const has = await list(ids.viewer, "all", { console: true, filters: { copy: "has", org: ids.owner } });
    expect(has.rows.every((r) => r.hasCopy)).toBe(true);
    expect(has.total).toBe(4);
  });
});

describe("an organization's own promos", () => {
  it("Our promos covers every brand of the organization, with a Brand filter", async () => {
    const result = await list(ids.owner, "ours", { brandId: ids.ownerA });
    expect(idsOf(result.rows)).toEqual([promo.sentByPull, promo.sentByMonth, promo.unsent, promo.noCopy, promo.external].sort());
    expect(result.options.brands!.map((b) => b.label).sort()).toEqual(["Alpha", "Beta"]);
    expect(idsOf((await list(ids.owner, "ours", { filters: { brand: ids.ownerB } })).rows)).toEqual([promo.sentByMonth, promo.noCopy].sort());
  });

  it("a member limited to one brand sees only that brand", async () => {
    expect(idsOf((await list(ids.owner, "ours", { brandIds: [ids.ownerB] })).rows)).toEqual([promo.sentByMonth, promo.noCopy].sort());
  });
});

describe("Sent by other organizations", () => {
  it("shows only other organizations' sent, shared, non-market promos, without money or the owner", async () => {
    const result = await list(ids.viewer, "shared");
    expect(idsOf(result.rows)).toEqual([promo.sentByPull, promo.sentByMonth, promo.noCopy].sort());
    for (const row of result.rows) {
      expect(row.scope).toBe("shared");
      expect(row.organizationName ?? null).toBeNull();
      expect(row.brandName ?? null).toBeNull();
      expect(Object.keys(row).filter((k) => MONEY.test(k))).toEqual([]);
      expect(JSON.stringify(row)).not.toMatch(/"49"|effectiveness/);
    }
    // The owner organization never sees its own promos here.
    expect(idsOf((await list(ids.owner, "shared")).rows)).not.toContain(promo.sentByPull);
  });

  it("an organization's opt-out hides its promos; turning it back on shows them", async () => {
    expect(idsOf((await list(ids.viewer, "shared")).rows)).not.toContain(promo.optedOut);
    await setOrgSharing(ids.optOut, { shareSentPromos: true, shareSentPromoCopy: true }, null);
    expect(idsOf((await list(ids.viewer, "shared")).rows)).toContain(promo.optedOut);
    await setOrgSharing(ids.optOut, { shareSentPromos: false, shareSentPromoCopy: true }, null);
    expect(await readOrgSharing(ids.optOut)).toEqual({ shareSentPromos: false, shareSentPromoCopy: true });
    const audits = await tenantDb(ids.optOut).auditLog.findMany({ where: { action: "org_settings.promo_sharing_set" } });
    expect(audits.length).toBe(2);
  });

  it("the platform switch off empties the scope and the profile", async () => {
    await setPlatformSharing(false, null);
    try {
      const result = await list(ids.viewer, "shared");
      expect(result.rows).toEqual([]);
      expect(result.sharing).toBe(false);
      expect(await loadSharedPromo({ organizationId: ids.viewer, console: false }, promo.sentByPull)).toBeNull();
    } finally {
      await setPlatformSharing(true, null);
    }
  });
});

describe("the read-only profile", () => {
  it("opens a sent, shared promo with its grades and copy, and refuses unsent, opted-out, market and own promos", async () => {
    const viewer = { organizationId: ids.viewer, console: false };
    const sent = await loadSharedPromo(viewer, promo.sentByPull);
    expect(sent).toMatchObject({ copyShared: true, owner: null, row: { id: promo.sentByPull, tier: "top10" } });
    expect(sent!.view).toMatchObject({ promoId: promo.sentByPull, canScore: false });
    for (const id of [promo.unsent, promo.optedOut, promo.external, promo.viewerOwn, "not-a-uuid"]) expect(await loadSharedPromo(viewer, id)).toBeNull();
  });

  it("leaves the copy out when the owner does not share it", async () => {
    await setOrgSharing(ids.owner, { shareSentPromos: true, shareSentPromoCopy: false }, null);
    try {
      const sent = await loadSharedPromo({ organizationId: ids.viewer, console: false }, promo.sentByPull);
      expect(sent).toMatchObject({ copyShared: false, view: null });
    } finally {
      await setOrgSharing(ids.owner, { shareSentPromos: true, shareSentPromoCopy: true }, null);
    }
  });

  it("the console opens any promo, with its owner", async () => {
    const any = await loadSharedPromo({ organizationId: ids.viewer, console: true }, promo.unsent);
    expect(any).toMatchObject({ copyShared: true, owner: { organizationId: ids.owner, brandName: "Alpha" } });
  });
});
