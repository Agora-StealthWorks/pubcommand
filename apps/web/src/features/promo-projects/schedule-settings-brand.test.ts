import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rawPrisma, tenantDb } from "@pubcommand/db";

/**
 * Settings → Calendar → Publishing schedules → Save schedule against the database: a publication of another brand in
 * the same organization is refused (the save looks for it in the brand picked only) and is left unchanged; a
 * publication of the brand picked saves. Creates everything it needs (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

class Redirect extends Error {
  constructor(readonly to: string) {
    super(`redirect ${to}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Redirect(to);
  },
}));
// Outside a request: work scheduled for after the response is dropped (Brain teaching, website refreshes).
vi.mock("next/server", () => ({ after: () => undefined }));

const S = randomBytes(4).toString("hex");
const ids = { plan: "", org: "", brandA: "", brandB: "", user: "", pubA: "", pubB: "" };

vi.mock("./settings-context", () => ({
  calendarSettingsContext: async () => ({ organizationId: ids.org, actorId: ids.user, canStages: true, brands: [{ id: ids.brandA, name: "A" }, { id: ids.brandB, name: "B" }] }),
  settingsBrand: (viewer: { brands: { id: string; name: string }[] }, raw: string) => {
    const brand = viewer.brands.find((b) => b.id === raw);
    return brand ? { brandId: brand.id, name: brand.name } : { brandId: null, name: "Organization default" };
  },
}));

const { saveScheduleFromSettingsAction } = await import("./schedule-settings-actions");

async function landing(values: Record<string, string>): Promise<URL> {
  const form = new FormData();
  for (const [k, v] of Object.entries(values)) form.set(k, v);
  try {
    await saveScheduleFromSettingsAction(form);
  } catch (e) {
    if (e instanceof Redirect) return new URL(e.to, "https://x.test");
    throw e;
  }
  throw new Error("no redirect");
}

const scheduleOf = async (id: string) => (await tenantDb(ids.org).calendarPublication.findFirst({ where: { id }, select: { publishingSchedule: true } }))?.publishingSchedule ?? null;

describe("Settings → Calendar schedule save and brands", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `ss-${S}`, name: "Schedule settings test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `Schedule settings ${S}`, slug: `ss-${S}`, planId: plan.id, seatLimit: 5 } });
    const brandA = await db.brand.create({ data: { organizationId: org.id, name: "Brand A", slug: `ssa-${S}`, niche: "finance" } });
    const brandB = await db.brand.create({ data: { organizationId: org.id, name: "Brand B", slug: `ssb-${S}`, niche: "finance" } });
    const user = await db.user.create({ data: { email: `ss-${S}@example.com`, name: "Schedule admin" } });
    Object.assign(ids, { plan: plan.id, org: org.id, brandA: brandA.id, brandB: brandB.id, user: user.id });
    const t = tenantDb(org.id);
    ids.pubA = (await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brandA.id, code: `A${S.slice(0, 4).toUpperCase()}`, name: `A ${S}`, slug: `a-${S}` } })).id;
    ids.pubB = (await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brandB.id, code: `B${S.slice(0, 4).toUpperCase()}`, name: `B ${S}`, slug: `b-${S}` } })).id;
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await rawPrisma().user.deleteMany({ where: { id: ids.user } });
  });

  it("refuses a publication of another brand in the same organization and leaves it unchanged", async () => {
    const url = await landing({ brand: ids.brandA, publicationId: ids.pubB, kind: "weekdays", holidays: "skip", aheadWeeks: "2" });
    expect(url.searchParams.get("error")).toBe("That publication no longer exists.");
    expect(url.searchParams.get("brand")).toBe(ids.brandA);
    expect(await scheduleOf(ids.pubB)).toBeNull();
  });

  it("saves a publication of the brand picked", async () => {
    const url = await landing({ brand: ids.brandA, publicationId: ids.pubA, kind: "weekdays", holidays: "skip", aheadWeeks: "2" });
    expect(url.searchParams.get("error")).toBeNull();
    expect(url.searchParams.get("notice")).toMatch(/saved/);
    expect(await scheduleOf(ids.pubA)).toMatchObject({ issue: { kind: "weekdays", holidays: "skip" } });
  });
});
