import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rawPrisma, tenantDb } from "@pubcommand/db";

vi.mock("server-only", () => ({}));
// Calendar sync runs after the response (next/server after), which has no request here.
vi.mock("../calendar/sync/soon", () => ({ syncCalendarsSoon: () => undefined }));

/**
 * Research links and the owner-only rule against the local database: research linked to a Big Idea with no live promo
 * project is seen only by the idea's owner (and a platform super admin) in every reader (list and its search, the
 * project page and exports, the public link, the Brain, Usage); linking checks who may link what; a promo project
 * taken off the Calendar leaves its research with the idea link (owner-only again). Creates its own organization.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const ids = { org: "", plan: "", brand: "", role: "", owner: "", admin: "", mate: "", idea: "", otherIdea: "", sealed: "", open: "", promoProject: "", promo: "" };
const users: string[] = [];

type Who = "owner" | "admin" | "mate" | "super";

function viewer(who: Who, extra: Partial<{ canCalendar: boolean }> = {}) {
  const userId = who === "owner" ? ids.owner : who === "admin" ? ids.admin : who === "mate" ? ids.mate : "00000000-0000-4000-8000-0000000000aa";
  return {
    organizationId: ids.org,
    brandId: ids.brand,
    brand: { id: ids.brand, name: "Links Brand", niche: null, audience: null, complianceNotes: null },
    userId,
    actorId: userId,
    email: `${who}-${suffix}@example.com`,
    isAdmin: who === "admin",
    canWrite: true,
    isSuperAdmin: who === "super",
    canCalendar: extra.canCalendar ?? true,
    canIdeas: true,
    origin: "https://links.example.com",
  };
}

describe("research links and the owner-only rule", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `rl-${suffix}`, name: "Research links test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `RL ${suffix}`, slug: `rl-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Links Brand", slug: `rl-${suffix}` } });
    const role = await db.role.create({ data: { organizationId: org.id, slug: `rl-${suffix}`, name: "Tester" } });
    Object.assign(ids, { org: org.id, plan: plan.id, brand: brand.id, role: role.id });
    for (const who of ["owner", "admin", "mate"] as const) {
      const user = await db.user.create({ data: { email: `${who}-${suffix}@example.com`, name: who } });
      users.push(user.id);
      ids[who] = user.id;
      await db.membership.create({ data: { organizationId: org.id, userId: user.id, roleId: role.id } });
    }
    await db.$queryRaw`SELECT public.promo_project_stages_seed(${org.id}::uuid)`;
    const t = tenantDb(org.id);
    ids.idea = (await t.copyIdea.create({ data: { organizationId: org.id, brandId: brand.id, ownerId: ids.owner, title: "Secret idea", body: "SECRET IDEA TEXT" } })).id;
    ids.otherIdea = (await t.copyIdea.create({ data: { organizationId: org.id, brandId: brand.id, ownerId: ids.mate, title: "Mate idea" } })).id;
    // Owner-only research, shared with the teammate and with a public link and Brain sharing on: none of it may apply.
    ids.sealed = (await t.researchProject.create({
      data: { organizationId: org.id, brandId: brand.id, ownerId: ids.owner, name: "Sealed research", description: "SECRET RESEARCH", ideaId: ids.idea, publicToken: "s".repeat(32), publicEnabled: true, shareWithBrain: true },
    })).id;
    await t.researchShare.create({ data: { organizationId: org.id, projectId: ids.sealed, email: `mate-${suffix}@example.com`, permission: "edit" } });
    ids.open = (await t.researchProject.create({ data: { organizationId: org.id, brandId: brand.id, ownerId: ids.owner, name: "Open research" } })).id;
    const stage = await t.promoProjectStage.findFirst({ where: { brandId: null, isClosed: false }, orderBy: { sortOrder: "asc" }, select: { id: true } });
    ids.promo = (await t.promo.create({ data: { organizationId: org.id, brandId: brand.id, title: "Linked promo", lifecycle: "draft", visibility: "organization", visibilitySource: "draft" } })).id;
    ids.promoProject = (await t.promoProject.create({ data: { organizationId: org.id, brandId: brand.id, promoId: ids.promo, stageId: stage!.id, ownerId: ids.owner } })).id;
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await rawPrisma().user.deleteMany({ where: { id: { in: users } } });
  });

  const listed = async (who: Who, q = "") => (await (await import("./data")).listProjects(viewer(who), q)).map((p) => p.id);
  const opens = async (who: Who, id: string, extra?: Partial<{ canCalendar: boolean }>) => Boolean(await (await import("./visibility")).findVisibleProject(viewer(who, extra), id));

  it("shows owner-only research to the idea's owner and a super admin only", async () => {
    expect(await listed("owner")).toContain(ids.sealed);
    expect(await listed("owner", "Sealed")).toContain(ids.sealed);
    for (const who of ["admin", "mate"] as const) {
      expect(await listed(who)).not.toContain(ids.sealed);
      expect(await listed(who, "SECRET")).not.toContain(ids.sealed);
      expect(await opens(who, ids.sealed)).toBe(false);
    }
    expect(await opens("owner", ids.sealed)).toBe(true);
    expect(await opens("super", ids.sealed)).toBe(true);
    // Admins still see ordinary private research.
    expect(await opens("admin", ids.open)).toBe(true);
    expect(await opens("mate", ids.open)).toBe(false);
  });

  it("gives owner-only research no public page, no Brain note and no Usage snapshot", async () => {
    const { projectByPublicToken } = await import("./data");
    expect(await projectByPublicToken(ids.org, "s".repeat(32))).toBeNull();

    const { refreshBrainNote, brainSourceRef } = await import("./server");
    const t = tenantDb(ids.org);
    await t.knowledgePage.create({ data: { organizationId: ids.org, brandId: ids.brand, title: "Old note", slug: `old-${suffix}`, body: "old", sourceRef: brainSourceRef(ids.sealed), source: "research-extractor" } });
    await refreshBrainNote({ organizationId: ids.org, projectId: ids.sealed, brand: { name: "Links Brand" }, actorId: ids.owner });
    expect(await t.knowledgePage.count({ where: { sourceRef: brainSourceRef(ids.sealed) } })).toBe(0);

    const { snapshotTarget } = await import("../usage/capture");
    expect(await snapshotTarget("research_project", ids.sealed)).toEqual({ title: null, content: null });
    expect(await snapshotTarget("copy_idea", ids.idea)).toEqual({ title: null, content: null });
    expect((await snapshotTarget("research_project", ids.open)).title).toBe("Open research");
  });

  it("checks who may link what, and audits every link", async () => {
    const { setResearchLinks } = await import("./links");
    const { findVisibleProject } = await import("./visibility");
    const found = async (who: Who, id: string) => (await findVisibleProject(viewer(who), id))!;
    // An admin may not link someone's research to an idea; nobody links another person's idea.
    expect(await setResearchLinks(viewer("admin"), await found("admin", ids.open), { ideaId: ids.idea })).toMatchObject({ ok: false });
    expect(await setResearchLinks(viewer("owner"), await found("owner", ids.open), { ideaId: ids.otherIdea })).toEqual({ ok: false, error: "Pick one of your own Big Ideas in this brand." });
    // The owner links their own idea: owner-only now, the admin loses it.
    expect(await setResearchLinks(viewer("owner"), await found("owner", ids.open), { ideaId: ids.idea })).toMatchObject({ ok: true, ownerOnly: true, changed: ["research.idea.linked"] });
    expect(await opens("admin", ids.open)).toBe(false);
    // Linking the promo project opens it to people who can open the project (not to those who cannot).
    expect(await setResearchLinks(viewer("owner"), await found("owner", ids.open), { promoProjectId: ids.promoProject })).toMatchObject({ ok: true, ownerOnly: false });
    expect(await opens("mate", ids.open)).toBe(true);
    expect(await opens("mate", ids.open, { canCalendar: false })).toBe(false);
    // A teammate who may only view cannot unlink.
    expect(await setResearchLinks(viewer("mate"), await found("mate", ids.open), { promoProjectId: null })).toMatchObject({ ok: false });
    const audits = await tenantDb(ids.org).auditLog.findMany({ where: { targetType: "research_project", targetId: ids.open }, select: { action: true, metadata: true } });
    expect(audits.map((a) => a.action).sort()).toEqual(["research.idea.linked", "research.promo_project.linked"]);
    expect(JSON.stringify(audits)).not.toContain("SECRET");
  });

  it("keeps the idea link when the promo project is taken off the Calendar (owner-only again)", async () => {
    const { removeProject } = await import("../promo-projects/records");
    const { loadProject } = await import("../promo-projects/data");
    const loaded = (await loadProject(ids.org, ids.promoProject))!;
    await removeProject({ organizationId: ids.org, brandId: ids.brand, actorId: ids.owner } as never, loaded);
    const row = await tenantDb(ids.org).researchProject.findFirst({ where: { id: ids.open }, select: { ideaId: true, promoProjectId: true } });
    expect(row).toEqual({ ideaId: ids.idea, promoProjectId: null });
    expect(await opens("mate", ids.open)).toBe(false);
    expect(await opens("admin", ids.open)).toBe(false);
    expect(await opens("owner", ids.open)).toBe(true);
    expect(await tenantDb(ids.org).auditLog.count({ where: { targetId: ids.open, action: "research.promo_project.unlinked" } })).toBe(1);
  });
});
