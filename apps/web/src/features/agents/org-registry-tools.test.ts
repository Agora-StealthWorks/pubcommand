import { execSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";
import type { AccessSubject } from "@pubcommand/core";
import type { AgentContext } from "./context";
import { toolOffered } from "./tools";

// Outside a request: work scheduled for after the response is dropped (Brain notes, websites).
vi.mock("next/server", () => ({ after: () => undefined }));

const { ORG_REGISTRY_TOOLS, resolveBrand, FOREIGN } = await import("./org-registry-tools");
const { PUBLICATION_TOOLS } = await import("./publication-tools");
const { ispyDb } = await import("../ispy/db");
const { clearRegistryCache } = await import("../promo-model/registry-links");

/**
 * Organization agents and the Publications registry, against the local database: an organization agent sees, creates
 * and changes only its own organization's registry publications and lists (never another organization's, a
 * competitor's or an unlinked one), a new publication goes under its own publisher, nothing can be deleted or merged,
 * Pub Size shows only its own pub codes, and the Publication Setup tools stay inside the organization. Creates
 * everything it needs (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const S = randomBytes(4).toString("hex").toUpperCase();
const db = rawPrisma();
const ids = { plan: "", orgA: "", orgB: "", brandA: "", brandB: "", pubrA: "", pubrB: "", pubrC: "", pubA: "", pubB: "", pubC: "", listB: "", recordB: "", agentUser: "" };
const CODE = { a: `OA${S}`, b: `OB${S}`, c: `OC${S}` };
const DAY = new Date("2099-06-01T00:00:00.000Z");
const WEEK_AGO = new Date("2099-05-25T00:00:00.000Z");

const tool = (name: string) => [...ORG_REGISTRY_TOOLS, ...PUBLICATION_TOOLS].find((t) => t.name === name)!;

function subject(orgId: string, permissions: string[], membershipBrandId: string | null = null): AccessSubject {
  return {
    userId: ids.agentUser,
    organizationId: orgId,
    roleId: "role",
    membershipBrandId,
    membershipWorkspaceId: null,
    grants: permissions.map((permission) => ({ permission, effect: "allow" as const, brandId: null, workspaceId: null, roleId: "role" })),
    exclusions: [],
    entitledModuleIds: ["pubsetup", "performance"],
    permissionModules: { "pubsetup.manage": "pubsetup", "performance.read": "performance" },
  };
}

const orgCtx = (permissions = ["pubsetup.manage", "performance.read"]) =>
  ({
    scope: "organization",
    level: "custom", effects: ["read", "write", "delete", "admin"], allowAdminActions: false,
    organization: { id: ids.orgA, slug: `ora-${S.toLowerCase()}`, name: `Org A ${S}` },
    agent: { id: "agent-a", name: "Org A agent", platform: "claude", userId: ids.agentUser, ownerUserId: ids.agentUser },
    subject: subject(ids.orgA, permissions),
    brands: [{ id: ids.brandA, name: `Brand A ${S}`, slug: `ora-${S.toLowerCase()}` }],
  }) as unknown as AgentContext;

const platformCtx = { scope: "platform", level: "platform_viewer", effects: ["read"], allowAdminActions: false, brands: [], organization: { id: "c", slug: "pubcommand-console", name: "Console" }, agent: { id: "p", name: "Platform", platform: "claude", userId: "u", ownerUserId: "u" } } as unknown as AgentContext;

const run = async (name: string, args: Record<string, unknown>, ctx: AgentContext = orgCtx()) => (await tool(name).run(ctx, args)).data as Record<string, unknown>;

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `orr-${S}`, name: "Org registry tools test", seatLimit: 5, monthlyPriceCents: 0 } });
  const orgA = await db.organization.create({ data: { name: `Org A ${S}`, slug: `ora-${S.toLowerCase()}`, planId: plan.id, seatLimit: 5 } });
  const orgB = await db.organization.create({ data: { name: `Org B ${S}`, slug: `orb-${S.toLowerCase()}`, planId: plan.id, seatLimit: 5 } });
  const brandA = await db.brand.create({ data: { organizationId: orgA.id, name: `Brand A ${S}`, slug: `ora-${S.toLowerCase()}`, niche: "finance" } });
  const brandB = await db.brand.create({ data: { organizationId: orgB.id, name: `Brand B ${S}`, slug: `orb-${S.toLowerCase()}`, niche: "finance" } });
  Object.assign(ids, { plan: plan.id, orgA: orgA.id, orgB: orgB.id, brandA: brandA.id, brandB: brandB.id, agentUser: randomUUID() });
  ids.recordB = (await tenantDb(orgB.id).calendarPublication.create({ data: { organizationId: orgB.id, brandId: brandB.id, code: CODE.b, name: `Bravo Letter ${S}` } })).id;
  await ispyDb(async (tx) => {
    ids.pubrA = (await tx.ispyPublisher.create({ data: { name: `Alpha Publishing ${S}`, type: "INTERNAL", linkedOrganizationId: orgA.id } })).id;
    ids.pubrB = (await tx.ispyPublisher.create({ data: { name: `Bravo Publishing ${S}`, type: "INTERNAL", linkedOrganizationId: orgB.id } })).id;
    ids.pubrC = (await tx.ispyPublisher.create({ data: { name: `Competitor Publishing ${S}`, type: "COMPETITOR" } })).id;
    ids.pubA = (await tx.ispyPublication.create({ data: { publisherId: ids.pubrA, name: `Alpha Letter ${S}`, aliases: [`AL ${S}`], code: CODE.a, funnel: "front_end" } })).id;
    ids.pubB = (await tx.ispyPublication.create({ data: { publisherId: ids.pubrB, name: `Bravo Letter ${S}`, code: CODE.b, linkedCalendarPublicationId: ids.recordB, linkedOrganizationId: orgB.id, linkedBrandId: brandB.id } })).id;
    ids.pubC = (await tx.ispyPublication.create({ data: { publisherId: ids.pubrC, name: `Charlie Letter ${S}`, code: CODE.c } })).id;
    ids.listB = (await tx.ispyList.create({ data: { publisherId: ids.pubrB, publicationId: ids.pubB, name: `Bravo Editorial ${S}` } })).id;
  });
  await platformTx(async (tx) => {
    await tx.pubSizeSnapshot.createMany({
      data: [
        { snapDate: DAY, itemCode: CODE.a, size: 1100 },
        { snapDate: WEEK_AGO, itemCode: CODE.a, size: 1000 },
        { snapDate: DAY, itemCode: CODE.b, size: 5000 },
        { snapDate: DAY, itemCode: CODE.c, size: 9000 },
      ],
    });
  });
  clearRegistryCache();
});

afterAll(async () => {
  await platformTx((tx) => tx.pubSizeSnapshot.deleteMany({ where: { itemCode: { in: Object.values(CODE) } } }));
  await ispyDb(async (tx) => {
    await tx.ispyList.deleteMany({ where: { publisherId: { in: [ids.pubrA, ids.pubrB, ids.pubrC] } } });
    await tx.ispyPublication.deleteMany({ where: { publisherId: { in: [ids.pubrA, ids.pubrB, ids.pubrC] } } });
    await tx.ispyBrand.deleteMany({ where: { publisherId: { in: [ids.pubrA, ids.pubrB, ids.pubrC] } } });
    await tx.ispyPublisher.deleteMany({ where: { id: { in: [ids.pubrA, ids.pubrB, ids.pubrC] } } });
  });
  await db.organization.deleteMany({ where: { id: { in: [ids.orgA, ids.orgB] } } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
  clearRegistryCache();
});

describe("organization agents and the Publications registry", () => {
  it("works out a publication's brand, and never claims another organization's", () => {
    expect(resolveBrand({ linkedBrandId: "b1", registryBrandLinkedBrandId: null, publisherLinkedBrandId: null }, ["b1", "b2"])).toBe("b1");
    expect(resolveBrand({ linkedBrandId: null, registryBrandLinkedBrandId: "b2", publisherLinkedBrandId: "b1" }, ["b1", "b2"])).toBe("b2");
    expect(resolveBrand({ linkedBrandId: "other", registryBrandLinkedBrandId: null, publisherLinkedBrandId: null }, ["b1"])).toBe(FOREIGN);
    expect(resolveBrand({ linkedBrandId: null, registryBrandLinkedBrandId: null, publisherLinkedBrandId: null }, ["b1"])).toBe("b1");
    expect(resolveBrand({ linkedBrandId: null, registryBrandLinkedBrandId: null, publisherLinkedBrandId: null }, ["b1", "b2"])).toBeNull();
  });

  it("is only for organization agents with Publication Setup admin rights, and has no delete or merge tool", () => {
    const names = ORG_REGISTRY_TOOLS.map((t) => t.name);
    expect(names.filter((n) => /delete|remove|merge|archive/.test(n))).toEqual([]);
    expect(toolOffered(orgCtx(), tool("list_registry_publications"))).toBe(true);
    expect(toolOffered(orgCtx(["performance.read"]), tool("create_registry_publication"))).toBe(false);
    expect(toolOffered(platformCtx, tool("update_registry_publication"))).toBe(false);
    expect(toolOffered(orgCtx(["pubsetup.manage"]), tool("pub_sizes"))).toBe(false);
    expect(toolOffered(orgCtx(["performance.read"]), tool("pub_sizes"))).toBe(true);
    expect(toolOffered(platformCtx, tool("pub_sizes"))).toBe(true);
  });

  it("lists and reads only its own organization's publications", async () => {
    const list = (await run("list_registry_publications", {})).publications as { id: string; brand: string | null }[];
    expect(list.map((p) => p.id)).toEqual([ids.pubA]);
    expect(list[0]!.brand).toBe(`Brand A ${S}`);
    expect(await run("get_registry_publication", { publication: `al ${S}` })).toMatchObject({ id: ids.pubA, pub_code: CODE.a });
    await expect(run("get_registry_publication", { publication: ids.pubB })).rejects.toThrow(/not one of your organization's publications/);
    await expect(run("get_registry_publication", { publication: ids.pubC })).rejects.toThrow(/not one of your organization's publications/);
    await expect(run("get_registry_publication", { publication: CODE.b })).rejects.toThrow(/No publication/);
  });

  it("cannot change another organization's (or a competitor's) publication or list, nor delete, merge or move", async () => {
    await expect(run("update_registry_publication", { publication: ids.pubB, name: "Hijacked" })).rejects.toThrow(/not one of your organization's publications/);
    await expect(run("update_registry_publication", { publication: ids.pubC, pub_code: "ZZZ" })).rejects.toThrow(/not one of your organization's publications/);
    await expect(run("update_registry_list", { list_id: ids.listB, name: "Hijacked" })).rejects.toThrow(/not under one of your organization's publications/);
    await expect(run("create_registry_list", { publication: ids.pubB, name: "Sneaky" })).rejects.toThrow(/not one of your organization's publications/);
    await expect(run("update_registry_publication", { publication: ids.pubA, deleted: true })).rejects.toThrow(/not available to organization agents/);
    await expect(run("update_registry_publication", { publication: ids.pubA, merge_into: ids.pubB })).rejects.toThrow(/not available to organization agents/);
    await expect(run("update_registry_publication", { publication: ids.pubA, publisher_id: ids.pubrB })).rejects.toThrow(/not available to organization agents/);
    await expect(run("list_registry_publications", { organization: `orb-${S.toLowerCase()}` })).rejects.toThrow(/only for platform agents/);
    const [b, c] = await ispyDb((tx) => Promise.all([tx.ispyPublication.findUniqueOrThrow({ where: { id: ids.pubB } }), tx.ispyPublication.findUniqueOrThrow({ where: { id: ids.pubC } })]));
    expect([b.name, b.deletedAt, c.code]).toEqual([`Bravo Letter ${S}`, null, CODE.c]);
    expect((await ispyDb((tx) => tx.ispyList.findUniqueOrThrow({ where: { id: ids.listB } }))).name).toBe(`Bravo Editorial ${S}`);
  });

  it("creates under its own publisher, refuses duplicates and taken pub codes, and audits on the organization", async () => {
    await expect(run("create_registry_publication", { name: `alpha letter ${S}` })).rejects.toThrow(/already exists/);
    await expect(run("create_registry_publication", { name: `Delta Letter ${S}`, pub_code: CODE.a.toLowerCase() })).rejects.toThrow(/already has the pub code/);
    await expect(run("create_registry_publication", { name: `Delta Letter ${S}`, brand: ids.brandB })).rejects.toThrow(/No brand/);
    const made = await run("create_registry_publication", { name: `Delta Letter ${S}`, pub_code: `od${S}`, funnel: "back_end" });
    const row = await ispyDb((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id: made.id as string }, select: { publisherId: true, code: true, funnel: true } }));
    expect(row).toEqual({ publisherId: ids.pubrA, code: `OD${S}`, funnel: "back_end" });
    // The publication type comes from the site-wide list: Pro by key or name; unknown types are refused.
    await run("update_registry_publication", { publication: made.id, funnel: "pro" });
    expect((await ispyDb((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id: made.id as string }, select: { funnel: true } }))).funnel).toBe("pro");
    await run("update_registry_publication", { publication: made.id, funnel: "Back-end" });
    expect((await ispyDb((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id: made.id as string }, select: { funnel: true } }))).funnel).toBe("back_end");
    await expect(run("update_registry_publication", { publication: made.id, funnel: "mid tier" })).rejects.toThrow(/is not a publication type/);
    const audit = await tenantDb(ids.orgA).auditLog.findFirst({ where: { action: "ispy.publication.created", targetId: made.id as string } });
    expect(audit).toMatchObject({ targetType: "ispy_publication", actorId: ids.agentUser });
    const list = (await run("list_registry_publications", {})).publications as { id: string }[];
    expect(new Set(list.map((p) => p.id))).toEqual(new Set([ids.pubA, made.id]));
  });

  it("updates its own publication (old name kept as an alias) and adds and edits its lists", async () => {
    await expect(run("update_registry_publication", { publication: ids.pubA, name: `Delta Letter ${S}` })).rejects.toThrow(/already goes by/);
    const out = await run("update_registry_publication", { publication: CODE.a, name: `Alpha Income Letter ${S}`, funnel: "" });
    expect(out.id).toBe(ids.pubA);
    const pub = await ispyDb((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id: ids.pubA } }));
    expect(pub).toMatchObject({ name: `Alpha Income Letter ${S}`, code: CODE.a, funnel: null });
    expect(new Set(pub.aliases)).toEqual(new Set([`AL ${S}`, `Alpha Letter ${S}`]));
    const audit = await tenantDb(ids.orgA).auditLog.findFirst({ where: { action: "ispy.publication.updated", targetId: ids.pubA } });
    expect(audit?.targetType).toBe("ispy_publication");

    const list = await run("create_registry_list", { publication: ids.pubA, name: `Alpha Editorial ${S}`, synonyms: [`AE ${S}`] });
    await expect(run("create_registry_list", { publication: ids.pubA, name: `ae ${S}` })).rejects.toThrow(/already exists/);
    await run("update_registry_list", { list_id: list.id, category: "PAID_EDITORIAL" });
    const saved = await ispyDb((tx) => tx.ispyList.findUniqueOrThrow({ where: { id: list.id as string } }));
    expect(saved).toMatchObject({ publisherId: ids.pubrA, publicationId: ids.pubA, name: `Alpha Editorial ${S}`, category: "PAID_EDITORIAL", synonyms: [`AE ${S}`] });
    expect(await tenantDb(ids.orgA).auditLog.count({ where: { targetType: "ispy_list", targetId: list.id as string } })).toBe(2);
  });

  it("Pub Size: an organization agent sees only its own pub codes; platform agents see all or one organization's", async () => {
    const mine = await run("pub_sizes", {});
    const rows = mine.rows as { pub_code: string; list_size: number; growth: { d7: unknown } }[];
    expect(mine.date).toBe("2099-06-01");
    expect(rows.map((r) => r.pub_code)).toEqual([CODE.a]);
    expect(rows[0]).toMatchObject({ list_size: 1100, growth: { d7: { change: 100, pct: 10 } } });
    await expect(run("pub_sizes", { pub_code: CODE.b })).rejects.toThrow(/not a pub code of/);
    await expect(run("pub_sizes", { organization: `orb-${S.toLowerCase()}` })).rejects.toThrow(/only for platform agents/);

    const all = ((await run("pub_sizes", { limit: 100 }, platformCtx)).rows as { pub_code: string }[]).map((r) => r.pub_code);
    expect(all).toEqual(expect.arrayContaining([CODE.a, CODE.b, CODE.c]));
    const orgB = (await run("pub_sizes", { organization: `orb-${S.toLowerCase()}` }, platformCtx)).rows as { pub_code: string }[];
    expect(orgB.map((r) => r.pub_code)).toEqual([CODE.b]);
  });

  it("never reads or claims another organization's pub code", async () => {
    // Taking another organization's pub code is refused on create and update.
    await expect(run("create_registry_publication", { name: `Echo Letter ${S}`, pub_code: CODE.b })).rejects.toThrow(/outside your organization/);
    await expect(run("update_registry_publication", { publication: ids.pubA, pub_code: CODE.b.toLowerCase() })).rejects.toThrow(/outside your organization/);
    // Even if one of its publications had that code (written outside the tools), the size stays the other publisher's.
    const copy = await ispyDb((tx) => tx.ispyPublication.create({ data: { publisherId: ids.pubrA, name: `Copycat ${S}`, code: CODE.b }, select: { id: true } }));
    try {
      const rows = (await run("pub_sizes", { limit: 100 })).rows as { pub_code: string }[];
      expect(rows.map((r) => r.pub_code)).not.toContain(CODE.b);
    } finally {
      await ispyDb((tx) => tx.ispyPublication.delete({ where: { id: copy.id } }));
    }
  });

  it("the Publication Setup tools stay inside the agent's own organization", async () => {
    await expect(run("get_publication", { publication: ids.recordB })).rejects.toThrow(/No publication/);
    await expect(run("get_publication", { publication: CODE.b })).rejects.toThrow(/No publication/);
    await expect(run("update_publication", { publication: ids.recordB, fields: { name: "Hijacked" } })).rejects.toThrow(/No publication/);
    await expect(run("list_publications", { brand: ids.brandB })).rejects.toThrow(/No brand/);
    await expect(run("list_publications", { organization: `orb-${S.toLowerCase()}` })).rejects.toThrow(/only for platform agents/);
    const list = (await run("list_publications", {})).publications as { id: string }[];
    expect(list.map((p) => p.id)).not.toContain(ids.recordB);
    expect((await tenantDb(ids.orgB).calendarPublication.findUniqueOrThrow({ where: { id: ids.recordB } })).name).toBe(`Bravo Letter ${S}`);
  });
});
