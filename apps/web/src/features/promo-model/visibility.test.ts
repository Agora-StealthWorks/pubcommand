import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";
import type { AgentContext } from "../agents/context";

/**
 * Per-promo visibility (docs/PROMO-MODEL.md "Who sees a promo"): the default rule for each case (computed at read time,
 * so it follows links, codes and registry organization links), a platform admin's choice and reset (audited on the
 * platform and the organization), and every read path: the organization's own promos, other organizations' shared
 * list and profile, the market library, the console, and AI agents. "Platform admins only" hides a promo from its
 * own organization too. Creates its own organizations, registry and promos (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const { readPromoVisibility, setPromoVisibility } = await import("./visibility");
const { listDirectory, brandDirectoryRows, NO_FILTERS } = await import("./directory");
const { loadSharedPromo } = await import("./shared");
const { loadMarketPromoView } = await import("./market");
const { setPlatformSharing, PROMO_SHARING_SETTING } = await import("./sharing");
const { clearRegistryCache } = await import("./registry-links");
const { loadPromo } = await import("../promos/data");
const { ensureConsoleOrganization } = await import("@/lib/console-workspace");
const { PROMO_MODEL_TOOLS } = await import("../agents/promo-model-tools");

const sfx = randomBytes(4).toString("hex");
const tag = `Vis${sfx}`;
const db = rawPrisma();
const ids = { plan: "", owner: "", ownerBrand: "", viewer: "", viewerBrand: "", console: "", consoleBrand: "", linkedPublisher: "", linkedPub: "", outsidePublisher: "", outsidePub: "", guru: "" };
const promo = { linkedNoCode: "", linkedWithCode: "", outside: "", outsidePubOnly: "", bare: "", external: "", consoleBare: "", consoleLinked: "" };
let platformBefore: unknown = null;

async function make(org: string, brand: string, data: Record<string, unknown>) {
  return (await tenantDb(org).promo.create({ data: { organizationId: org, brandId: brand, title: `${tag} promo`, sourceText: "Dear Reader, the copy.", ...data } })).id;
}
const code = (org: string, promoId: string, n: string) =>
  tenantDb(org).promoCode.create({ data: { organizationId: org, promoId, kind: "creative", code: `VZ${sfx.toUpperCase()}-${n}`, codeKey: `VZ${sfx.toUpperCase()}${n}` } });

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  platformBefore = (await db.platformSetting.findUnique({ where: { key: PROMO_SHARING_SETTING } }))?.value ?? null;
  const plan = await db.plan.create({ data: { key: `vis-${sfx}`, name: "Visibility test", seatLimit: 5, monthlyPriceCents: 0 } });
  const org = (name: string) => db.organization.create({ data: { name: `${name} ${sfx}`, slug: `vis-${name.toLowerCase()}-${sfx}`, planId: plan.id, seatLimit: 5 } });
  const owner = await org("Owner");
  const viewer = await org("Viewer");
  const brand = (organizationId: string, name: string) => db.brand.create({ data: { organizationId, name, slug: `vis-${name.toLowerCase()}-${sfx}`, niche: "finance" } });
  const ownerBrand = await brand(owner.id, "Own");
  const viewerBrand = await brand(viewer.id, "View");
  const consoleId = await ensureConsoleOrganization();
  const consoleBrand = await platformTx((tx) => tx.brand.findFirst({ where: { organizationId: consoleId }, orderBy: { createdAt: "asc" }, select: { id: true } }));
  Object.assign(ids, { plan: plan.id, owner: owner.id, ownerBrand: ownerBrand.id, viewer: viewer.id, viewerBrand: viewerBrand.id, console: consoleId, consoleBrand: consoleBrand!.id });

  await platformTx(async (tx) => {
    const linkedPublisher = await tx.ispyPublisher.create({ data: { name: `Owner house ${sfx}`, type: "INTERNAL", linkedOrganizationId: owner.id } });
    const outsidePublisher = await tx.ispyPublisher.create({ data: { name: `Brownstone ${sfx}`, type: "COMPETITOR" } });
    const linkedPub = await tx.ispyPublication.create({ data: { publisherId: linkedPublisher.id, name: `Owner letter ${sfx}`, code: `VO${sfx.toUpperCase()}` } });
    const outsidePub = await tx.ispyPublication.create({ data: { publisherId: outsidePublisher.id, name: `Rival letter ${sfx}`, code: `VR${sfx.toUpperCase()}` } });
    const guru = await tx.ispyGuru.create({ data: { name: `Rival guru ${sfx}`, publisherId: outsidePublisher.id } });
    Object.assign(ids, { linkedPublisher: linkedPublisher.id, outsidePublisher: outsidePublisher.id, linkedPub: linkedPub.id, outsidePub: outsidePub.id, guru: guru.id });
  });
  clearRegistryCache();

  const linked = { publisherRefId: ids.linkedPublisher, publicationRefId: ids.linkedPub };
  promo.linkedNoCode = await make(owner.id, ownerBrand.id, { title: `${tag} A linked, no code`, ...linked });
  promo.linkedWithCode = await make(owner.id, ownerBrand.id, { title: `${tag} B linked with code`, ...linked });
  await code(owner.id, promo.linkedWithCode, "1");
  promo.outside = await make(owner.id, ownerBrand.id, { title: `${tag} C outside publisher`, publisherRefId: ids.outsidePublisher });
  await platformTx((tx) => tx.promoGuru.create({ data: { organizationId: owner.id, promoId: promo.outside, guruId: ids.guru } }));
  promo.outsidePubOnly = await make(owner.id, ownerBrand.id, { title: `${tag} D outside publication`, publicationRefId: ids.outsidePub });
  promo.bare = await make(owner.id, ownerBrand.id, { title: `${tag} E no links` });
  promo.external = await make(consoleId, consoleBrand!.id, { title: `${tag} F market`, ownership: "external" });
  promo.consoleBare = await make(consoleId, consoleBrand!.id, { title: `${tag} G console, no links` });
  promo.consoleLinked = await make(consoleId, consoleBrand!.id, { title: `${tag} H console, outside publisher`, publisherRefId: ids.outsidePublisher });
  await code(consoleId, promo.consoleLinked, "9");
  await setPlatformSharing(true, null);
});

afterAll(async () => {
  await platformTx(async (tx) => {
    await tx.promo.deleteMany({ where: { id: { in: [promo.external, promo.consoleBare, promo.consoleLinked] } } });
    await tx.ispyGuru.deleteMany({ where: { id: ids.guru } });
    await tx.ispyPublisher.deleteMany({ where: { id: { in: [ids.linkedPublisher, ids.outsidePublisher] } } });
  });
  clearRegistryCache();
  if (platformBefore === null) await db.platformSetting.deleteMany({ where: { key: PROMO_SHARING_SETTING } });
  else await db.platformSetting.update({ where: { key: PROMO_SHARING_SETTING }, data: { value: platformBefore as object } });
  await db.organization.deleteMany({ where: { id: { in: [ids.owner, ids.viewer] } } });
  // On an empty database the console workspace was created on this plan: it stays (the console needs it).
  await db.plan.deleteMany({ where: { id: ids.plan } }).catch(() => undefined);
});

const valueOf = async (id: string) => (await readPromoVisibility(id))!;
const list = (organizationId: string, scope: "ours" | "shared" | "market" | "all", extra: { console?: boolean } = {}) =>
  // "shared": the one list narrowed to other organizations' promos (the old tab is the Organization filter "others").
  listDirectory({ organizationId, scope: scope === "shared" ? "ours" : scope, filters: { ...NO_FILTERS, q: tag, ...(scope === "shared" ? { org: "others" } : {}) }, sort: "title", page: 1, ...extra });
const idsOf = async (p: ReturnType<typeof list>) => (await p).rows.map((r) => r.id).sort();

describe("the default rule", () => {
  it("decides each case from links, creative code, ownership and the console workspace", async () => {
    expect(await valueOf(promo.linkedNoCode)).toEqual({ value: "organization", source: "default", defaultValue: "organization" });
    expect((await valueOf(promo.linkedWithCode)).value).toBe("all");
    expect((await valueOf(promo.outside)).value).toBe("all");
    expect((await valueOf(promo.outsidePubOnly)).value).toBe("all");
    expect((await valueOf(promo.bare)).value).toBe("organization");
    expect((await valueOf(promo.external)).value).toBe("all");
    // Console-workspace promos follow the same rule (the "Platform admins only" default was removed): no links and no
    // code → organization; a creative code → all organizations.
    expect((await valueOf(promo.consoleBare)).value).toBe("organization");
    expect((await valueOf(promo.consoleLinked)).value).toBe("all");
  });

  it("fails closed: a deleted publication or publisher never makes a promo shown to all organizations", async () => {
    await platformTx((tx) => tx.ispyPublication.update({ where: { id: ids.outsidePub }, data: { deletedAt: new Date() } }));
    try {
      expect((await valueOf(promo.outsidePubOnly)).value).toBe("organization");
    } finally {
      await platformTx((tx) => tx.ispyPublication.update({ where: { id: ids.outsidePub }, data: { deletedAt: null } }));
    }
    await platformTx((tx) => tx.ispyPublisher.update({ where: { id: ids.outsidePublisher }, data: { deletedAt: new Date() } }));
    try {
      // The promo's own publisher, and the publisher of its publication.
      expect((await valueOf(promo.outside)).value).toBe("organization");
      expect((await valueOf(promo.outsidePubOnly)).value).toBe("organization");
    } finally {
      await platformTx((tx) => tx.ispyPublisher.update({ where: { id: ids.outsidePublisher }, data: { deletedAt: null } }));
    }
    expect((await valueOf(promo.outsidePubOnly)).value).toBe("all");
  });

  it("follows a new creative code and a registry organization link at once (computed at read time)", async () => {
    const c = await code(ids.owner, promo.linkedNoCode, "2");
    expect((await valueOf(promo.linkedNoCode)).value).toBe("all");
    await tenantDb(ids.owner).promoCode.deleteMany({ where: { id: c.id } });
    expect((await valueOf(promo.linkedNoCode)).value).toBe("organization");
    await platformTx((tx) => tx.ispyPublisher.update({ where: { id: ids.outsidePublisher }, data: { linkedOrganizationId: ids.owner } }));
    try {
      expect((await valueOf(promo.outside)).value).toBe("organization");
      expect((await valueOf(promo.outsidePubOnly)).value).toBe("organization");
    } finally {
      await platformTx((tx) => tx.ispyPublisher.update({ where: { id: ids.outsidePublisher }, data: { linkedOrganizationId: null } }));
    }
    expect((await valueOf(promo.outside)).value).toBe("all");
  });
});

describe("captured promos (VidRipper, Intel email, iSpy)", () => {
  it("default to all organizations even for a PubCommand organization's publication; fail closed and staff choices still win", async () => {
    const linked = { publisherRefId: ids.linkedPublisher, publicationRefId: ids.linkedPub };
    const video = await make(ids.owner, ids.ownerBrand, { title: `${tag} I video capture`, source: "intel-video:a", ...linked });
    const email = await make(ids.owner, ids.ownerBrand, { title: `${tag} J email capture`, source: "intel-email:b", ...linked });
    const ispy = await make(ids.owner, ids.ownerBrand, { title: `${tag} K iSpy send`, source: "ispy-promo:c", ...linked });
    const bareVideo = await make(ids.owner, ids.ownerBrand, { title: `${tag} L video, no links`, source: "intel-video:d" });
    const upload = await make(ids.owner, ids.ownerBrand, { title: `${tag} M upload`, source: "upload", ...linked });
    try {
      expect((await valueOf(video)).value).toBe("all");
      expect((await valueOf(email)).value).toBe("all");
      expect((await valueOf(ispy)).value).toBe("all");
      expect((await valueOf(bareVideo)).value).toBe("all");
      // Not a capture: the organization rule stays.
      expect((await valueOf(upload)).value).toBe("organization");
      // Fail closed: a deleted publication keeps a capture with its organization.
      await platformTx((tx) => tx.ispyPublication.update({ where: { id: ids.linkedPub }, data: { deletedAt: new Date() } }));
      try {
        expect((await valueOf(video)).value).toBe("organization");
      } finally {
        await platformTx((tx) => tx.ispyPublication.update({ where: { id: ids.linkedPub }, data: { deletedAt: null } }));
      }
      // A platform admin's choice wins.
      expect(await setPromoVisibility(video, "organization", null)).toEqual({ value: "organization", source: "staff", defaultValue: "all" });
      const shared = await idsOf(list(ids.viewer, "shared"));
      expect(shared).toEqual(expect.arrayContaining([email, ispy]));
      expect(shared).not.toContain(video);
    } finally {
      await platformTx((tx) => tx.promo.deleteMany({ where: { id: { in: [video, email, ispy, bareVideo, upload] } } }));
    }
  });
});

describe("a platform admin's choice", () => {
  it("overrides the default, resets to it, and is audited on the platform and the organization", async () => {
    const set = await setPromoVisibility(promo.bare, "all", null);
    expect(set).toEqual({ value: "all", source: "staff", defaultValue: "organization" });
    const row = await platformTx((tx) => tx.promo.findUnique({ where: { id: promo.bare }, select: { visibility: true, visibilitySource: true } }));
    expect(row).toEqual({ visibility: "all", visibilitySource: "staff" });
    const reset = await setPromoVisibility(promo.bare, null, null);
    expect(reset).toEqual({ value: "organization", source: "default", defaultValue: "organization" });
    expect(await platformTx((tx) => tx.promo.findUnique({ where: { id: promo.bare }, select: { visibility: true, visibilitySource: true } }))).toEqual({ visibility: null, visibilitySource: "default" });

    const orgAudits = await tenantDb(ids.owner).auditLog.findMany({ where: { action: "promo.visibility_set", targetId: promo.bare }, orderBy: { createdAt: "asc" } });
    expect(orgAudits.map((a) => [a.targetType, (a.metadata as { visibility: string }).visibility, (a.metadata as { previous: string }).previous])).toEqual([
      ["promo", "all", "organization"],
      ["promo", "organization", "all"],
    ]);
    const platformAudits = await db.platformAuditLog.findMany({ where: { action: "promo.visibility_set", targetId: promo.bare } });
    expect(platformAudits).toHaveLength(2);
    expect(platformAudits.every((a) => a.targetType === "promo")).toBe(true);
  });

  it("the database refuses a value outside the three, or a staff value without its source", async () => {
    await expect(platformTx((tx) => tx.promo.update({ where: { id: promo.bare }, data: { visibility: "everyone", visibilitySource: "staff" } }))).rejects.toThrow();
    await expect(platformTx((tx) => tx.promo.update({ where: { id: promo.bare }, data: { visibility: "all" } }))).rejects.toThrow();
  });
});

describe("read paths", () => {
  it("other organizations see only promos shown to all organizations, in the list and the profile", async () => {
    const shared = await idsOf(list(ids.viewer, "shared"));
    expect(shared).toEqual(expect.arrayContaining([promo.linkedWithCode, promo.outside, promo.outsidePubOnly]));
    expect(shared).toContain(promo.consoleLinked);
    expect(shared).not.toContain(promo.linkedNoCode);
    expect(shared).not.toContain(promo.bare);
    expect(shared).not.toContain(promo.consoleBare);
    expect(shared).not.toContain(promo.external); // market promos are the Market tab
    const viewer = { organizationId: ids.viewer, console: false };
    expect(await loadSharedPromo(viewer, promo.linkedWithCode)).not.toBeNull();
    expect(await loadSharedPromo(viewer, promo.linkedNoCode)).toBeNull();

    // A staff choice opens or closes it.
    await setPromoVisibility(promo.linkedNoCode, "all", null);
    await setPromoVisibility(promo.linkedWithCode, "organization", null);
    try {
      expect(await idsOf(list(ids.viewer, "shared"))).toContain(promo.linkedNoCode);
      expect(await idsOf(list(ids.viewer, "shared"))).not.toContain(promo.linkedWithCode);
      expect(await loadSharedPromo(viewer, promo.linkedWithCode)).toBeNull();
      expect(await loadSharedPromo(viewer, promo.linkedNoCode)).not.toBeNull();
      // The owner still sees an "Organization only" promo.
      expect(await idsOf(list(ids.owner, "ours"))).toContain(promo.linkedWithCode);
    } finally {
      await setPromoVisibility(promo.linkedNoCode, null, null);
      await setPromoVisibility(promo.linkedWithCode, null, null);
    }
  });

  it("the platform switch and the owner's opt-out still gate promos shown to all organizations", async () => {
    await setPlatformSharing(false, null);
    try {
      expect((await list(ids.viewer, "shared")).rows).toEqual([]);
    } finally {
      await setPlatformSharing(true, null);
    }
    await tenantDb(ids.owner).orgSettings.create({ data: { organizationId: ids.owner, displayName: "Owner", shareSentPromos: false } });
    try {
      const shared = await idsOf(list(ids.viewer, "shared"));
      expect(shared).not.toContain(promo.linkedWithCode);
      expect(shared).not.toContain(promo.outside);
    } finally {
      await tenantDb(ids.owner).orgSettings.deleteMany({ where: { organizationId: ids.owner } });
    }
  });

  it("a console promo follows the normal default; a platform admin can still set it either way", async () => {
    const viewer = { organizationId: ids.viewer, console: false };
    // A creative code: shown to all organizations by default. No links and no code: the console's own.
    expect(await loadSharedPromo(viewer, promo.consoleLinked)).not.toBeNull();
    expect(await idsOf(list(ids.viewer, "shared"))).toContain(promo.consoleLinked);
    expect(await loadSharedPromo(viewer, promo.consoleBare)).toBeNull();
    await setPromoVisibility(promo.consoleLinked, "organization", null);
    await setPromoVisibility(promo.consoleBare, "all", null);
    try {
      expect(await idsOf(list(ids.viewer, "shared"))).not.toContain(promo.consoleLinked);
      expect(await loadSharedPromo(viewer, promo.consoleLinked)).toBeNull();
      expect(await idsOf(list(ids.viewer, "shared"))).toContain(promo.consoleBare);
    } finally {
      await setPromoVisibility(promo.consoleLinked, null, null);
      await setPromoVisibility(promo.consoleBare, null, null);
    }
    expect(await idsOf(list(ids.viewer, "shared"))).toContain(promo.consoleLinked);
    expect(await idsOf(list(ids.viewer, "shared"))).not.toContain(promo.consoleBare);
  });

  it("\"Platform admins only\" hides a promo from its own organization, other organizations and organization agents", async () => {
    await setPromoVisibility(promo.linkedWithCode, "platform", null);
    try {
      expect(await idsOf(list(ids.owner, "ours"))).not.toContain(promo.linkedWithCode);
      expect(await idsOf(list(ids.viewer, "shared"))).not.toContain(promo.linkedWithCode);
      expect(await loadSharedPromo({ organizationId: ids.viewer, console: false }, promo.linkedWithCode)).toBeNull();
      expect(await loadPromo(ids.owner, ids.ownerBrand, promo.linkedWithCode)).toBeNull();
      expect((await brandDirectoryRows(ids.owner, ids.ownerBrand)).map((r) => r.id)).not.toContain(promo.linkedWithCode);

      // The console sees it, with its visibility.
      const all = await list(ids.console, "all", { console: true });
      const row = all.rows.find((r) => r.id === promo.linkedWithCode);
      expect(row?.visibility).toEqual({ value: "platform", source: "staff", defaultValue: "all" });
      expect(await loadPromo(ids.owner, ids.ownerBrand, promo.linkedWithCode, { console: true })).not.toBeNull();
      expect((await brandDirectoryRows(ids.owner, ids.ownerBrand, { platform: true })).map((r) => r.id)).toContain(promo.linkedWithCode);
      const profile = await loadSharedPromo({ organizationId: ids.console, console: true }, promo.linkedWithCode);
      expect(profile?.row.visibility?.value).toBe("platform");

      // Agents: an organization agent cannot read it; a platform agent can.
      const get = PROMO_MODEL_TOOLS.find((t) => t.name === "promo_model_get")!;
      const orgAgent = {
        scope: "organization",
        allowAdminActions: false,
        organization: { id: ids.owner, slug: `vis-owner-${sfx}`, name: "Owner" },
        brands: [{ id: ids.ownerBrand, name: "Own", slug: `vis-own-${sfx}` }],
        agent: { id: "a", name: "Agent", platform: "claude", userId: "u", ownerUserId: "u" },
        subject: {
          userId: "u", organizationId: ids.owner, roleId: "r", membershipBrandId: null, membershipWorkspaceId: null, exclusions: [],
          entitledModuleIds: ["promo-studio"], permissionModules: { "promo.read": "promo-studio" },
          grants: [{ permission: "promo.read", brandId: null, workspaceId: null, effect: "allow" }],
        },
      } as unknown as AgentContext;
      await expect(get.run(orgAgent, { promo_id: promo.linkedWithCode })).rejects.toThrow(/No promo with that id/);
      const platformAgent = { ...orgAgent, scope: "platform" } as unknown as AgentContext;
      const read = await get.run(platformAgent, { promo_id: promo.linkedWithCode, organization: `vis-owner-${sfx}` });
      expect((read.data as { promo_id: string }).promo_id).toBe(promo.linkedWithCode);
    } finally {
      await setPromoVisibility(promo.linkedWithCode, null, null);
    }
    expect(await loadPromo(ids.owner, ids.ownerBrand, promo.linkedWithCode)).not.toBeNull();
    expect((await brandDirectoryRows(ids.owner, ids.ownerBrand)).map((r) => r.id)).toContain(promo.linkedWithCode);
  });

  it("market promos are shown to all organizations until a platform admin hides one", async () => {
    expect(await idsOf(list(ids.viewer, "market"))).toContain(promo.external);
    expect(await loadMarketPromoView(promo.external, null, { viewerOrgId: ids.viewer })).not.toBeNull();
    await setPromoVisibility(promo.external, "platform", null);
    try {
      expect(await idsOf(list(ids.viewer, "market"))).not.toContain(promo.external);
      expect(await loadMarketPromoView(promo.external, null, { viewerOrgId: ids.viewer })).toBeNull();
      // The console still reads it.
      expect(await idsOf(list(ids.console, "market", { console: true }))).toContain(promo.external);
      expect(await loadMarketPromoView(promo.external, null, { platform: true })).not.toBeNull();
    } finally {
      await setPromoVisibility(promo.external, null, null);
    }
  });

  it("the console lists every promo with its visibility and the Missing publisher or guru filter", async () => {
    const all = await list(ids.console, "all", { console: true });
    const byId = new Map(all.rows.map((r) => [r.id, r]));
    expect(byId.get(promo.consoleBare)?.visibility).toEqual({ value: "organization", source: "default", defaultValue: "organization" });
    expect(byId.get(promo.bare)?.missingLinks).toBe(true);
    expect(byId.get(promo.outside)?.missingLinks).toBe(false);
    const missing = await listDirectory({ organizationId: ids.console, scope: "all", console: true, filters: { ...NO_FILTERS, q: tag, links: "missing" }, sort: "title", page: 1 });
    // Only the promo with a publisher and a guru is left out.
    expect(missing.rows.map((r) => r.id)).not.toContain(promo.outside);
    expect(missing.total).toBe(all.total - 1);
    // Organizations never see the visibility.
    expect((await list(ids.owner, "ours")).rows.every((r) => r.visibility === undefined)).toBe(true);
  });
});

describe("the only-your-organization mark", () => {
  it("marks own promos no other organization can see, follows the platform switch, and never appears in the console", async () => {
    const orgOnlyOf = async () => new Map((await list(ids.owner, "ours")).rows.map((r) => [r.id, r.orgOnly]));
    await setPlatformSharing(true, null);
    const on = await orgOnlyOf();
    expect(on.get(promo.linkedNoCode)).toBe(true);
    expect(on.get(promo.bare)).toBe(true);
    expect(on.get(promo.linkedWithCode)).toBe(false);
    await setPlatformSharing(false, null);
    try {
      expect((await orgOnlyOf()).get(promo.linkedWithCode)).toBe(true);
    } finally {
      await setPlatformSharing(true, null);
    }
    expect((await list(ids.console, "all", { console: true })).rows.every((r) => r.orgOnly === undefined)).toBe(true);
  });
});
