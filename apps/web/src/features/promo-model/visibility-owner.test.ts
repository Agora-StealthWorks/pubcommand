import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rawPrisma, tenantDb } from "@pubcommand/db";
import type { AgentContext } from "../agents/context";

/**
 * An old stored "Platform admins only" choice no longer hides a launched promo from its organization (Stephen,
 * 2026-12-10: only drafts are hidden): the file download route, the live-analysis route, brandPromoData (lessons,
 * gallery, training) and the organization agents' promo_results IRIS rows all still read it. Own organization,
 * brand and promo (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const ids = { plan: "", org: "", brand: "", promo: "", file: "" };
const sfx = randomBytes(4).toString("hex");
const subject = () => ({
  userId: "u", organizationId: ids.org, roleId: "r", membershipBrandId: null, membershipWorkspaceId: null, exclusions: [],
  entitledModuleIds: ["promo-studio"], permissionModules: { "promo.read": "promo-studio" },
  grants: [{ permission: "promo.read", brandId: null, workspaceId: null, effect: "allow" }],
});
vi.mock("@/lib/org", () => ({
  getOrgContext: async () => ({ kind: "ok", resolved: { id: ids.org, slug: `vo-${sfx}` }, brand: { id: ids.brand }, subject: subject(), scope: { organizationId: ids.org, brandId: ids.brand } }),
}));

const fileRoute = await import("../../app/sites/org/[slug]/promo-studio/[promoId]/files/[fileId]/route");
const liveRoute = await import("../../app/sites/org/[slug]/promo-studio/[promoId]/live/route");
const { brandPromoData } = await import("../promos/insights");
const { INSIGHT_TOOLS } = await import("../agents/insight-tools");

const db = rawPrisma();

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `vo-${sfx}`, name: "Owner visibility test", seatLimit: 5, monthlyPriceCents: 0 } });
  const org = await db.organization.create({ data: { name: `VO ${sfx}`, slug: `vo-${sfx}`, planId: plan.id, seatLimit: 5 } });
  const brand = await db.brand.create({ data: { organizationId: org.id, name: "Own", slug: `vo-${sfx}`, niche: "finance" } });
  const odb = tenantDb(org.id);
  const promo = await odb.promo.create({ data: { organizationId: org.id, brandId: brand.id, title: `VO ${sfx}`, sourceText: "Copy.", analysisStatus: "RUNNING", analysisLive: "So far" } });
  const file = await odb.promoFile.create({ data: { organizationId: org.id, promoId: promo.id, kind: "supplemental", filename: "a.txt", mimeType: "text/plain", size: 2, data: new Uint8Array([104, 105]) } });
  await odb.promoPerformance.create({ data: { organizationId: org.id, brandId: brand.id, codeKey: `VO${sfx.toUpperCase()}`, promoCode: `VO${sfx}`, promoId: promo.id, sheetType: "front-end", sent: 10, percentile: 0.5, tier: "middle" } });
  Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id, promo: promo.id, file: file.id });
});

afterAll(async () => {
  await db.organization.deleteMany({ where: { id: ids.org } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

const getFile = () => fileRoute.GET(new Request("http://x"), { params: Promise.resolve({ slug: `vo-${sfx}`, promoId: ids.promo, fileId: ids.file }) });
const getLive = () => liveRoute.GET(new Request("http://x"), { params: Promise.resolve({ slug: `vo-${sfx}`, promoId: ids.promo }) });
const agent = (scope: "organization" | "platform") =>
  ({
    scope,
    allowAdminActions: false,
    organization: { id: ids.org, slug: `vo-${sfx}`, name: "VO" },
    brands: [{ id: ids.brand, name: "Own", slug: `vo-${sfx}` }],
    agent: { id: "a", name: "Agent", platform: "claude", userId: "u", ownerUserId: "u" },
    subject: subject(),
  }) as unknown as AgentContext;
const irisIds = async (scope: "organization" | "platform") => {
  const tool = INSIGHT_TOOLS.find((t) => t.name === "promo_results")!;
  const out = await tool.run(agent(scope), { source: "iris", ...(scope === "platform" ? { organization: `vo-${sfx}` } : {}) });
  return ((out.data as { iris_results: { promo_id: string | null }[] }).iris_results ?? []).map((r) => r.promo_id);
};

const setStored = (visibility: string | null) =>
  rawPrisma().promo.update({ where: { id: ids.promo }, data: visibility ? { visibility, visibilitySource: "staff" } : { visibility: null, visibilitySource: "default" } });

describe("an old \"Platform admins only\" choice on the owner's paths", () => {
  it("no longer hides the promo from routes, brand data or organization agents", async () => {
    await setStored("platform");
    try {
      expect((await getFile()).status).toBe(200);
      expect((await getLive()).status).toBe(200);
      expect((await brandPromoData(ids.org, ids.brand)).promos.map((p) => p.id)).toContain(ids.promo);
      expect(await irisIds("organization")).toContain(ids.promo);
      expect(await irisIds("platform")).toContain(ids.promo);
    } finally {
      await setStored(null);
    }
  });
});
