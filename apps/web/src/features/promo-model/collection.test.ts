import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

/**
 * The complete promo collection: the console sees every organization and brand (and the market library); an
 * organization's "Our promos" covers all its brands and every launched promo of every other organization (Stephen,
 * 2026-12-10: only drafts are hidden; old staff visibility choices, opt-outs and hidden registry publishers no longer
 * hide a promo) and never carries money to another organization. Creates its own organizations, brands, promos and pulls (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const { listDirectory, NO_FILTERS } = await import("./directory");
const { loadSharedPromo } = await import("./shared");
const { clearRegistryCache } = await import("./registry-links");

const suffix = randomBytes(4).toString("hex");
const tag = `Col${suffix}`;
const db = rawPrisma();
const ids = { plan: "", owner: "", ownerA: "", ownerB: "", viewer: "", viewerBrand: "", optOut: "", optOutBrand: "" };
const promo = { sentByPull: "", sentByMonth: "", unsent: "", external: "", optedOut: "", noCopy: "", viewerOwn: "" };
const code = `CQ${suffix.toUpperCase()}`;
const MONEY = /revenue|orders|price|sales|amount|money/i;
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
  // Old staff choices: "All organizations" on these, "Platform admins only" on the unsent one. Neither changes anything now.
  await platformTx((tx) =>
    tx.promo.updateMany({
      where: { id: { in: [promo.sentByMonth, promo.noCopy, promo.optedOut, extra.hiddenPub, extra.hiddenGuru, extra.visible, extra.drafty] } },
      data: { visibility: "all", visibilitySource: "staff" },
    }),
  );
  await platformTx((tx) => tx.promo.updateMany({ where: { id: promo.unsent }, data: { visibility: "platform", visibilitySource: "staff" } }));
});

afterAll(async () => {
  await platformTx(async (tx) => {
    await tx.promoPull.deleteMany({ where: { codeKey: { in: [`${code}1`, `${code2}1`] } } });
    await tx.promoPrediction.deleteMany({ where: { id: reg.draftPrediction } });
    await tx.ispyGuru.deleteMany({ where: { id: reg.hiddenGuru } });
    await tx.ispyPublisher.deleteMany({ where: { id: { in: [reg.hidden, reg.visible] } } });
  });
  clearRegistryCache();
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
    // Every launched promo of other organizations is in the list too (Stephen, 2026-12-10).
    expect(idsOf(result.rows)).toEqual([promo.sentByPull, promo.sentByMonth, promo.unsent, promo.noCopy, promo.external, promo.optedOut, promo.viewerOwn].sort());
    expect(idsOf((await list(ids.owner, "ours", { filters: { org: "ours" } })).rows)).toEqual([promo.sentByPull, promo.sentByMonth, promo.unsent, promo.noCopy, promo.external].sort());
    // With other organizations in the list, each brand carries its organization's name.
    expect(result.options.brands!.map((b) => b.label).sort()).toEqual([`Alpha · Owner ${suffix}`, `Beta · Owner ${suffix}`, `Out · OptOut ${suffix}`, `View · Viewer ${suffix}`]);
    expect((await list(ids.owner, "ours", { filters: { org: "ours" } })).options.brands!.map((b) => b.label).sort()).toEqual(["Alpha", "Beta"]);
    expect(idsOf((await list(ids.owner, "ours", { filters: { brand: ids.ownerB } })).rows)).toEqual([promo.sentByMonth, promo.noCopy].sort());
  });

  it("a member limited to one brand sees only that brand", async () => {
    expect(idsOf((await list(ids.owner, "ours", { brandIds: [ids.ownerB], filters: { org: "ours" } })).rows)).toEqual([promo.sentByMonth, promo.noCopy].sort());
  });
});

describe("one list: own promos and every launched promo of other organizations", () => {
  const others = () => [promo.sentByPull, promo.sentByMonth, promo.unsent, promo.noCopy, promo.optedOut];

  it("mixes the organization's own promos with every other organization's, marked with the owner's name, without money", async () => {
    const result = await list(ids.viewer, "ours");
    expect(result.scope).toBe("ours");
    // Market promos (captured by staff) are in the one list too, marked market. An old opt-out, an old "Platform
    // admins only" choice and a promo with no creative code no longer hide anything.
    expect(idsOf(result.rows)).toEqual([promo.viewerOwn, promo.external, ...others()].sort());
    expect(result.rows.find((r) => r.id === promo.viewerOwn)!.scope).toBe("ours");
    expect(result.rows.find((r) => r.id === promo.external)!.scope).toBe("market");
    for (const row of result.rows.filter((r) => r.id !== promo.viewerOwn && r.id !== promo.external)) {
      expect(row.scope).toBe("shared");
      expect(row.organizationName).toMatch(new RegExp(`(Owner|OptOut) ${suffix}`));
      expect(row.brandName).toBeTruthy();
      expect(row.missingLinks).toBeUndefined();
      expect(Object.keys(row).filter((k) => MONEY.test(k))).toEqual([]);
      expect(JSON.stringify(row)).not.toMatch(/"49"|effectiveness/);
    }
    // The Organization filter: "Ours" first, then each other organization.
    expect(result.options.organizations![0]).toEqual({ id: "ours", label: "Ours" });
    expect(result.options.organizations!.slice(1).map((o) => o.id).sort()).toEqual([ids.owner, ids.optOut].sort());
    expect(idsOf((await list(ids.viewer, "ours", { filters: { org: "ours" } })).rows)).toEqual([promo.viewerOwn]);
    expect(idsOf((await list(ids.viewer, "ours", { filters: { org: "others" } })).rows)).toEqual(others().sort());
    expect(idsOf((await list(ids.viewer, "ours", { filters: { org: ids.owner, brand: ids.ownerB } })).rows)).toEqual([promo.sentByMonth, promo.noCopy].sort());
    // The old ?scope=shared link lands on the same list ("others").
    expect(idsOf((await list(ids.viewer, "shared", { filters: { org: "others" } })).rows)).toEqual(others().sort());
    // The owner sees its own promos once, as its own.
    const owner = await list(ids.owner, "ours");
    expect(owner.rows.filter((r) => r.id === promo.sentByPull).map((r) => r.scope)).toEqual(["ours"]);
  });
});

describe("the read-only profile", () => {
  it("opens every launched promo of another organization with its grades and copy, and refuses market and own promos", async () => {
    const viewer = { organizationId: ids.viewer, console: false };
    const sent = await loadSharedPromo(viewer, promo.sentByPull);
    // The owner organization's name is shown (Stephen: organizations see each other's promos openly).
    expect(sent).toMatchObject({ copyShared: true, owner: { organizationId: ids.owner, organizationName: `Owner ${suffix}`, organizationSlug: "" }, reporting: null, row: { id: promo.sentByPull, tier: "top10" } });
    expect(sent!.view).toMatchObject({ promoId: promo.sentByPull, canScore: false });
    for (const id of [promo.unsent, promo.optedOut]) expect(await loadSharedPromo(viewer, id)).toMatchObject({ copyShared: true });
    for (const id of [promo.external, promo.viewerOwn, "not-a-uuid"]) expect(await loadSharedPromo(viewer, id)).toBeNull();
  });

  it("shows the copy even when the owner once turned copy sharing off", async () => {
    await db.orgSettings.upsert({ where: { organizationId: ids.owner }, create: { organizationId: ids.owner, displayName: "Owner", shareSentPromoCopy: false }, update: { shareSentPromoCopy: false } });
    const sent = await loadSharedPromo({ organizationId: ids.viewer, console: false }, promo.sentByPull);
    expect(sent!.copyShared).toBe(true);
    expect(sent!.view).not.toBeNull();
  });

  it("the console opens any promo, with its owner", async () => {
    const any = await loadSharedPromo({ organizationId: ids.viewer, console: true }, promo.unsent);
    expect(any).toMatchObject({ copyShared: true, owner: { organizationId: ids.owner, brandName: "Alpha" } });
  });
});

describe("what another organization never sees", () => {
  const viewer = () => ({ organizationId: ids.viewer, console: false });
  const shared2 = () => listDirectory({ organizationId: ids.viewer, scope: "shared", filters: { ...NO_FILTERS, q: tag2 }, sort: "title", page: 1 });

  it("lists promos naming a hidden publisher's publication or guru, without the hidden names", async () => {
    const listed = (await shared2()).rows;
    expect(idsOf(listed)).toEqual(expect.arrayContaining([extra.visible, extra.hiddenPub, extra.hiddenGuru]));
    expect(JSON.stringify(listed)).not.toContain(`Hidden letter ${suffix}`);
    expect(JSON.stringify(listed)).not.toContain(`Hidden guru ${suffix}`);
    const opened = await loadSharedPromo(viewer(), extra.hiddenPub);
    expect(opened).not.toBeNull();
    expect(JSON.stringify(opened!.row)).not.toContain(`Hidden letter ${suffix}`);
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

  it("shows a promo that never mailed and has no code", async () => {
    expect(idsOf((await shared2()).rows)).toContain(extra.testbedOnly);
    expect(await loadSharedPromo(viewer(), extra.testbedOnly)).not.toBeNull();
    expect(await loadSharedPromo(viewer(), promo.unsent)).not.toBeNull();
  });
});

describe("promos of an organization's own publication kept elsewhere", () => {
  it("are listed for every organization whatever their old visibility, open read-only with their copy, and carry the publication's brand", async () => {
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
      expect(idsOf(result.rows)).toEqual([kept, hidden, theirs].sort());
      const row = result.rows.find((r) => r.id === kept)!;
      expect(row.scope).toBe("shared");
      expect(row.brandName).toBe(`Lnk brand ${suffix}`);
      const opened = await loadSharedPromo({ organizationId: ids.viewer, console: false }, kept);
      expect(opened?.copyShared).toBe(true);
      expect(await loadSharedPromo({ organizationId: ids.viewer, console: false }, hidden)).not.toBeNull();
      expect(await loadSharedPromo({ organizationId: ids.viewer, console: false }, theirs)).not.toBeNull();
      // A third organization sees them too: the staff captures as market promos, the owner's own as shared.
      const third = await list(ids.optOut, "ours", { filters: { q: t } });
      expect(idsOf(third.rows)).toEqual([kept, hidden, theirs].sort());
      expect(third.rows.find((r) => r.id === theirs)!.scope).toBe("shared");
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
