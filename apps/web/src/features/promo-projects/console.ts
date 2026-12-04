import { hasFullPlatformAccess } from "@pubcommand/core";
import { platformTx } from "@pubcommand/db";
import { readSession, readStaff } from "@/lib/auth";
import { toDay } from "../../../../../modules/editorial/dates";

/**
 * Console → Promo projects: every organization's promo projects, read-only, for platform admins (Super Admin and
 * Admin). Big Ideas (copy_ideas, private to their writers) are for Super Admins only, and each view is audited.
 */

export async function consoleProjectStaff() {
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !hasFullPlatformAccess(staff.role)) return null;
  return { userId: staff.userId, role: staff.role, superAdmin: staff.role === "SUPER_ADMIN" };
}

async function names(ids: (string | null | undefined)[]) {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!wanted.length) return new Map<string, string>();
  const rows = await platformTx((tx) => tx.user.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true, email: true } }));
  return new Map(rows.map((u) => [u.id, u.name || u.email]));
}

async function orgsAndBrands(orgIds: string[], brandIds: string[]) {
  return platformTx(async (tx) => {
    const [orgs, brands] = await Promise.all([
      tx.organization.findMany({ where: { id: { in: [...new Set(orgIds)] } }, select: { id: true, name: true, slug: true } }),
      tx.brand.findMany({ where: { id: { in: [...new Set(brandIds)] } }, select: { id: true, name: true } }),
    ]);
    return { orgs: new Map(orgs.map((o) => [o.id, o])), brands: new Map(brands.map((b) => [b.id, b.name])) };
  });
}

export type ConsoleProjectRow = {
  id: string;
  organization: string;
  brand: string;
  title: string;
  lifecycle: string;
  stage: string;
  stageColor: string;
  date: string | null;
  estimated: boolean;
  platforms: number;
  drafts: number;
};

/** Every organization's live projects (newest change first), optionally one organization and a title search. */
export async function listAllProjects(filter: { q?: string; org?: string }): Promise<{ rows: ConsoleProjectRow[]; orgs: { id: string; name: string }[] }> {
  const q = (filter.q ?? "").trim();
  const projects = await platformTx((tx) =>
    tx.promoProject.findMany({
      where: {
        deletedAt: null,
        ...(filter.org ? { organizationId: filter.org } : {}),
        // draft-promos: the console lists every project, its draft promo included (read-only, platform admins).
        ...(q ? { promo: { title: { contains: q, mode: "insensitive" as const } } } : {}),
      },
      orderBy: { updatedAt: "desc" },
      take: 500,
      select: {
        id: true,
        organizationId: true,
        brandId: true,
        launchDate: true,
        targetedDate: true,
        launchEstimated: true,
        // draft-promos: shown by title with its lifecycle (Draft / Live).
        promo: { select: { title: true, lifecycle: true } },
        stage: { select: { name: true, color: true } },
        _count: { select: { platforms: { where: { status: "sent", deletedAt: null } }, drafts: { where: { deletedAt: null } } } },
      },
    }),
  );
  const allOrgs = await platformTx((tx) =>
    tx.promoProject.findMany({ where: { deletedAt: null }, distinct: ["organizationId"], select: { organizationId: true }, take: 1000 }),
  );
  const { orgs, brands } = await orgsAndBrands([...projects.map((p) => p.organizationId), ...allOrgs.map((o) => o.organizationId)], projects.map((p) => p.brandId));
  return {
    rows: projects.map((p) => {
      const launch = toDay(p.launchDate);
      const targeted = toDay(p.targetedDate);
      return {
        id: p.id,
        organization: orgs.get(p.organizationId)?.name ?? "—",
        brand: brands.get(p.brandId) ?? "—",
        title: p.promo.title,
        lifecycle: p.promo.lifecycle,
        stage: p.stage.name,
        stageColor: p.stage.color,
        date: launch ?? targeted,
        estimated: launch ? p.launchEstimated : Boolean(targeted),
        platforms: p._count.platforms,
        drafts: p._count.drafts,
      };
    }),
    orgs: allOrgs
      .map((o) => ({ id: o.organizationId, name: orgs.get(o.organizationId)?.name ?? o.organizationId }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** One project, read-only: details, people, copy platform versions, its drafts (with their copy), and its history. */
export async function loadConsoleProject(projectId: string) {
  const project = await platformTx((tx) =>
    tx.promoProject.findFirst({
      where: { id: projectId, deletedAt: null },
      include: {
        // draft-promos: the console shows the project's own promo whatever its lifecycle.
        promo: { select: { id: true, title: true, lifecycle: true } },
        stage: { select: { name: true, color: true } },
        people: { select: { userId: true, role: true } },
        platforms: { where: { status: "sent", deletedAt: null }, select: { id: true, versionNo: true, sentAt: true }, orderBy: { versionNo: "desc" } },
        activity: { orderBy: { createdAt: "desc" }, take: 100 },
        // Platform admins read every draft (docs/DATA-MODEL.md); the page is for them only.
        drafts: {
          where: { deletedAt: null },
          orderBy: { versionNo: "desc" },
          take: 50,
          select: { id: true, label: true, createdById: true, createdAt: true, wordCount: true, score: true, analysisStatus: true, promoVersionId: true, text: true, note: true },
        },
      },
    }),
  );
  if (!project) return null;
  const [{ orgs, brands }, people] = await Promise.all([
    orgsAndBrands([project.organizationId], [project.brandId]),
    names([project.ownerId, ...project.people.map((p) => p.userId), ...project.activity.map((a) => a.actorId), ...project.drafts.map((d) => d.createdById)]),
  ]);
  return {
    project: { ...project, launchDate: toDay(project.launchDate), targetedDate: toDay(project.targetedDate) },
    organization: orgs.get(project.organizationId) ?? null,
    brand: brands.get(project.brandId) ?? "—",
    names: people,
  };
}

/** Every organization's Big Ideas (Super Admins only; the page audits each view). Newest first. */
export async function listAllIdeas(filter: { org?: string }) {
  const ideas = await platformTx((tx) =>
    tx.copyIdea.findMany({
      where: { deletedAt: null, ...(filter.org ? { organizationId: filter.org } : {}) },
      orderBy: { createdAt: "desc" },
      take: 300,
      select: { id: true, organizationId: true, brandId: true, ownerId: true, title: true, body: true, status: true, createdAt: true, _count: { select: { platforms: true } } },
    }),
  );
  const [{ orgs, brands }, owners] = await Promise.all([orgsAndBrands(ideas.map((i) => i.organizationId), ideas.map((i) => i.brandId)), names(ideas.map((i) => i.ownerId))]);
  return ideas.map((i) => ({
    id: i.id,
    title: i.title,
    body: i.body,
    status: i._count.platforms ? "Platform created" : i.status,
    organizationId: i.organizationId,
    organization: orgs.get(i.organizationId)?.name ?? "—",
    brand: brands.get(i.brandId) ?? "—",
    owner: owners.get(i.ownerId) ?? "—",
    createdAt: i.createdAt,
  }));
}
