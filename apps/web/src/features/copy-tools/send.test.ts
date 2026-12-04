import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

vi.mock("server-only", () => ({}));

/**
 * Sending a copy platform against the local database: the first send creates a draft promo (own organization only)
 * and its promo project in the "Copy platform" stage, moves the title, publication and gurus to the promo, links the
 * idea's research and refuses a second send; a new version is numbered v2 on the same project. Without a Resend key
 * the email is logged, not sent. Creates its own organization, people and registry records.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
delete process.env.RESEND_API_KEY;

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase();
const ids = { org: "", plan: "", brand: "", user: "", role: "", publisher: "", publication: "", guru: "", idea: "", research: "" };

describe("send a copy platform", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `ct-${suffix}`, name: "Copy tools test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `CT ${suffix}`, slug: `ct-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Copy Test Brand", slug: `ct-${suffix}`, niche: "finance" } });
    const user = await db.user.create({ data: { email: `ct-${suffix}@example.com`, name: "Jenna Writer" } });
    const role = await db.role.create({ data: { organizationId: org.id, slug: `ct-${suffix}`, name: "Tester" } });
    await db.membership.create({ data: { organizationId: org.id, userId: user.id, roleId: role.id } });
    await db.$queryRaw`SELECT public.promo_project_stages_seed(${org.id}::uuid)`;
    Object.assign(ids, { org: org.id, plan: plan.id, brand: brand.id, user: user.id, role: role.id });
    await platformTx(async (tx) => {
      ids.publisher = (await tx.ispyPublisher.create({ data: { name: `Copy House ${S}`, type: "COMPETITOR", linkedOrganizationId: org.id, linkedBrandId: brand.id } })).id;
      ids.publication = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Copy Daily ${S}`, code: `C${S.slice(0, 5)}`, linkedBrandId: brand.id } })).id;
      ids.guru = (await tx.ispyGuru.create({ data: { name: `Copy Guru ${S}`, publisherId: ids.publisher } })).id;
      await tx.ispyGuruPublication.create({ data: { guruId: ids.guru, publicationId: ids.publication, role: "editor" } });
    });
    const t = tenantDb(org.id);
    ids.idea = (await t.copyIdea.create({ data: { organizationId: org.id, brandId: brand.id, ownerId: user.id, title: "Grid squeeze", body: "Power, not chips.", publicationId: ids.publication } })).id;
    ids.research = (await t.researchProject.create({ data: { organizationId: org.id, brandId: brand.id, ownerId: user.id, name: "Grid research", ideaId: ids.idea } })).id;
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await rawPrisma().user.deleteMany({ where: { id: ids.user } });
    await platformTx(async (tx) => {
      await tx.ispyGuru.deleteMany({ where: { id: ids.guru } });
      await tx.ispyPublisher.deleteMany({ where: { id: ids.publisher } });
    });
  });

  const viewer = () => ({
    organizationId: ids.org,
    organizationSlug: `ct-${suffix}`,
    brandId: ids.brand,
    brand: { id: ids.brand, name: "Copy Test Brand" },
    userId: ids.user,
    actorId: ids.user,
    name: "Jenna Writer",
    email: `ct-${suffix}@example.com`,
    canWrite: true,
    canSettings: true,
    canResearch: true,
    canResearchWrite: true,
    origin: "https://ct.example.com",
  });

  it("creates the draft promo and project, then numbers a new version v2", async () => {
    const { sendPlatform } = await import("./send");
    const { findPlatform } = await import("./data");
    const t = tenantDb(ids.org);
    const platform = await t.copyPlatform.create({
      data: {
        organizationId: ids.org,
        brandId: ids.brand,
        authorId: ids.user,
        ideaId: ids.idea,
        workingTitle: "The Grid Squeeze",
        publicationId: ids.publication,
        sections: { copywriterUserId: ids.user, premise: "Power is the bottleneck.", format: "VSL" },
      },
    });
    await t.copyPlatformGuru.create({ data: { organizationId: ids.org, platformId: platform.id, guruId: ids.guru } });

    // Recipients are required.
    const loaded = (await findPlatform(viewer(), platform.id))!;
    expect(await sendPlatform(viewer(), loaded, { subject: "", body: "", extraRecipients: "" })).toEqual({ ok: false, error: expect.stringMatching(/at least one recipient/) });

    const sent = await sendPlatform(viewer(), loaded, { subject: "", body: "", extraRecipients: "team@example.com" });
    expect(sent).toMatchObject({ ok: true, versionNo: 1, email: "logged" });
    if (!sent.ok) return;

    const project = await t.promoProject.findFirst({ where: { id: sent.projectId }, select: { ownerId: true, format: true, stage: { select: { name: true } }, promo: { select: { id: true, title: true, lifecycle: true, visibility: true, visibilitySource: true, publicationRefId: true, publisherRefId: true } } } });
    expect(project).toMatchObject({ ownerId: ids.user, format: "VSL", stage: { name: "Copy platform" } });
    expect(project?.promo).toMatchObject({ title: "The Grid Squeeze", lifecycle: "draft", visibility: "organization", visibilitySource: "draft", publicationRefId: ids.publication, publisherRefId: ids.publisher });
    expect((await t.promoGuru.findMany({ where: { promoId: project!.promo.id }, select: { guruId: true, role: true } }))).toEqual([{ guruId: ids.guru, role: "guru" }]);
    expect(await t.promoProjectPerson.findMany({ where: { projectId: sent.projectId }, select: { userId: true, role: true } })).toEqual([{ userId: ids.user, role: "copywriter" }]);

    const after = await t.copyPlatform.findFirst({ where: { id: platform.id }, select: { status: true, versionNo: true, workingTitle: true, publicationId: true, projectId: true } });
    expect(after).toEqual({ status: "sent", versionNo: 1, workingTitle: null, publicationId: null, projectId: sent.projectId });
    expect(await t.copyPlatformGuru.count({ where: { platformId: platform.id } })).toBe(0);
    expect((await t.researchProject.findFirst({ where: { id: ids.research }, select: { promoProjectId: true } }))?.promoProjectId).toBe(sent.projectId);
    // The research is no longer owner-only: it keeps its idea link and follows the project's visibility now.
    const { isResearchOwnerOnly } = await import("../research/visibility");
    expect(await isResearchOwnerOnly(ids.org, ids.research)).toBe(false);
    expect((await t.researchProject.findFirst({ where: { id: ids.research }, select: { ideaId: true } }))?.ideaId).toBe(ids.idea);
    expect(await t.auditLog.count({ where: { targetType: "research_project", targetId: ids.research, action: "research.promo_project.linked" } })).toBe(1);

    // Sending again is refused.
    const again = (await findPlatform(viewer(), platform.id))!;
    expect(await sendPlatform(viewer(), again, { subject: "", body: "", extraRecipients: "team@example.com" })).toMatchObject({ ok: false });

    // A new version on the same project is v2.
    const v2 = await t.copyPlatform.create({ data: { organizationId: ids.org, brandId: ids.brand, authorId: ids.user, projectId: sent.projectId, sections: { copywriterUserId: ids.user, premise: "Sharper angle." } } });
    const second = await sendPlatform(viewer(), (await findPlatform(viewer(), v2.id))!, { subject: "", body: "", extraRecipients: "team@example.com" });
    expect(second).toMatchObject({ ok: true, versionNo: 2, projectId: sent.projectId });
    expect(await t.promoProject.count({ where: { organizationId: ids.org } })).toBe(1);
  });

  it("keeps ideas and unsent platforms private to their owner", async () => {
    const { findIdea, findPlatform, listIdeas, listPlatforms } = await import("./data");
    const t = tenantDb(ids.org);
    const other = await rawPrisma().user.create({ data: { email: `ct2-${suffix}@example.com`, name: "Other Writer" } });
    try {
      await rawPrisma().membership.create({ data: { organizationId: ids.org, userId: other.id, roleId: ids.role } });
      const draft = await t.copyPlatform.create({ data: { organizationId: ids.org, brandId: ids.brand, authorId: ids.user, workingTitle: "Secret", sections: {} } });
      const someone = { ...viewer(), userId: other.id, actorId: other.id, name: "Other Writer" };
      expect(await findIdea(someone, ids.idea)).toBeNull();
      expect((await listIdeas(someone)).map((i) => i.id)).not.toContain(ids.idea);
      expect(await findPlatform(someone, draft.id)).toBeNull();
      expect((await listPlatforms(someone)).map((p) => p.id)).not.toContain(draft.id);
      // The owner sees both.
      expect(await findIdea(viewer(), ids.idea)).not.toBeNull();
      expect(await findPlatform(viewer(), draft.id)).not.toBeNull();
    } finally {
      await rawPrisma().membership.deleteMany({ where: { userId: other.id } });
      await rawPrisma().user.deleteMany({ where: { id: other.id } });
    }
  });

  it("refuses a publication that is not this brand's", async () => {
    const { sendPlatform } = await import("./send");
    const { findPlatform } = await import("./data");
    const t = tenantDb(ids.org);
    const foreign = await platformTx((tx) => tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Elsewhere ${S}`, linkedOrganizationId: "00000000-0000-4000-8000-000000000999" } }));
    const platform = await t.copyPlatform.create({
      data: { organizationId: ids.org, brandId: ids.brand, authorId: ids.user, workingTitle: "Other", publicationId: foreign.id, sections: { copywriterUserId: ids.user, premise: "p" } },
    });
    const result = await sendPlatform(viewer(), (await findPlatform(viewer(), platform.id))!, { subject: "", body: "", extraRecipients: "team@example.com" });
    expect(result).toEqual({ ok: false, error: "Pick one of this brand's publications." });
  });
});
