import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

/**
 * The complete promo collection: the console sees every organization and brand (and the market library); an
 * organization's "Our promos" covers all its brands; "Shared by other organizations" follows each promo's visibility
 * (visibility.ts; the "sent" rule is gone) and the sharing rules (platform switch, owner opt-out, no external promos)
 * and never carries money; the read-only profile refuses what the list would not show. Creates its own organizations, brands, promos and pulls (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const { listDirectory, NO_FILTERS } = await import("./directory");
const { loadSharedPromo } = await import("./shared");
const { PROMO_SHARING_SETTING, readOrgSharing, setOrgSharing, setPlatformSharing } = await import("./sharing");
const { clearRegistryCache } = await import("./registry-links");

const suffix = randomBytes(4).toString("hex");
const tag = `Col${suffix}`;
const db = rawPrisma();
const ids = { plan: "", owner: "", ownerA: "", ownerB: "", viewer: "", viewerBrand: "", optOut: "", optOutBrand: "" };
const promo = { sentByPull: "", sentByMonth: "", unsent: "", external: "", optedOut: "", noCopy: "", viewerOwn: "" };
const code = `CQ${suffix.toUpperCase()}`;
const MONEY = /revenue|orders|price|sales|amount|money/i;
let platformBefore: unknown = null;
/** Extra promos under their own search tag (so the lists above stay exact). */
const tag2 = `Hid${suffix}`;
const extra = { hiddenPub: "", hiddenGuru: "", visible: "", drafty: "", testbedOnly: "" };
const reg = { hidden: "", visible: "", hiddenPub: "", visiblePub: "", hiddenGuru: "", draftVersion: "", liveVersion: "", draftPrediction: "" };
const code2 = `CT${suffix.toUpperCase()}`;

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

  // Registry: a publisher hidden from other organizations (with a publication and a guru only there) and a visible one.
  await platformTx(async (tx) => {
    const hidden = await tx.ispyPublisher.create({ data: { name: `Hidden ${suffix}`, type: "INTERNAL", linkedOrganizationId: owner.id, hideFromOtherOrgs: true } });
    const visible = await tx.ispyPublisher.create({ data: { name: `Visible ${suffix}`, type: "INTERNAL", linkedOrganizationId: owner.id } });
    const hiddenPub = await tx.ispyPublication.create({ data: { publisherId: hidden.id, name: `Hidden letter ${suffix}`, code: `HH${suffix.toUpperCase()}` } });
    const visiblePub = await tx.ispyPublication.create({ data: { publisherId: visible.id, name: `Visible letter ${suffix}`, code: `VV${suffix.toUpperCase()}` } });
    const hiddenGuru = await tx.ispyGuru.create({ data: { name: `Hidden guru ${suffix}`, publisherId: hidden.id } });
    Object.assign(reg, { hidden: hidden.id, visible: visible.id, hiddenPub: hiddenPub.id, visiblePub: visiblePub.id, hiddenGuru: hiddenGuru.id });
  });
  clearRegistryCache();
  const sent = { mailMonth: new Date("2025-01-01T00:00:00Z") };
  extra.hiddenPub = await make(owner.id, ownerA.id, { title: `${tag2} hidden publication`, publicationRefId: reg.hiddenPub, ...sent });
  extra.hiddenGuru = await make(owner.id, ownerA.id, { title: `${tag2} hidden guru`, publisherRefId: reg.visible, ...sent });
  await platformTx((tx) => tx.promoGuru.create({ data: { organizationId: owner.id, promoId: extra.hiddenGuru, guruId: reg.hiddenGuru } }));
  extra.visible = await make(owner.id, ownerA.id, { title: `${tag2} visible`, publisherRefId: reg.visible, publicationRefId: reg.visiblePub, ...sent });
  // A sent promo with a live version and a newer draft that was scored (its prediction is the current one).
  extra.drafty = await make(owner.id, ownerA.id, { title: `${tag2} with a draft`, ...sent });
  const odb = tenantDb(owner.id);
  const live = await odb.promoVersion.create({ data: { organizationId: owner.id, brandId: ownerA.id, promoId: extra.drafty, label: "Primary copy", status: "live", source: "pasted", text: "Live copy.", copyHash: `l-${suffix}`, isPrimary: true } });
  const draft = await odb.promoVersion.create({ data: { organizationId: owner.id, brandId: ownerA.id, promoId: extra.drafty, label: "Secret draft", status: "draft", source: "pasted", text: "Draft copy.", copyHash: `d-${suffix}` } });
  const prediction = await platformTx((tx) =>
    tx.promoPrediction.create({
      data: {
        orgId: owner.id, promoId: extra.drafty, versionId: draft.id, product: "CQ", bucket: "front_end", copyHash: `d-${suffix}`, modelVersion: "v1", rubricVersions: {}, readerModels: {},
        scoreFinal: 1, scoreCopy: 1, scoreProductAvg: 1, scoreH2h: 1, percentile: 0.9, band: "high", parts: {},
      },
    }),
  );
  await odb.promo.updateMany({ where: { id: extra.drafty }, data: { currentVersionId: live.id, currentPredictionId: prediction.id } });
  Object.assign(reg, { liveVersion: live.id, draftVersion: draft.id, draftPrediction: prediction.id });
  // Only a testbed pull and no mail month: not sent.
  extra.testbedOnly = await make(owner.id, ownerA.id, { title: `${tag2} testbed only` });
  await odb.promoCode.create({ data: { organizationId: owner.id, promoId: extra.testbedOnly, kind: "creative", code: `${code2}-1`, codeKey: `${code2}1` } });
  await platformTx((tx) =>
    tx.promoPull.create({
      data: { codeKey: `${code2}1`, creativeCode: `${code2}-1`, bucket: "front_end", pull: 0.5, pullRank: 0.5, lists: 2, firstSale: new Date("2024-05-05"), windowEnd: new Date("2024-06-05"), kind: "current", source: "testbed" },
    }),
  );
  // Promos with no creative code default to "Organization only": a platform admin shows these to all organizations.
  await platformTx((tx) =>
    tx.promo.updateMany({
      where: { id: { in: [promo.sentByMonth, promo.noCopy, promo.optedOut, extra.hiddenPub, extra.hiddenGuru, extra.visible, extra.drafty] } },
      data: { visibility: "all", visibilitySource: "staff" },
    }),
  );
});

afterAll(async () => {
  await platformTx(async (tx) => {
    await tx.promoPull.deleteMany({ where: { codeKey: { in: [`${code}1`, `${code2}1`] } } });
    await tx.promoPrediction.deleteMany({ where: { id: reg.draftPrediction } });
    await tx.ispyGuru.deleteMany({ where: { id: reg.hiddenGuru } });
    await tx.ispyPublisher.deleteMany({ where: { id: { in: [reg.hidden, reg.visible] } } });
  });
  clearRegistryCache();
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
    // The mail date comes from Reporting's sales rows only (none here), never from a pull's stored month.
    expect(a).toMatchObject({ organizationId: ids.owner, organizationName: `Owner ${suffix}`, brandName: "Alpha", tier: "top10", hasCopy: true, mailDate: null });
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

describe("one list: own promos and other organizations' shared promos", () => {
  it("mixes the organization's own promos with promos other organizations share, marked with the owner's name, without money", async () => {
    const result = await list(ids.viewer, "ours");
    expect(result.scope).toBe("ours");
    // Market promos (captured by staff, shared with all) are in the one list too, marked market.
    expect(idsOf(result.rows)).toEqual([promo.viewerOwn, promo.sentByPull, promo.sentByMonth, promo.noCopy, promo.external].sort());
    expect(result.rows.find((r) => r.id === promo.viewerOwn)!.scope).toBe("ours");
    expect(result.rows.find((r) => r.id === promo.external)!.scope).toBe("market");
    for (const row of result.rows.filter((r) => r.id !== promo.viewerOwn && r.id !== promo.external)) {
      expect(row.scope).toBe("shared");
      expect(row.organizationName).toBe(`Owner ${suffix}`);
      expect(row.brandName).toBeTruthy();
      expect(row.missingLinks).toBeUndefined();
      expect(Object.keys(row).filter((k) => MONEY.test(k))).toEqual([]);
      expect(JSON.stringify(row)).not.toMatch(/"49"|effectiveness/);
    }
    // The Organization filter: "Ours" first, then each other organization with shared promos.
    expect(result.options.organizations).toEqual([{ id: "ours", label: "Ours" }, { id: ids.owner, label: `Owner ${suffix}` }]);
    expect(idsOf((await list(ids.viewer, "ours", { filters: { org: "ours" } })).rows)).toEqual([promo.viewerOwn]);
    expect(idsOf((await list(ids.viewer, "ours", { filters: { org: "others" } })).rows)).toEqual([promo.sentByPull, promo.sentByMonth, promo.noCopy].sort());
    expect(idsOf((await list(ids.viewer, "ours", { filters: { org: ids.owner, brand: ids.ownerB } })).rows)).toEqual([promo.sentByMonth, promo.noCopy].sort());
    // The old ?scope=shared link lands on the same list ("others").
    expect(idsOf((await list(ids.viewer, "shared", { filters: { org: "others" } })).rows)).toEqual([promo.sentByPull, promo.sentByMonth, promo.noCopy].sort());
    // The owner sees its own promos once, as its own.
    const owner = await list(ids.owner, "ours");
    expect(owner.rows.filter((r) => r.id === promo.sentByPull).map((r) => r.scope)).toEqual(["ours"]);
  });

  it("an organization's opt-out hides its promos; turning it back on shows them", async () => {
    expect(idsOf((await list(ids.viewer, "ours")).rows)).not.toContain(promo.optedOut);
    await setOrgSharing(ids.optOut, { shareSentPromos: true, shareSentPromoCopy: true }, null);
    expect(idsOf((await list(ids.viewer, "ours")).rows)).toContain(promo.optedOut);
    await setOrgSharing(ids.optOut, { shareSentPromos: false, shareSentPromoCopy: true }, null);
    expect(await readOrgSharing(ids.optOut)).toEqual({ shareSentPromos: false, shareSentPromoCopy: true });
    const audits = await tenantDb(ids.optOut).auditLog.findMany({ where: { action: "org_settings.promo_sharing_set" } });
    expect(audits.length).toBe(2);
  });

  it("the platform switch off leaves only the organization's own promos and closes the profile", async () => {
    await setPlatformSharing(false, null);
    try {
      const result = await list(ids.viewer, "ours");
      expect(idsOf(result.rows)).toEqual([promo.viewerOwn]);
      expect(result.sharing).toBe(false);
      expect(await loadSharedPromo({ organizationId: ids.viewer, console: false }, promo.sentByPull)).toBeNull();
    } finally {
      await setPlatformSharing(true, null);
    }
  });
});

describe("the read-only profile", () => {
  it("opens a shared promo with its grades and copy, and refuses organization-only, opted-out, market and own promos", async () => {
    const viewer = { organizationId: ids.viewer, console: false };
    const sent = await loadSharedPromo(viewer, promo.sentByPull);
    // The owner organization's name is shown (Stephen: organizations see each other's promos openly).
    expect(sent).toMatchObject({ copyShared: true, owner: { organizationId: ids.owner, organizationName: `Owner ${suffix}`, organizationSlug: "" }, reporting: null, row: { id: promo.sentByPull, tier: "top10" } });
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

describe("what another organization never sees", () => {
  const viewer = () => ({ organizationId: ids.viewer, console: false });
  const shared2 = () => listDirectory({ organizationId: ids.viewer, scope: "shared", filters: { ...NO_FILTERS, q: tag2 }, sort: "title", page: 1 });

  it("leaves out promos naming a hidden publisher's publication or guru, in the list and the profile", async () => {
    const listed = idsOf((await shared2()).rows);
    expect(listed).toContain(extra.visible);
    expect(listed).not.toContain(extra.hiddenPub);
    expect(listed).not.toContain(extra.hiddenGuru);
    expect(await loadSharedPromo(viewer(), extra.hiddenPub)).toBeNull();
    expect(await loadSharedPromo(viewer(), extra.hiddenGuru)).toBeNull();
    // The console still sees them.
    expect(await loadSharedPromo({ organizationId: ids.viewer, console: true }, extra.hiddenPub)).not.toBeNull();
  });

  it("builds the profile's registry names from the viewer's view of the registry", async () => {
    const shown = await loadSharedPromo(viewer(), extra.visible);
    expect(shown!.view!.registry).toMatchObject({ publisher: { id: reg.visible }, publication: { id: reg.visiblePub } });
  });

  it("never shows draft versions, a draft's version id or a draft's prediction", async () => {
    const asked = await loadSharedPromo(viewer(), extra.drafty, reg.draftVersion);
    expect(asked!.view!.versions.map((v) => v.id)).toEqual([reg.liveVersion]);
    expect(asked!.view!.prediction).toBeNull();
    expect(asked!.row.prediction).toBeNull();
    const listed = (await shared2()).rows.find((r) => r.id === extra.drafty)!;
    expect(listed.prediction).toBeNull();
    // The owner and the console see the draft.
    const staffView = await loadSharedPromo({ organizationId: ids.viewer, console: true }, extra.drafty, reg.draftVersion);
    expect(staffView!.view!.versions.map((v) => v.id).sort()).toEqual([reg.liveVersion, reg.draftVersion].sort());
  });

  it("the old sent rule is gone: a creative code shares a promo that never mailed; no code and no staff choice keeps it", async () => {
    // A creative code (only a testbed pull, no mail month): shown to all organizations by default.
    expect(idsOf((await shared2()).rows)).toContain(extra.testbedOnly);
    expect(await loadSharedPromo(viewer(), extra.testbedOnly)).not.toBeNull();
    // No code, no links, a mail month in the future: the organization's own.
    expect(await loadSharedPromo(viewer(), promo.unsent)).toBeNull();
  });
});

describe("the collection's default visibility", () => {
  it("is the same as promo_default_visibility() for every rule", async () => {
    const { readCollection } = await import("./collection");
    const t = `Def${suffix}`;
    const made: string[] = [];
    const regIds: string[] = [];
    const cases = await platformTx(async (tx) => {
      const linked = await tx.ispyPublisher.create({ data: { name: `Def linked ${suffix}`, type: "INTERNAL", linkedOrganizationId: ids.owner } });
      const outside = await tx.ispyPublisher.create({ data: { name: `Def outside ${suffix}`, type: "EXTERNAL" } });
      const gone = await tx.ispyPublisher.create({ data: { name: `Def gone ${suffix}`, type: "EXTERNAL", deletedAt: new Date() } });
      regIds.push(linked.id, outside.id, gone.id);
      const linkedPub = await tx.ispyPublication.create({ data: { publisherId: linked.id, name: `Def linked letter ${suffix}`, code: `DL${suffix.toUpperCase()}` } });
      const outsidePub = await tx.ispyPublication.create({ data: { publisherId: outside.id, name: `Def outside letter ${suffix}`, code: `DO${suffix.toUpperCase()}` } });
      const goneParentPub = await tx.ispyPublication.create({ data: { publisherId: gone.id, name: `Def orphan letter ${suffix}`, code: `DG${suffix.toUpperCase()}` } });
      return [
        { ownership: "external" },
        { promoCode: "x" }, // gets a creative code below
        { publicationRefId: goneParentPub.id }, // its publisher is deleted: fail closed
        { publisherRefId: gone.id },
        { source: "intel-video:abc" },
        { source: "ispy-promo:abc", publicationRefId: linkedPub.id },
        {},
        { publicationRefId: linkedPub.id },
        { publisherRefId: linked.id },
        { publicationRefId: outsidePub.id },
        { publisherRefId: outside.id },
      ] as Record<string, unknown>[];
    });
    for (const [i, data] of cases.entries()) made.push(await make(ids.owner, ids.ownerA, { title: `${t} ${i}`, ...data }));
    await tenantDb(ids.owner).promoCode.create({ data: { organizationId: ids.owner, promoId: made[1]!, kind: "creative", code: `DEF${suffix}`, codeKey: `DEF${suffix.toUpperCase()}` } });
    try {
      const rows = (await readCollection({ organizationId: ids.owner })).filter((r) => made.includes(r.id));
      expect(rows).toHaveLength(made.length);
      const fromFunction = await platformTx((tx) =>
        tx.$queryRaw<{ id: string; d: string }[]>`SELECT id::text AS id, promo_default_visibility(id) AS d FROM promos WHERE id = ANY(${made}::uuid[])`,
      );
      const expected = new Map(fromFunction.map((r) => [r.id, r.d]));
      for (const r of rows) expect([made.indexOf(r.id), r.defaultVisibility]).toEqual([made.indexOf(r.id), expected.get(r.id)]);
      // Every rule's outcome is covered.
      expect(new Set(rows.map((r) => r.defaultVisibility))).toEqual(new Set(["all", "organization"]));
    } finally {
      await platformTx(async (tx) => {
        await tx.promo.deleteMany({ where: { id: { in: made } } });
        await tx.ispyPublication.deleteMany({ where: { publisherId: { in: regIds } } });
        await tx.ispyPublisher.deleteMany({ where: { id: { in: regIds } } });
      });
    }
  });
});

describe("promos of an organization's own publication kept elsewhere", () => {
  it("are listed for that organization (even organization-only), open read-only with their copy, and carry the publication's brand", async () => {
    const t = `Lnk${suffix}`;
    // A publisher linked to the viewer organization, with a brand and a publication of that brand.
    const reg = await platformTx(async (tx) => {
      const publisher = await tx.ispyPublisher.create({ data: { name: `Lnk publisher ${suffix}`, type: "INTERNAL", linkedOrganizationId: ids.viewer } });
      const brand = await tx.ispyBrand.create({ data: { publisherId: publisher.id, name: `Lnk brand ${suffix}` } });
      const publication = await tx.ispyPublication.create({ data: { publisherId: publisher.id, brandId: brand.id, name: `Lnk letter ${suffix}`, code: `LK${suffix.toUpperCase()}` } });
      return { publisher: publisher.id, brand: brand.id, publication: publication.id };
    });
    clearRegistryCache();
    // Captured by staff in another organization (ownership external, as a console capture is), set "Organization only".
    const kept = await make(ids.owner, ids.ownerA, { title: `${t} kept elsewhere`, publicationRefId: reg.publication, ownership: "external", visibility: "organization", visibilitySource: "staff" });
    const hidden = await make(ids.owner, ids.ownerA, { title: `${t} platform only`, publicationRefId: reg.publication, ownership: "external", visibility: "platform", visibilitySource: "staff" });
    // That organization's own organization-only promo linked to the viewer's publication: never shown to the viewer.
    const theirs = await make(ids.owner, ids.ownerA, { title: `${t} their own`, publicationRefId: reg.publication });
    try {
      const result = await list(ids.viewer, "ours", { filters: { q: t } });
      expect(idsOf(result.rows)).toEqual([kept]);
      const row = result.rows[0]!;
      expect(row.scope).toBe("shared");
      expect(row.brandName).toBe(`Lnk brand ${suffix}`);
      const opened = await loadSharedPromo({ organizationId: ids.viewer, console: false }, kept);
      expect(opened?.copyShared).toBe(true);
      expect(await loadSharedPromo({ organizationId: ids.viewer, console: false }, hidden)).toBeNull();
      expect(await loadSharedPromo({ organizationId: ids.viewer, console: false }, theirs)).toBeNull();
      // A third organization does not see it: it is not shared with everyone.
      expect(idsOf((await list(ids.optOut, "ours", { filters: { q: t } })).rows)).toEqual([]);
    } finally {
      await platformTx(async (tx) => {
        await tx.promo.deleteMany({ where: { id: { in: [kept, hidden, theirs] } } });
        await tx.ispyPublication.deleteMany({ where: { id: reg.publication } });
        await tx.ispyBrand.deleteMany({ where: { id: reg.brand } });
        await tx.ispyPublisher.deleteMany({ where: { id: reg.publisher } });
      });
      clearRegistryCache();
    }
  });
});
