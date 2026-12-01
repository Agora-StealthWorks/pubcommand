import { randomBytes, randomUUID } from "node:crypto";
import { execSync } from "node:child_process";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma } from "@pubcommand/db";

/**
 * The admin console acts on ANY organization's promo with the record page's controls (promos/record-scope.ts): Score
 * now (queued in the background), add a draft, publisher/publication/guru links, the creative code, the breakdown and
 * the visibility. Each write lands in the owning organization, is audited there AND on the platform with `via:
 * "console"`. An organization's user still cannot touch another organization's promo, and platform staff without the
 * console's promo permission cannot either. Against the local database; the AI is never called (scoring is only queued).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

class Redirect extends Error {}
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));
const pending: (() => unknown)[] = [];
vi.mock("next/server", () => ({ after: (fn: () => unknown) => pending.push(fn) }));

const suffix = randomBytes(4).toString("hex");
const CONSOLE_ID = randomUUID();
const ids = { plan: "", owner: "", ownerBrand: "", other: "", otherBrand: "", user: "", promo: "", publisher: "", publication: "", guru: "" };

/** Who is acting: the console (platform staff of `role`) or a member of the other organization. */
const actor: { kind: "console" | "org"; role: string | null } = { kind: "console", role: "ADMIN" };
const brandRow = (id: string, organizationId: string) => ({ id, organizationId, name: "Brand", slug: "b", niche: "finance", audience: null, complianceNotes: null });
vi.mock("../promos/guard", () => ({
  promoAction: async () =>
    actor.kind === "console"
      ? { resolved: { id: CONSOLE_ID, slug: "pubcommand-console" }, brand: brandRow(randomUUID(), CONSOLE_ID), auth: { user: { id: ids.user } } }
      : { resolved: { id: ids.other, slug: `other-${suffix}` }, brand: brandRow(ids.otherBrand, ids.other), auth: { user: { id: ids.user } } },
}));
vi.mock("@/lib/auth", () => ({
  readStaff: async () => (actor.kind === "console" && actor.role ? { role: actor.role, totpConfirmedAt: null } : null),
  readSession: async () => ({ user: { id: ids.user }, session: { id: "s", mfaVerified: true } }),
  staffReady: () => true,
}));

const { scoreNow, addDraft, linkPromoRegistryAction, setPromoModelFields, updateBreakdown } = await import("./actions");
const { savePromoVisibility } = await import("./visibility-actions");

const db = rawPrisma();
const DRAFT = `Dear Reader,\n\n${"The grid is being rebuilt and one small firm could win the most from it. ".repeat(40)}`;
const form = (fields: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const one of Array.isArray(v) ? v : [v]) f.append(k, one);
  return f;
};
async function redirected(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof Redirect) return e.message;
    throw e;
  }
  throw new Error("expected a redirect");
}
const promoRow = () => platformTx((tx) => tx.promo.findUniqueOrThrow({ where: { id: ids.promo } }));
const orgAudits = (action: string) => platformTx((tx) => tx.auditLog.findMany({ where: { organizationId: ids.owner, targetId: { not: null }, action } }));
const platformAudits = (action: string, targetId: string) => db.platformAuditLog.findMany({ where: { action, targetId } });

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `cpa-${suffix}`, name: "Console promo test", seatLimit: 5, monthlyPriceCents: 0 } });
  const owner = await db.organization.create({ data: { name: `Owner ${suffix}`, slug: `cpa-owner-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const other = await db.organization.create({ data: { name: `Other ${suffix}`, slug: `cpa-other-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const ownerBrand = await db.brand.create({ data: { organizationId: owner.id, name: "Owner Brand", slug: `cpa-o-${suffix}`, niche: "finance" } });
  const otherBrand = await db.brand.create({ data: { organizationId: other.id, name: "Other Brand", slug: `cpa-x-${suffix}`, niche: "finance" } });
  const user = await db.user.create({ data: { email: `cpa-${suffix}@example.com`, name: "Console Admin" } });
  const promo = await platformTx((tx) =>
    tx.promo.create({
      // "Platform admins only": hidden from its own organization, but the console opens it.
      data: { organizationId: owner.id, brandId: ownerBrand.id, title: `Owner promo ${suffix}`, inputType: "text", sourceText: "Dear Reader, a small company is about to soar.", analysisStatus: "DONE", visibility: "platform", visibilitySource: "staff" },
    }),
  );
  const reg = await platformTx(async (tx) => {
    const publisher = await tx.ispyPublisher.create({ data: { name: `Console House ${suffix}`, type: "COMPETITOR" } });
    const publication = await tx.ispyPublication.create({ data: { publisherId: publisher.id, name: `Console Letter ${suffix}`, code: `C${suffix.slice(0, 5).toUpperCase()}` } });
    const guru = await tx.ispyGuru.create({ data: { name: `Console Guru ${suffix}`, publisherId: publisher.id } });
    return { publisher: publisher.id, publication: publication.id, guru: guru.id };
  });
  Object.assign(ids, { plan: plan.id, owner: owner.id, ownerBrand: ownerBrand.id, other: other.id, otherBrand: otherBrand.id, user: user.id, promo: promo.id, ...reg });
});

afterAll(async () => {
  if (!ids.promo) return;
  await db.platformAuditLog.deleteMany({ where: { actorId: ids.user } }).catch(() => undefined);
  await platformTx(async (tx) => {
    await tx.promoGuru.deleteMany({ where: { promoId: ids.promo } });
    await tx.promo.updateMany({ where: { id: ids.promo }, data: { publisherRefId: null, publicationRefId: null } });
  });
  await db.organization.deleteMany({ where: { id: { in: [ids.owner, ids.other] } } });
  await platformTx(async (tx) => {
    await tx.ispyGuru.deleteMany({ where: { id: ids.guru } });
    await tx.ispyPublication.deleteMany({ where: { id: ids.publication } });
    await tx.ispyPublisher.deleteMany({ where: { id: ids.publisher } });
  });
  await db.user.deleteMany({ where: { id: ids.user } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

beforeEach(() => {
  pending.length = 0;
  actor.kind = "console";
  actor.role = "ADMIN";
});

/** The action was audited on the owner with `via: "console"`, and on the platform with the owner's id. */
async function expectBothAudits(action: string, targetType: string, targetId: string) {
  const org = (await orgAudits(action)).filter((a) => a.targetId === targetId);
  expect(org).toHaveLength(1);
  expect(org[0]!.targetType).toBe(targetType);
  expect(org[0]!.actorId).toBe(ids.user);
  expect((org[0]!.metadata as { via?: string }).via).toBe("console");
  const platform = await platformAudits(action, targetId);
  expect(platform).toHaveLength(1);
  expect(platform[0]!.targetType).toBe(targetType);
  expect(platform[0]!.metadata).toMatchObject({ via: "console", organizationId: ids.owner });
}

describe("console: full controls on another organization's promo", () => {
  it("Score now queues the normal scoring pipeline in the owning organization", async () => {
    expect(await redirected(scoreNow(form({ promoId: ids.promo })))).toMatch(/notice=Scoring%20started/);
    expect(pending).toHaveLength(1);
    await expectBothAudits("promo_prediction.requested", "promo", ids.promo);
  });

  it("adds a draft version in the owning organization", async () => {
    const to = await redirected(addDraft(form({ promoId: ids.promo, text: DRAFT, label: "Console draft", next: "save" })));
    expect(to).toMatch(/notice=Draft%20saved/);
    expect(pending).toHaveLength(0);
    const version = await platformTx((tx) => tx.promoVersion.findFirstOrThrow({ where: { promoId: ids.promo, label: "Console draft" } }));
    expect(version.organizationId).toBe(ids.owner);
    expect(version.brandId).toBe(ids.ownerBrand);
    expect(version.status).toBe("draft");
    await expectBothAudits("promo_version.created", "promo_version", version.id);
  });

  it("sets the publisher, publication and guru links", async () => {
    await redirected(linkPromoRegistryAction(form({ promoId: ids.promo, publisherId: ids.publisher, publicationId: ids.publication, guruId: ids.guru })));
    const promo = await promoRow();
    expect([promo.publisherRefId, promo.publicationRefId]).toEqual([ids.publisher, ids.publication]);
    const gurus = await platformTx((tx) => tx.promoGuru.findMany({ where: { promoId: ids.promo } }));
    expect(gurus.map((g) => [g.guruId, g.organizationId])).toEqual([[ids.guru, ids.owner]]);
    await expectBothAudits("promo.registry_linked", "promo", ids.promo);
  });

  it("sets the creative code and type", async () => {
    await redirected(setPromoModelFields(form({ promoId: ids.promo, creativeCode: `ZZQ ${suffix} - 1`, bucket: "back_end" })));
    const codes = await platformTx((tx) => tx.promoCode.findMany({ where: { promoId: ids.promo, kind: "creative" } }));
    expect(codes.map((c) => [c.code, c.organizationId])).toEqual([[`ZZQ ${suffix} - 1`, ids.owner]]);
    expect((await promoRow()).bucket).toBe("back_end");
    await expectBothAudits("promo.model_fields.updated", "promo", ids.promo);
  });

  it("edits the breakdown", async () => {
    await redirected(updateBreakdown(form({ promoId: ids.promo, about: "A grid stock", bigIdea: "The grid rebuild" })));
    expect((await promoRow()).breakdown).toMatchObject({ about: "A grid stock", bigIdea: "The grid rebuild", editedByStaff: true });
    await expectBothAudits("promo.breakdown.updated", "promo", ids.promo);
  });

  it("changes the visibility (platform admins)", async () => {
    const to = await redirected(savePromoVisibility(form({ promoId: ids.promo, visibility: "all", returnTo: `/promo-studio/${ids.promo}?tab=more#visibility` })));
    expect(to).toMatch(/notice=/);
    expect((await promoRow()).visibility).toBe("all");
    await expectBothAudits("promo.visibility_set", "promo", ids.promo);
  });

  it("writes nothing into another organization", async () => {
    const leaked = await platformTx(async (tx) => ({
      versions: await tx.promoVersion.count({ where: { organizationId: { in: [ids.other, CONSOLE_ID] } } }),
      codes: await tx.promoCode.count({ where: { organizationId: { in: [ids.other, CONSOLE_ID] } } }),
      audits: await tx.auditLog.count({ where: { organizationId: ids.other } }),
    }));
    expect(leaked).toEqual({ versions: 0, codes: 0, audits: 0 });
  });
});

describe("who cannot", () => {
  it("an organization's user cannot change another organization's promo", async () => {
    actor.kind = "org";
    const before = await promoRow();
    for (const action of [
      () => scoreNow(form({ promoId: ids.promo })),
      () => addDraft(form({ promoId: ids.promo, text: `Copy from another organization ${DRAFT}`, next: "save" })),
      () => updateBreakdown(form({ promoId: ids.promo, about: "Hijacked" })),
      () => setPromoModelFields(form({ promoId: ids.promo, creativeCode: "HIJ - 1" })),
      () => linkPromoRegistryAction(form({ promoId: ids.promo, publisherId: ids.publisher })),
    ]) {
      expect(await redirected(action())).toMatch(/error=That promo no longer exists/);
    }
    expect(pending).toHaveLength(0);
    const after = await promoRow();
    expect(after.breakdown).toEqual(before.breakdown);
    expect(await platformTx((tx) => tx.promoVersion.count({ where: { promoId: ids.promo, text: { startsWith: "Copy from another organization" } } }))).toBe(0);
  });

  it("platform staff without the console's promo permission cannot", async () => {
    actor.role = "SUPPORT";
    const before = await promoRow();
    for (const action of [
      () => scoreNow(form({ promoId: ids.promo })),
      () => updateBreakdown(form({ promoId: ids.promo, about: "Support edit" })),
      () => setPromoModelFields(form({ promoId: ids.promo, creativeCode: "SUP - 1" })),
    ]) {
      expect(await redirected(action())).toMatch(/error=You do not have permission/);
    }
    expect(await redirected(savePromoVisibility(form({ promoId: ids.promo, visibility: "organization", returnTo: "/promo-studio" })))).toMatch(/error=/);
    expect(pending).toHaveLength(0);
    const after = await promoRow();
    expect([after.breakdown, after.visibility]).toEqual([before.breakdown, before.visibility]);
  });
});
