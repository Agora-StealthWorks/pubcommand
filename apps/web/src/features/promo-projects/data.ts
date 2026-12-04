import { tenantDb } from "@pubcommand/db";
import { ispyDb } from "../ispy/db";
import { toDay } from "../../../../../modules/editorial/dates";
import { effectiveStages, type BoardRow, type StageRow } from "../../../../../modules/editorial/projects";
import { UUID } from "../calendar/context";

/**
 * Promo projects (promo_projects) for the Calendar: the board, the project page, pickers. A project has no name,
 * publication or gurus of its own: they are read from its promo (one record) and the registry. Draft copy is never
 * read here (promo_drafts belong to the project page's Drafts section, step 4).
 */

const STAGE_SELECT = { id: true, brandId: true, name: true, color: true, sortOrder: true, isLaunch: true, opensCopy: true, isClosed: true, autoAnalyze: true } as const;

/** Every stage of the organization (the default list and each brand's own). */
export async function loadStageRows(organizationId: string): Promise<StageRow[]> {
  return tenantDb(organizationId).promoProjectStage.findMany({ select: STAGE_SELECT, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
}

/** The stage list a brand uses (its own, else the organization default). */
export async function brandStages(organizationId: string, brandId: string): Promise<StageRow[]> {
  return effectiveStages(await loadStageRows(organizationId), brandId);
}

export type PubInfo = { id: string; name: string; code: string | null; funnel: string | null; publisherId: string };

/** Registry publications by id (name, code, type). */
export async function publicationInfo(ids: (string | null | undefined)[]): Promise<Map<string, PubInfo>> {
  const clean = [...new Set(ids.filter((id): id is string => Boolean(id && UUID.test(id))))];
  if (!clean.length) return new Map();
  const rows = await ispyDb((tx) => tx.ispyPublication.findMany({ where: { id: { in: clean } }, select: { id: true, name: true, code: true, funnel: true, publisherId: true } }));
  return new Map(rows.map((r) => [r.id, r]));
}

/** Gurus (role guru) of these promos, by promo, as names in name order. */
export async function promoGuruNames(organizationId: string, promoIds: string[]): Promise<Map<string, { id: string; name: string }[]>> {
  if (!promoIds.length) return new Map();
  const links = await tenantDb(organizationId).promoGuru.findMany({ where: { promoId: { in: promoIds }, role: "guru" }, select: { promoId: true, guruId: true } });
  const ids = [...new Set(links.map((l) => l.guruId))];
  const gurus = ids.length ? await ispyDb((tx) => tx.ispyGuru.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })) : [];
  const name = new Map(gurus.map((g) => [g.id, g.name]));
  const out = new Map<string, { id: string; name: string }[]>();
  for (const l of links) {
    const n = name.get(l.guruId);
    if (n) out.set(l.promoId, [...(out.get(l.promoId) ?? []), { id: l.guruId, name: n }]);
  }
  for (const list of out.values()) list.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

/** Names of organization members by user id. */
export async function memberNames(organizationId: string, userIds: (string | null | undefined)[]): Promise<Map<string, string>> {
  const ids = [...new Set(userIds.filter((id): id is string => Boolean(id && UUID.test(id))))];
  if (!ids.length) return new Map();
  const rows = await tenantDb(organizationId).membership.findMany({ where: { userId: { in: ids } }, select: { userId: true, user: { select: { name: true, email: true } } } });
  return new Map(rows.map((r) => [r.userId, r.user.name || r.user.email]));
}

export type Member = { userId: string; name: string; copywriter: boolean };

/** Active members, Copywriter role first (the copywriter picker lists them first). */
export async function projectMembers(organizationId: string): Promise<Member[]> {
  const rows = await tenantDb(organizationId).membership.findMany({
    where: { status: "ACTIVE", user: { disabledAt: null } },
    select: { userId: true, role: { select: { slug: true } }, user: { select: { name: true, email: true } } },
  });
  const byUser = new Map<string, Member>();
  for (const r of rows) {
    const had = byUser.get(r.userId);
    byUser.set(r.userId, { userId: r.userId, name: r.user.name || r.user.email, copywriter: Boolean(had?.copywriter) || r.role.slug === "copywriter" });
  }
  return [...byUser.values()].sort((a, b) => Number(b.copywriter) - Number(a.copywriter) || a.name.localeCompare(b.name));
}

const BOARD_SELECT = {
  id: true,
  brandId: true,
  promoId: true,
  stageId: true,
  format: true,
  launchDate: true,
  targetedDate: true,
  launchEstimated: true,
  launchEventId: true,
  launchEventCreated: true,
  promo: { select: { title: true, publicationRefId: true, lifecycle: true } },
  people: { where: { role: "copywriter" }, select: { userId: true } },
} as const;

export type ProjectListRow = BoardRow & { brandId: string; promoId: string; lifecycle: string };

/**
 * The live projects of these brands as board rows (publication, type, copywriters and gurus read from their owners).
 * Draft promos are included on purpose: the Calendar shows projects by name; only their copy is gated.
 */
export async function listProjects(organizationId: string, brands: { id: string; name: string }[]): Promise<ProjectListRow[]> {
  if (!brands.length) return [];
  const brandIds = brands.map((b) => b.id);
  const [projects, stageRows] = await Promise.all([
    tenantDb(organizationId).promoProject.findMany({ where: { brandId: { in: brandIds }, deletedAt: null }, select: BOARD_SELECT, take: 3000 }),
    loadStageRows(organizationId),
  ]);
  const [pubs, gurus, names] = await Promise.all([
    publicationInfo(projects.map((p) => p.promo.publicationRefId)),
    promoGuruNames(organizationId, projects.map((p) => p.promoId)),
    memberNames(organizationId, projects.flatMap((p) => p.people.map((x) => x.userId))),
  ]);
  const brandName = new Map(brands.map((b) => [b.id, b.name]));
  const lists = new Map(brandIds.map((id) => [id, effectiveStages(stageRows, id)]));
  return projects.flatMap((p) => {
    const list = lists.get(p.brandId) ?? [];
    const stage = stageRows.find((s) => s.id === p.stageId);
    if (!stage) return [];
    const pub = p.promo.publicationRefId ? pubs.get(p.promo.publicationRefId) : undefined;
    return [
      {
        id: p.id,
        brandId: p.brandId,
        promoId: p.promoId,
        lifecycle: p.promo.lifecycle,
        title: p.promo.title,
        pubCode: pub?.code ?? null,
        pubName: pub?.name ?? null,
        typeKey: pub?.funnel ?? null,
        stage,
        stageList: list,
        format: p.format,
        launchDate: toDay(p.launchDate),
        targetedDate: toDay(p.targetedDate),
        launchEstimated: p.launchEstimated,
        copywriters: p.people.map((x) => names.get(x.userId)).filter((n): n is string => Boolean(n)),
        gurus: (gurus.get(p.promoId) ?? []).map((g) => g.name),
        brandName: brandName.get(p.brandId) ?? "",
      },
    ];
  });
}

/** One project of the organization with everything its page shows (not its draft copy). Null when missing. */
export async function loadProject(organizationId: string, projectId: string) {
  if (!UUID.test(projectId)) return null;
  const db = tenantDb(organizationId);
  const project = await db.promoProject.findFirst({
    where: { id: projectId, deletedAt: null },
    include: {
      promo: { select: { id: true, title: true, publicationRefId: true, publisherRefId: true, lifecycle: true } },
      people: { select: { id: true, userId: true, role: true }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!project) return null;
  const [stageRows, gurus, pubs, platforms, research, events, issues, activity] = await Promise.all([
    loadStageRows(organizationId),
    promoGuruNames(organizationId, [project.promoId]),
    publicationInfo([project.promo.publicationRefId]),
    db.copyPlatform.findMany({
      where: { projectId: project.id, status: "sent", deletedAt: null },
      orderBy: { versionNo: "desc" },
      select: { id: true, versionNo: true, sentAt: true, sentById: true },
    }),
    db.researchProject.findMany({ where: { promoProjectId: project.id, deletedAt: null }, select: { id: true, name: true, ownerId: true }, orderBy: { createdAt: "asc" } }),
    db.calendarEvent.findMany({ where: { promoProjectId: project.id, deletedAt: null }, select: { id: true, name: true, eventType: true, eventDate: true }, orderBy: { eventDate: "asc" }, take: 100 }),
    db.calendarIssue.findMany({ where: { promoProjectId: project.id, deletedAt: null }, select: { id: true, title: true, publicationCode: true, mailDate: true }, orderBy: { mailDate: "asc" }, take: 100 }),
    db.promoProjectActivity.findMany({ where: { projectId: project.id }, orderBy: { createdAt: "desc" }, take: 200 }),
  ]);
  const names = await memberNames(organizationId, [project.ownerId, ...project.people.map((p) => p.userId), ...activity.map((a) => a.actorId), ...platforms.map((p) => p.sentById), ...research.map((r) => r.ownerId)]);
  const stages = effectiveStages(stageRows, project.brandId);
  const stage = stageRows.find((s) => s.id === project.stageId)!;
  return {
    project: { ...project, launchDate: toDay(project.launchDate), targetedDate: toDay(project.targetedDate) },
    promo: project.promo,
    publication: project.promo.publicationRefId ? (pubs.get(project.promo.publicationRefId) ?? null) : null,
    gurus: gurus.get(project.promoId) ?? [],
    stage,
    stages,
    platforms,
    research,
    events: events.map((e) => ({ ...e, eventDate: toDay(e.eventDate) })),
    issues: issues.map((i) => ({ ...i, mailDate: toDay(i.mailDate) })),
    activity,
    names,
  };
}

export type LoadedProject = NonNullable<Awaited<ReturnType<typeof loadProject>>>;

/** The project made from an old calendar promo (old /editorial/promos/<id> links). */
export async function projectForCalendarPromo(organizationId: string, calendarPromoId: string): Promise<string | null> {
  if (!UUID.test(calendarPromoId)) return null;
  const row = await tenantDb(organizationId).promoProject.findFirst({ where: { legacyCalendarPromoId: calendarPromoId, deletedAt: null }, select: { id: true } });
  return row?.id ?? null;
}

export type ProjectPick = { id: string; name: string; stage: string };

/** A brand's projects for the event and issue forms' "Promo project" picker, open ones first. */
export async function projectPicks(organizationId: string, brand: { id: string; name: string }): Promise<ProjectPick[]> {
  const rows = await listProjects(organizationId, [brand]);
  return rows
    .sort((a, b) => Number(a.stage.isClosed) - Number(b.stage.isClosed) || a.title.localeCompare(b.title))
    .map((r) => ({ id: r.id, name: r.title, stage: r.stage.name }));
}

/** A project's title by id, when it is in this brand (event and issue pages). */
export async function projectTitle(organizationId: string, brandId: string, id: string | null | undefined): Promise<{ id: string; name: string } | null> {
  if (!id || !UUID.test(id)) return null;
  const row = await tenantDb(organizationId).promoProject.findFirst({ where: { id, brandId, deletedAt: null }, select: { id: true, promo: { select: { title: true } } } });
  return row ? { id: row.id, name: row.promo.title } : null;
}
