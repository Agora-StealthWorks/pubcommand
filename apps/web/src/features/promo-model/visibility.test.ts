import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

/**
 * Who sees a promo (visibility.ts): every launched promo is shown to every organization, its copy included (Stephen,
 * 2026-12-10). Only drafts stay with their organization. Old stored staff choices ("Organization only", "Platform
 * admins only"), an organization's old opt-out and the old platform switch change nothing. Creates its own
 * organizations, brands and promos (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const { listDirectory, NO_FILTERS } = await import("./directory");
const { loadSharedPromo } = await import("./shared");
const { readPromoVisibility, OWNER_VISIBLE, MARKET_VISIBLE, ownerWhere } = await import("./visibility");

const sfx = randomBytes(4).toString("hex");
const tag = `Vis${sfx}`;
const db = rawPrisma();
const ids = { plan: "", owner: "", ownerBrand: "", viewer: "", viewerBrand: "" };
const promo = { plain: "", orgOnly: "", platformOnly: "", draft: "" };

const make = (data: Record<string, unknown>) =>
  tenantDb(ids.owner).promo.create({ data: { organizationId: ids.owner, brandId: ids.ownerBrand, title: `${tag} promo`, sourceText: "Dear Reader.", ...data } }).then((p) => p.id);

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `vis-${sfx}`, name: "Visibility test", seatLimit: 5, monthlyPriceCents: 0 } });
  const owner = await db.organization.create({ data: { name: `Owner ${sfx}`, slug: `vis-owner-${sfx}`, planId: plan.id, seatLimit: 5 } });
  const viewer = await db.organization.create({ data: { name: `Viewer ${sfx}`, slug: `vis-viewer-${sfx}`, planId: plan.id, seatLimit: 5 } });
  const ownerBrand = await db.brand.create({ data: { organizationId: owner.id, name: "Owner", slug: `vis-o-${sfx}`, niche: "finance" } });
  const viewerBrand = await db.brand.create({ data: { organizationId: viewer.id, name: "Viewer", slug: `vis-v-${sfx}`, niche: "finance" } });
  Object.assign(ids, { plan: plan.id, owner: owner.id, ownerBrand: ownerBrand.id, viewer: viewer.id, viewerBrand: viewerBrand.id });
  // The owner once opted out of sharing its promos and their copy.
  await db.orgSettings.create({ data: { organizationId: owner.id, displayName: "Owner", shareSentPromos: false, shareSentPromoCopy: false } });
  promo.plain = await make({ title: `${tag} plain` });
  promo.orgOnly = await make({ title: `${tag} organization only`, visibility: "organization", visibilitySource: "staff" });
  promo.platformOnly = await make({ title: `${tag} platform only`, visibility: "platform", visibilitySource: "staff" });
  promo.draft = await make({ title: `${tag} draft`, lifecycle: "draft", visibility: "organization", visibilitySource: "draft" });
});

afterAll(async () => {
  await platformTx((tx) => tx.promo.deleteMany({ where: { organizationId: { in: [ids.owner, ids.viewer] } } }));
  await db.organization.deleteMany({ where: { id: { in: [ids.owner, ids.viewer] } } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

const listFor = (organizationId: string) => listDirectory({ organizationId, scope: "ours", filters: { ...NO_FILTERS, q: tag }, sort: "title", page: 1 });

describe("every launched promo is shown to every organization", () => {
  it("lists every launched promo, whatever its old staff choice or the owner's opt-out, and never a draft", async () => {
    const launched = [promo.plain, promo.orgOnly, promo.platformOnly].sort();
    expect((await listFor(ids.viewer)).rows.map((r) => r.id).sort()).toEqual(launched);
    expect((await listFor(ids.owner)).rows.map((r) => r.id).sort()).toEqual(launched);
  });

  it("opens each one read-only with its copy; never a draft", async () => {
    const viewer = { organizationId: ids.viewer, console: false };
    for (const id of [promo.plain, promo.orgOnly, promo.platformOnly]) {
      const shared = await loadSharedPromo(viewer, id);
      expect(shared).toMatchObject({ copyShared: true });
      expect(shared!.view).not.toBeNull();
    }
    expect(await loadSharedPromo(viewer, promo.draft)).toBeNull();
  });

  it("reports launched promos as all organizations' and drafts as their organization's only", async () => {
    expect(await readPromoVisibility(promo.platformOnly)).toEqual({ value: "all", source: "default", defaultValue: "all" });
    expect(await readPromoVisibility(promo.draft)).toMatchObject({ value: "organization", source: "draft" });
    expect(await readPromoVisibility("00000000-0000-4000-8000-000000000000")).toBeNull();
  });

  it("the owner filters hide nothing", async () => {
    expect(OWNER_VISIBLE).toEqual({});
    expect(MARKET_VISIBLE).toEqual({});
    expect(await ownerWhere(ids.owner)).toEqual({});
  });
});
