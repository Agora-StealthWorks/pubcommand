import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rawPrisma, tenantDb } from "@pubcommand/db";

vi.mock("server-only", () => ({}));
// Calendar sync runs after the response (next/server after), which has no request here.
vi.mock("../calendar/sync/soon", () => ({ syncCalendarsSoon: () => undefined }));
// The research server actions run as `acting.viewer` (no request here); the agent check is a no-op for a person.
const acting: { viewer: ReturnType<typeof viewer> | null } = { viewer: null };
vi.mock("./context", async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), researchContext: async () => ({ ok: true, viewer: acting.viewer }) }));
// Staff deleting a Master Brain note in the console (the console's own staff check is not under test here).
vi.mock("../main-brain/staff", async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), requireBrainStaff: async () => ({ userId: ids.owner, email: "staff@example.com", role: "SUPER_ADMIN" }) }));
vi.mock("@/lib/auth", async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), assertAgentMay: async () => undefined }));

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

  it("lists linked and linkable research by the research rules (Calendar viewers and not)", async () => {
    const { linkedResearch, linkableResearch } = await import("./links");
    // ids.open is now on the (live) promo project: a Calendar viewer sees it there, someone without Calendar does not.
    expect((await linkedResearch(viewer("mate"), { promoProjectId: ids.promoProject })).map((r) => r.id)).toContain(ids.open);
    expect((await linkedResearch(viewer("mate", { canCalendar: false }), { promoProjectId: ids.promoProject })).map((r) => r.id)).not.toContain(ids.open);
    // On the idea: the owner sees both; an admin never sees the owner-only one.
    const onIdea = (await linkedResearch(viewer("owner"), { ideaId: ids.idea })).map((r) => r.id);
    expect(onIdea).toEqual(expect.arrayContaining([ids.open, ids.sealed]));
    expect((await linkedResearch(viewer("admin"), { ideaId: ids.idea })).map((r) => r.id)).not.toContain(ids.sealed);
    // A super admin sees it, marked as a super admin view.
    expect((await linkedResearch(viewer("super"), { ideaId: ids.idea })).find((r) => r.id === ids.sealed)).toMatchObject({ superAdminView: true });
    // Linkable to the project: only research the viewer manages (the owner's sealed research, not for the teammate).
    expect((await linkableResearch(viewer("owner"), { promoProjectId: ids.promoProject })).map((r) => r.id)).toContain(ids.sealed);
    expect(await linkableResearch(viewer("mate"), { promoProjectId: ids.promoProject })).toEqual([]);
    expect(await linkableResearch(viewer("mate", { canCalendar: false }), { promoProjectId: ids.promoProject })).toEqual([]);
    expect(await linkableResearch({ ...viewer("owner"), canWrite: false }, { promoProjectId: ids.promoProject })).toEqual([]);
  });

  it("creates research with its idea in one step, and creates nothing when a link is refused", async () => {
    const { createResearchWithLinks } = await import("./links");
    const t = tenantDb(ids.org);
    const made = await createResearchWithLinks(viewer("owner"), { name: `From idea ${suffix}`, description: "" }, { ideaId: ids.idea });
    expect(made).toMatchObject({ ok: true, ownerOnly: true });
    const id = (made as { id: string }).id;
    expect(await t.researchProject.findFirst({ where: { id }, select: { ideaId: true, publicEnabled: true } })).toEqual({ ideaId: ids.idea, publicEnabled: false });
    expect((await t.auditLog.findMany({ where: { targetId: id }, select: { action: true } })).map((a) => a.action).sort()).toEqual(["research.idea.linked", "research.project.created"]);
    // Someone else's idea, or a promo project without Calendar access: refused, and no research is created.
    expect(await createResearchWithLinks(viewer("owner"), { name: `Refused ${suffix}`, description: "" }, { ideaId: ids.otherIdea })).toMatchObject({ ok: false });
    expect(await createResearchWithLinks(viewer("owner", { canCalendar: false }), { name: `Refused ${suffix}`, description: "" }, { promoProjectId: ids.promoProject })).toMatchObject({ ok: false });
    // A Promo project with no promo project and no Big Idea is refused; Editorial needs no link.
    expect(await createResearchWithLinks(viewer("owner"), { name: `Refused ${suffix}`, description: "", kind: "PROMO" }, {})).toMatchObject({ ok: false });
    expect(await t.researchProject.count({ where: { name: `Refused ${suffix}` } })).toBe(0);
    const editorial = await createResearchWithLinks(viewer("owner"), { name: `Editorial ${suffix}`, description: "", kind: "EDITORIAL" }, {});
    expect(editorial).toMatchObject({ ok: true });
    expect(await t.researchProject.findFirst({ where: { id: (editorial as { id: string }).id }, select: { kind: true, promoProjectId: true } })).toEqual({ kind: "EDITORIAL", promoProjectId: null });
  });

  it("turns the public link off when an idea is linked, and says what reopens on unlink", async () => {
    const { setResearchLinks, reopenedNotice } = await import("./links");
    const { findVisibleProject } = await import("./visibility");
    const { projectByPublicToken } = await import("./data");
    const t = tenantDb(ids.org);
    const id = (await t.researchProject.create({ data: { organizationId: ids.org, brandId: ids.brand, ownerId: ids.owner, name: "Public research", publicToken: "p".repeat(32), publicEnabled: true } })).id;
    await t.researchShare.create({ data: { organizationId: ids.org, projectId: id, email: `mate-${suffix}@example.com`, permission: "view" } });
    const found = async () => (await findVisibleProject(viewer("owner"), id))!;
    expect(await setResearchLinks(viewer("owner"), await found(), { ideaId: ids.idea })).toMatchObject({ ok: true, ownerOnly: true, reopened: null });
    expect((await t.researchProject.findFirst({ where: { id }, select: { publicEnabled: true } }))?.publicEnabled).toBe(false);
    const unlinked = await setResearchLinks(viewer("owner"), await found(), { ideaId: null });
    expect(unlinked).toMatchObject({ ok: true, ownerOnly: false, reopened: { shares: 1, brain: false } });
    // The public link stays off (never quietly republished); the name is kept; admins and the share see it again.
    expect(await projectByPublicToken(ids.org, "p".repeat(32))).toBeNull();
    expect((await t.researchProject.findFirst({ where: { id }, select: { name: true } }))?.name).toBe("Public research");
    expect(await opens("admin", id)).toBe(true);
    expect(await opens("mate", id)).toBe(true);
    const notice = reopenedNotice({ shares: 1, brain: true });
    expect(notice).toContain("admins");
    expect(notice).toContain("keeps its name");
    expect(notice).toContain("Brain");
  });

  it("keeps research on a draft promo out of the Brain (and Usage) and its Master Brain copy, and teaches it at launch", async () => {
    const { refreshBrainNote, refreshProjectResearchNotes, brainSourceRef } = await import("./server");
    const { snapshotTarget } = await import("../usage/capture");
    const t = tenantDb(ids.org);
    const id = (await t.researchProject.create({ data: { organizationId: ids.org, brandId: ids.brand, ownerId: ids.owner, name: "Draft promo research", shareWithBrain: true, promoProjectId: ids.promoProject } })).id;
    const ref = brainSourceRef(id);
    await t.knowledgePage.create({ data: { organizationId: ids.org, brandId: ids.brand, title: "Old draft note", slug: `draft-${suffix}`, body: "old", sourceRef: ref, source: "research-extractor" } });
    const master = await rawPrisma().mainBrainNote.create({
      data: { key: `learned:${ids.org}:${ref}`, title: "Learned copy", slug: `learned-${suffix}`, body: "old", origin: "LEARNED", source: "research-extractor", originOrganizationId: ids.org, originSourceRef: ref },
    });
    // A copy staff deleted themselves (no marker): never brought back.
    const staffDeleted = await rawPrisma().mainBrainNote.create({
      data: { key: `note:staff-${suffix}`, title: "Staff deleted", slug: `staff-deleted-${suffix}`, body: "x", origin: "LEARNED", source: "research-extractor", originOrganizationId: ids.org, originSourceRef: ref, deletedAt: new Date() },
    });
    // The promo is a draft: no note, the Master Brain copy is soft-deleted, nothing in Usage.
    await refreshBrainNote({ organizationId: ids.org, projectId: id, brand: { name: "Links Brand" }, actorId: ids.owner });
    expect(await t.knowledgePage.count({ where: { sourceRef: ref } })).toBe(0);
    expect((await rawPrisma().mainBrainNote.findUnique({ where: { id: master.id }, select: { deletedAt: true } }))?.deletedAt).not.toBeNull();
    expect(await snapshotTarget("research_project", id)).toEqual({ title: null, content: null });
    expect(await refreshProjectResearchNotes(ids.org, ids.promoProject, ids.owner)).toBeGreaterThan(0);
    expect(await t.knowledgePage.count({ where: { sourceRef: ref, deletedAt: null } })).toBe(0);
    // The promo goes live (Go Live ends by teaching the project): the project's Brain teaching brings the research note in.
    await t.promo.updateMany({ where: { id: ids.promo }, data: { lifecycle: "live", visibility: null, visibilitySource: "default" } });
    const { teachProject } = await import("../promo-projects/brain");
    expect(await teachProject({ organizationId: ids.org, projectId: ids.promoProject, actorId: ids.owner })).toBe("taught");
    expect(await t.knowledgePage.count({ where: { sourceRef: ref, deletedAt: null } })).toBe(1);
    expect((await snapshotTarget("research_project", id)).title).toBe("Draft promo research");
    // The Master Brain copy this path retired is back (marker gone), so learning up keeps it current; staff's stays deleted.
    const back = await rawPrisma().mainBrainNote.findUnique({ where: { id: master.id }, select: { deletedAt: true, originMeta: true } });
    expect(back?.deletedAt).toBeNull();
    expect(JSON.stringify(back?.originMeta ?? {})).not.toContain("retiredBy");
    expect((await rawPrisma().mainBrainNote.findUnique({ where: { id: staffDeleted.id }, select: { deletedAt: true } }))?.deletedAt).not.toBeNull();
    await t.promo.updateMany({ where: { id: ids.promo }, data: { lifecycle: "draft", visibility: "organization", visibilitySource: "draft" } });
    await t.researchProject.updateMany({ where: { id }, data: { deletedAt: new Date() } });
  });

  it("refuses shares and the public link while owner-only, and sends an admin who made it owner-only back to the list", async () => {
    const { runFormAction } = await import("../agents/action-redirect");
    const { addShare, setPublicLink } = await import("./actions");
    const { saveResearchLinks } = await import("./link-actions");
    const t = tenantDb(ids.org);
    // Owner-only: no new share, no public link (turning it off still works).
    acting.viewer = viewer("owner");
    const form = (fields: Record<string, string>) => {
      const data = new FormData();
      for (const [k, v] of Object.entries(fields)) data.set(k, v);
      return data;
    };
    const share = await runFormAction(addShare, form({ projectId: ids.sealed, email: `new-${suffix}@example.com`, permission: "view" }));
    expect(share).toMatchObject({ ok: false });
    expect(share.message).toMatch(/Sharing opens when the copy platform is sent/);
    expect(await t.researchShare.count({ where: { projectId: ids.sealed, email: `new-${suffix}@example.com` } })).toBe(0);
    await t.researchProject.updateMany({ where: { id: ids.sealed }, data: { publicEnabled: false } });
    expect(await runFormAction(setPublicLink, form({ projectId: ids.sealed, mode: "enable" }))).toMatchObject({ ok: false });
    expect((await t.researchProject.findFirst({ where: { id: ids.sealed }, select: { publicEnabled: true } }))?.publicEnabled).toBe(false);
    expect(await runFormAction(setPublicLink, form({ projectId: ids.sealed, mode: "disable" }))).toMatchObject({ ok: true });

    // Idea research on the promo project, public link on: an admin unlinks the project, so it is owner-only again.
    const id = (await t.researchProject.create({
      data: { organizationId: ids.org, brandId: ids.brand, ownerId: ids.owner, name: "Admin unlink", ideaId: ids.idea, promoProjectId: ids.promoProject, publicToken: "a".repeat(32), publicEnabled: true },
    })).id;
    acting.viewer = viewer("admin");
    const out = await runFormAction(saveResearchLinks, form({ projectId: id, promoProjectId: "", back: `/research/${id}?tab=settings` }));
    expect(out.ok).toBe(true);
    expect(out.message).toMatch(/Now only its owner can see it/);
    expect(out.message).not.toMatch(/Only you/);
    expect(new URL(out.location!, "http://x").pathname).toBe("/research");
    expect((await t.researchProject.findFirst({ where: { id }, select: { publicEnabled: true, promoProjectId: true } }))).toEqual({ publicEnabled: false, promoProjectId: null });
    expect(await opens("admin", id)).toBe(false);
    // The idea's owner relinking it hears "Only you".
    acting.viewer = viewer("owner");
    await t.researchProject.updateMany({ where: { id }, data: { promoProjectId: ids.promoProject } });
    const own = await runFormAction(saveResearchLinks, form({ projectId: id, promoProjectId: "", back: `/research/${id}?tab=settings` }));
    expect(own.message).toMatch(/Only you can see it/);
    expect(new URL(own.location!, "http://x").pathname).toBe(`/research/${id}`);
    await t.researchProject.updateMany({ where: { id }, data: { deletedAt: new Date() } });
  });

  it("never brings back a Master Brain copy that staff restored and then deleted themselves", async () => {
    const { refreshBrainNote, brainSourceRef } = await import("./server");
    const { restoreNotes } = await import("../agents/platform-org-tools");
    const { deleteMainNote } = await import("../main-brain/actions");
    const { runFormAction } = await import("../agents/action-redirect");
    const t = tenantDb(ids.org);
    const id = (await t.researchProject.create({ data: { organizationId: ids.org, brandId: ids.brand, ownerId: ids.owner, name: "Staff-owned copy", shareWithBrain: true, ideaId: ids.idea } })).id;
    const ref = brainSourceRef(id);
    const master = await rawPrisma().mainBrainNote.create({
      data: { key: `learned:${ids.org}:${ref}`, title: "Copy staff keep", slug: `staff-keep-${suffix}`, body: "old", origin: "LEARNED", source: "research-extractor", originOrganizationId: ids.org, originSourceRef: ref },
    });
    const read = () => rawPrisma().mainBrainNote.findUnique({ where: { id: master.id }, select: { deletedAt: true, originMeta: true } });
    const brand = { name: "Links Brand" };
    // 1. The research is owner-only: the copy is retired with the marker.
    await refreshBrainNote({ organizationId: ids.org, projectId: id, brand, actorId: ids.owner });
    expect((await read())?.deletedAt).not.toBeNull();
    expect(JSON.stringify((await read())?.originMeta)).toContain("retiredBy");
    // 2. Staff restore it (console / restore_notes): the marker goes.
    expect(await restoreNotes({ kind: "master", organizationId: null, noteIds: [master.id] })).toBe(1);
    expect(JSON.stringify((await read())?.originMeta ?? {})).not.toContain("retiredBy");
    // 3. Staff delete it themselves.
    const form = new FormData();
    form.set("noteId", master.id);
    expect(await runFormAction(deleteMainNote, form)).toMatchObject({ ok: true });
    expect((await read())?.deletedAt).not.toBeNull();
    // 4. The research teaches again (the idea is unlinked): staff's delete stands.
    await t.researchProject.updateMany({ where: { id }, data: { ideaId: null } });
    await refreshBrainNote({ organizationId: ids.org, projectId: id, brand, actorId: ids.owner });
    expect((await read())?.deletedAt).not.toBeNull();
    expect(await t.knowledgePage.count({ where: { sourceRef: ref, deletedAt: null } })).toBe(1);
    await t.researchProject.updateMany({ where: { id }, data: { deletedAt: new Date() } });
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
