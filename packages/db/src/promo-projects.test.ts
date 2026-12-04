import { randomBytes } from "node:crypto";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";

const databaseUrl = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
process.env.DATABASE_URL = databaseUrl;

const NEW_TABLES = [
  "promo_project_stages",
  "promo_projects",
  "promo_project_people",
  "promo_project_activity",
  "promo_drafts",
  "copy_ideas",
  "copy_platforms",
  "copy_platform_gurus",
];

/**
 * Migration 20261204150000_promo_projects_copy_tools: promo projects, draft copy, Big Ideas and copy platforms.
 * Checks the default stages, the one-record rules the constraints enforce, and tenant isolation on every new table.
 */
describe("promo projects and copy tools tables", () => {
  const db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const suffix = randomBytes(4).toString("hex");
  const ids = { plan: "", org: "", other: "", brand: "", brand2: "", otherBrand: "", user: "", publisher: "", publication: "", guru: "" };

  const stages = (organizationId: string) => db.promoProjectStage.findMany({ where: { organizationId }, orderBy: { sortOrder: "asc" } });
  const seed = async (organizationId: string) =>
    (await db.$queryRaw<{ n: number }[]>`SELECT public.promo_project_stages_seed(${organizationId}::uuid) AS n`)[0]!.n;
  const promo = (brandId: string, organizationId: string, data: Record<string, unknown> = {}) =>
    db.promo.create({ data: { organizationId, brandId, title: `P ${randomBytes(3).toString("hex")}`, ...data } });

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("..", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    ids.plan = (await db.plan.create({ data: { key: `ppj-${suffix}`, name: "PPJ", seatLimit: 5, monthlyPriceCents: 0 } })).id;
    ids.org = (await db.organization.create({ data: { name: `PPJ ${suffix}`, slug: `ppj-${suffix}`, planId: ids.plan, seatLimit: 5 } })).id;
    ids.other = (await db.organization.create({ data: { name: `PPJ other ${suffix}`, slug: `ppjo-${suffix}`, planId: ids.plan, seatLimit: 5 } })).id;
    ids.brand = (await db.brand.create({ data: { organizationId: ids.org, name: "B1", slug: `b1-${suffix}`, niche: "finance" } })).id;
    ids.brand2 = (await db.brand.create({ data: { organizationId: ids.org, name: "B2", slug: `b2-${suffix}`, niche: "finance" } })).id;
    ids.otherBrand = (await db.brand.create({ data: { organizationId: ids.other, name: "O", slug: `o-${suffix}`, niche: "finance" } })).id;
    ids.user = (await db.user.create({ data: { email: `ppj-${suffix}@example.com`, name: "Writer" } })).id;
    ids.publisher = (await db.ispyPublisher.create({ data: { name: `Pub ${suffix}` } })).id;
    ids.publication = (await db.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Publication ${suffix}`, code: `X${suffix.toUpperCase()}` } })).id;
    ids.guru = (await db.ispyGuru.create({ data: { name: `Guru ${suffix}` } })).id;
    // Organizations created after the migration get their stages from the seed function (provisionOrganization calls it).
    await seed(ids.org);
    await seed(ids.other);
  });

  afterAll(async () => {
    await db.organization.deleteMany({ where: { id: { in: [ids.org, ids.other].filter(Boolean) } } });
    if (ids.guru) await db.ispyGuru.deleteMany({ where: { id: ids.guru } });
    if (ids.publisher) await db.ispyPublisher.deleteMany({ where: { id: ids.publisher } });
    if (ids.user) await db.user.deleteMany({ where: { id: ids.user } });
    await db.plan.deleteMany({ where: { id: ids.plan } });
    await db.$disconnect();
  });

  it("seeds MTARIX's stages once, with one launch stage and CUB opening the copy", async () => {
    const rows = await stages(ids.org);
    expect(rows.map((s) => s.name)).toEqual(["Idea", "Committed", "Copy platform", "Writing", "CUB", "Legal", "Production", "Complete", "Tabled", "Cancelled"]);
    expect(rows.filter((s) => s.isLaunch).map((s) => s.name)).toEqual(["Complete"]);
    expect(rows.filter((s) => s.opensCopy).map((s) => s.name)).toEqual(["CUB"]);
    expect(rows.filter((s) => s.isClosed).map((s) => s.name).sort()).toEqual(["Cancelled", "Complete", "Tabled"]);
    // An organization that already has stages keeps its own list.
    await db.promoProjectStage.update({ where: { id: rows[0]!.id }, data: { name: "Spark" } });
    expect(await seed(ids.org)).toBe(0);
    expect((await stages(ids.org))[0]!.name).toBe("Spark");
    // Only one launch stage per organization.
    await expect(db.promoProjectStage.update({ where: { id: rows[1]!.id }, data: { isLaunch: true } })).rejects.toThrow();
  });

  it("keeps existing promos live and a draft promo visible to its own organization only", async () => {
    const live = await promo(ids.brand, ids.org);
    expect(live.lifecycle).toBe("live");
    expect(live.visibility).toBeNull();
    await expect(promo(ids.brand, ids.org, { lifecycle: "draft" })).rejects.toThrow();
    await expect(promo(ids.brand, ids.org, { lifecycle: "draft", visibility: "all", visibilitySource: "draft" })).rejects.toThrow();
    await expect(promo(ids.brand, ids.org, { lifecycle: "paused" })).rejects.toThrow();
    const draft = await promo(ids.brand, ids.org, { lifecycle: "draft", visibility: "organization", visibilitySource: "draft" });
    // A launched promo can never keep the draft visibility.
    await expect(db.promo.update({ where: { id: draft.id }, data: { lifecycle: "live" } })).rejects.toThrow();
    // Launch: back to the default visibility.
    const launched = await db.promo.update({ where: { id: draft.id }, data: { lifecycle: "live", visibility: null, visibilitySource: "default" } });
    expect(launched.lifecycle).toBe("live");
  });

  it("a project always has its promo's brand and organization and is removed with its promo", async () => {
    const [stage] = await stages(ids.org);
    const [otherStage] = await stages(ids.other);
    const elsewhere = await promo(ids.otherBrand, ids.other, { lifecycle: "draft", visibility: "organization", visibilitySource: "draft" });
    // Another organization's promo, or another organization's stage, cannot be linked by id.
    await expect(db.promoProject.create({ data: { organizationId: ids.org, brandId: ids.otherBrand, promoId: elsewhere.id, stageId: stage!.id } })).rejects.toThrow();
    const mine = await promo(ids.brand, ids.org, { lifecycle: "draft", visibility: "organization", visibilitySource: "draft" });
    await expect(db.promoProject.create({ data: { organizationId: ids.org, brandId: ids.brand, promoId: mine.id, stageId: otherStage!.id } })).rejects.toThrow();
    const p = await promo(ids.brand, ids.org, { lifecycle: "draft", visibility: "organization", visibilitySource: "draft" });
    await expect(db.promoProject.create({ data: { organizationId: ids.org, brandId: ids.brand2, promoId: p.id, stageId: stage!.id } })).rejects.toThrow();
    const project = await db.promoProject.create({ data: { organizationId: ids.org, brandId: ids.brand, promoId: p.id, stageId: stage!.id, ownerId: ids.user } });
    // Moving the promo to another brand moves its project with it.
    await db.promo.update({ where: { id: p.id }, data: { brandId: ids.brand2 } });
    expect((await db.promoProject.findUniqueOrThrow({ where: { id: project.id } })).brandId).toBe(ids.brand2);
    // A stage in use cannot be deleted.
    await expect(db.promoProjectStage.delete({ where: { id: stage!.id } })).rejects.toThrow();
    await db.promoProjectPerson.create({ data: { organizationId: ids.org, projectId: project.id, userId: ids.user, role: "copywriter" } });
    await expect(db.promoProjectPerson.create({ data: { organizationId: ids.org, projectId: project.id, userId: ids.user, role: "owner" } })).rejects.toThrow();
    await db.promoDraft.create({ data: { organizationId: ids.org, projectId: project.id, versionNo: 1, label: "Draft 1", source: "pasted", text: "Dear reader" } });
    await expect(db.promoDraft.create({ data: { organizationId: ids.org, projectId: project.id, versionNo: 1, label: "Again", source: "pasted", text: "x" } })).rejects.toThrow();
    // A child row cannot claim another organization.
    await expect(db.promoDraft.create({ data: { organizationId: ids.other, projectId: project.id, versionNo: 2, label: "Other", source: "pasted", text: "x" } })).rejects.toThrow();
    await db.promo.delete({ where: { id: p.id } });
    expect(await db.promoProject.count({ where: { id: project.id } })).toBe(0);
    expect(await db.promoDraft.count({ where: { projectId: project.id } })).toBe(0);
  });

  it("ideas are about a paragraph; a platform with a project holds no title or publication of its own", async () => {
    const o = { organizationId: ids.org, brandId: ids.brand };
    const idea = await db.copyIdea.create({ data: { ...o, ownerId: ids.user, title: "Life cycle of stocks", body: "One paragraph.", publicationId: ids.publication } });
    await expect(db.copyIdea.create({ data: { ...o, ownerId: ids.user, title: "Too long", body: "x".repeat(2001) } })).rejects.toThrow();
    await expect(db.copyIdea.update({ where: { id: idea.id }, data: { status: "platform" } })).rejects.toThrow();

    const platform = await db.copyPlatform.create({
      data: { ...o, authorId: ids.user, ideaId: idea.id, workingTitle: "Pinnacle", publicationId: ids.publication, sections: { big_idea: "…" }, gurus: { create: { organizationId: ids.org, guruId: ids.guru } } },
    });
    // Sending needs a version number and a send time.
    await expect(db.copyPlatform.update({ where: { id: platform.id }, data: { status: "sent", sentAt: new Date() } })).rejects.toThrow();

    const [stage] = await stages(ids.org);
    const p = await promo(ids.brand, ids.org, { lifecycle: "draft", visibility: "organization", visibilitySource: "draft", publicationRefId: ids.publication });
    const project = await db.promoProject.create({ data: { ...o, promoId: p.id, stageId: stage!.id } });
    // The title and publication must move to the promo: a platform with a project cannot keep them.
    await expect(db.copyPlatform.update({ where: { id: platform.id }, data: { projectId: project.id, versionNo: 1, status: "sent", sentAt: new Date() } })).rejects.toThrow();
    const sent = await db.copyPlatform.update({
      where: { id: platform.id },
      data: { projectId: project.id, versionNo: 1, status: "sent", sentAt: new Date(), workingTitle: null, publicationId: null },
    });
    expect(sent.status).toBe("sent");
    await expect(db.copyPlatform.create({ data: { ...o, projectId: project.id, versionNo: 1 } })).rejects.toThrow();
    await db.copyPlatform.create({ data: { ...o, projectId: project.id, versionNo: 2 } });

    // A sent platform follows its project's brand.
    await db.promo.update({ where: { id: p.id }, data: { brandId: ids.brand2 } });
    expect((await db.copyPlatform.findUniqueOrThrow({ where: { id: platform.id } })).brandId).toBe(ids.brand2);
    await db.promo.update({ where: { id: p.id }, data: { brandId: ids.brand } });
    const research = await db.researchProject.create({ data: { ...o, ownerId: ids.user, name: "Fry research", ideaId: idea.id, promoProjectId: project.id } });
    await expect(
      db.researchProject.create({ data: { organizationId: ids.other, brandId: ids.otherBrand, ownerId: ids.user, name: "Elsewhere", promoProjectId: project.id } }),
    ).rejects.toThrow();
    await db.copyIdea.delete({ where: { id: idea.id } });
    expect((await db.researchProject.findUniqueOrThrow({ where: { id: research.id } })).ideaId).toBeNull();
    expect((await db.copyPlatform.findUniqueOrThrow({ where: { id: platform.id } })).ideaId).toBeNull();
    // Removing the promo removes the project; its platforms stay, without the project.
    await db.promo.delete({ where: { id: p.id } });
    const kept = await db.copyPlatform.findUniqueOrThrow({ where: { id: platform.id } });
    expect(kept.projectId).toBeNull();
    expect(kept.organizationId).toBe(ids.org);
    expect((await db.researchProject.findUniqueOrThrow({ where: { id: research.id } })).promoProjectId).toBeNull();
  });

  it("gives existing Admin roles the View promo drafts permission", () => {
    const sql = readFileSync(new URL("../prisma/schema/migrations/20261204150000_promo_projects_copy_tools/migration.sql", import.meta.url), "utf8");
    expect(sql).toMatch(/INSERT INTO platform_role_template_grants[\s\S]*'editorial\.drafts\.view_all'[\s\S]*WHERE slug = 'admin'/);
    expect(sql).toMatch(/INSERT INTO role_permissions[\s\S]*'editorial\.drafts\.view_all'[\s\S]*FROM roles WHERE slug = 'admin'/);
  });

  it("every new table is isolated by organization for a non-superuser role", async () => {
    const role = `ppj_${suffix}`;
    await db.$executeRawUnsafe(`CREATE ROLE ${role} NOLOGIN NOSUPERUSER NOBYPASSRLS`);
    try {
      await db.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${role}`);
      await db.$executeRawUnsafe(`GRANT SELECT ON ${NEW_TABLES.join(", ")} TO ${role}`);
      await db.$executeRawUnsafe(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO ${role}`);
      await db.copyIdea.create({ data: { organizationId: ids.other, brandId: ids.otherBrand, ownerId: ids.user, title: "Other org idea" } });
      const visible = (organizationId: string) =>
        db.$transaction(async (tx) => {
          await tx.$executeRawUnsafe(`SET LOCAL ROLE ${role}`);
          await tx.$executeRaw`SELECT set_config('app.current_org_id', ${organizationId}, true)`;
          const out: Record<string, string[]> = {};
          for (const table of NEW_TABLES) {
            const rows = await tx.$queryRawUnsafe<{ org: string }[]>(`SELECT DISTINCT organization_id::text AS org FROM ${table}`);
            out[table] = rows.map((r) => r.org);
          }
          return out;
        });
      for (const [table, orgs] of Object.entries(await visible(ids.org))) {
        expect(orgs.every((org) => org === ids.org), table).toBe(true);
      }
      const other = await visible(ids.other);
      expect(other.copy_ideas).toEqual([ids.other]);
      expect(other.promo_project_stages).toEqual([ids.other]);
    } finally {
      await db.$executeRawUnsafe(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${role}`);
      await db.$executeRawUnsafe(`REVOKE ALL ON SCHEMA public FROM ${role}`);
      await db.$executeRawUnsafe(`REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM ${role}`);
      await db.$executeRawUnsafe(`DROP ROLE ${role}`);
    }
  });
});
