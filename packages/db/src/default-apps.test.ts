import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { provisionOrganization } from "./provision";
import { readDefaultAppIds, readDisabledApps, saveDefaultAppIds, setAppDisabledGlobally } from "./platform-settings";
import { loadEntitlementState, entitledFromState, organizationHasModule } from "./entitlements";

const databaseUrl = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
process.env.DATABASE_URL = databaseUrl;

describe("default apps for new organizations", () => {
  const db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const suffix = randomBytes(4).toString("hex");
  const emails = [`owner-${suffix}@example.com`, `staff-${suffix}@example.com`];
  const orgIds: string[] = [];
  let actorId = "";
  let planId = "";

  beforeAll(async () => {
    actorId = (await db.user.create({ data: { email: emails[1]!, passwordHash: null } })).id;
    planId = (await db.plan.create({ data: { key: `defapps-${suffix}`, name: "Def", seatLimit: 2, monthlyPriceCents: 0 } })).id;
    await db.planModule.createMany({ data: [{ planId, moduleId: "knowledge" }, { planId, moduleId: "editorial" }] });
  });

  afterAll(async () => {
    await db.platformSetting.deleteMany({ where: { key: { in: ["default_apps", "disabled_apps"] } } });
    if (orgIds.length) await db.organization.deleteMany({ where: { id: { in: orgIds } } });
    await db.user.deleteMany({ where: { email: { in: emails } } });
    await db.plan.deleteMany({ where: { id: planId } });
    await db.$disconnect();
  });

  const create = async (slug: string, niche = "general") => {
    const created = await provisionOrganization({
      name: "Default Apps",
      slug,
      planId,
      adminEmail: emails[0]!,
      actorId,
      actorEmail: emails[1]!,
      permissionKeys: ["settings.manage"],
      catalogModuleIds: ["knowledge", "editorial", "funnels", "settings"],
      niche,
    });
    orgIds.push(created.organizationId);
    const rows = await db.organizationModule.findMany({ where: { organizationId: created.organizationId } });
    return Object.fromEntries(rows.map((row) => [row.moduleId, row.enabled]));
  };

  it("turns every plan app on when no default is saved", async () => {
    await db.platformSetting.deleteMany({ where: { key: "default_apps" } });
    expect(await readDefaultAppIds()).toBeNull();
    expect(await create(`defa-${suffix}`)).toEqual({ knowledge: true, editorial: true, settings: true });
  });

  it("starts apps outside the niche's saved default switched off, settings always on, and sets the brand niche", async () => {
    const saved = await saveDefaultAppIds({ actorId, niche: "health", moduleIds: ["knowledge", "made-up"], allowedModuleIds: ["knowledge", "editorial", "funnels"] });
    expect(saved).toEqual(["knowledge"]);
    expect(await create(`defb-${suffix}`, "health")).toEqual({ knowledge: true, editorial: false, funnels: false, settings: true });
    expect((await db.brand.findFirstOrThrow({ where: { organizationId: orgIds.at(-1) } })).niche).toBe("health");
    // Finance has no saved default yet: every plan app starts on.
    expect(await create(`defc-${suffix}`, "finance")).toEqual({ knowledge: true, editorial: true, settings: true });
    expect(await readDefaultAppIds(undefined, "finance")).toBeNull();
  });

  it("uses the General list for a niche with no list of its own, and keeps other niches' lists", async () => {
    await saveDefaultAppIds({ actorId, niche: "general", moduleIds: ["editorial"], allowedModuleIds: ["knowledge", "editorial", "funnels"] });
    expect(await readDefaultAppIds(undefined, "finance")).toEqual(["editorial"]);
    expect(await readDefaultAppIds(undefined, "health")).toEqual(["knowledge"]);
    await saveDefaultAppIds({ actorId, niche: "health", moduleIds: null, allowedModuleIds: ["knowledge"] });
    expect(await readDefaultAppIds(undefined, "health")).toEqual(["editorial"]);
  });

  it("switches an app off for every organization in the entitlement path, and back on", async () => {
    await db.platformSetting.deleteMany({ where: { key: "default_apps" } });
    await create(`defd-${suffix}`);
    const orgId = orgIds.at(-1)!;
    expect(await organizationHasModule(orgId, "knowledge")).toBe(true);
    await setAppDisabledGlobally({ actorId, moduleId: "knowledge", disabled: true, allowedModuleIds: ["knowledge", "editorial"] });
    expect(await readDisabledApps()).toEqual(["knowledge"]);
    expect(await organizationHasModule(orgId, "knowledge")).toBe(false);
    expect(entitledFromState((await loadEntitlementState(orgId))!)).toEqual(["editorial", "settings"]);
    await setAppDisabledGlobally({ actorId, moduleId: "knowledge", disabled: false, allowedModuleIds: ["knowledge", "editorial"] });
    expect(await organizationHasModule(orgId, "knowledge")).toBe(true);
    await expect(setAppDisabledGlobally({ actorId, moduleId: "made-up", disabled: true, allowedModuleIds: ["knowledge"] })).rejects.toThrow(/Unknown app/);
  });
});
