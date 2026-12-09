import { appendOrgAudit, rawPrisma, tenantDb, withOrgContext, type Prisma } from "@pubcommand/db";
import { organizationPublications } from "../agents/org-registry-tools";
import { publicationGurus } from "../copy-tools/data";
import { loadOptions } from "../calendar/options";
import { fromDay, isDay, toDay } from "../../../../../modules/editorial/dates";
import { launchFormat } from "../../../../../modules/editorial/promos";
import { projectDate, projectSchedulable, type StageRow } from "../../../../../modules/editorial/projects";
import { teachProjectLater } from "./brain";
import { withRaceMessage } from "./race";
import { syncCalendarsSoon } from "../calendar/sync/soon";
import { eventGuruIds, setEventGurus } from "../calendar/registry-links";
import { brandStages, loadProject, projectMembers, publicationInfo, type LoadedProject } from "./data";
import { unlinkResearchFromRemovedProject } from "../research/links";
import { countDrafts, queueStageAnalysis, runDraftAnalysisLater } from "./drafts";
import { goLive, NOT_A_DRAFT_READER } from "./go-live";
import { pushEventStartLater } from "../rooms/calendar-sync";

/**
 * Promo project writes, shared by the Calendar's server actions and the AI agents' calendar tools. Each takes the
 * brand it works in; the caller has checked editorial.write there. Title, publication and gurus are written on the
 * promo (one record); the project holds stage, people, dates and links. Every write is audited and goes into the
 * project's history (promo_project_activity).
 */

export type ProjectScope = { organizationId: string; brandId: string; actorId: string; userId: string };
export type Fail = { ok: false; error: string };

export type ProjectInput = {
  title: string;
  publicationId: string | null;
  guruIds: string[];
  format: string | null;
  targetedDate: string | null;
  launchDate: string | null;
  launchEstimated: boolean;
  notes: string | null;
  hotlistPageUrl: string | null;
  promoFileUrl: string | null;
};

/** The registry publications of a brand (and the organization's publications with no brand). */
export async function brandPublicationOptions(organizationId: string, brandId: string) {
  const rows = await organizationPublications(organizationId);
  return rows.filter((p) => p.brandId === brandId || p.brandId === null).map((p) => ({ id: p.id, name: p.name, code: p.code, publisherId: p.publisher.id }));
}

/** Gurus linked to the brand's publications (the guru picker). */
export async function brandGuruOptions(organizationId: string, brandId: string) {
  return publicationGurus((await brandPublicationOptions(organizationId, brandId)).map((p) => p.id));
}

/**
 * The pickers for one project: the brand's publications and gurus, plus the ones the promo is already linked to (an
 * archived or moved publication, a guru no longer linked to it), so a save never drops a link nobody touched.
 */
export async function projectLinkOptions(organizationId: string, brandId: string, current: Pick<LoadedProject, "publication" | "gurus"> | null) {
  const [publications, gurus] = await Promise.all([brandPublicationOptions(organizationId, brandId), brandGuruOptions(organizationId, brandId)]);
  const pub = current?.publication;
  if (pub && !publications.some((p) => p.id === pub.id)) publications.unshift({ id: pub.id, name: pub.name, code: pub.code, publisherId: pub.publisherId });
  for (const g of current?.gurus ?? []) if (!gurus.some((x) => x.id === g.id)) gurus.push({ id: g.id, name: g.name });
  return { publications, gurus };
}

async function checkLinks(
  scope: ProjectScope,
  input: Pick<ProjectInput, "publicationId" | "guruIds">,
  current: Pick<LoadedProject, "publication" | "gurus"> | null = null,
): Promise<{ publication: { id: string; publisherId: string } | null } | Fail> {
  const { publications: pubs, gurus } = await projectLinkOptions(scope.organizationId, scope.brandId, current);
  const publication = input.publicationId ? pubs.find((p) => p.id === input.publicationId) : null;
  if (input.publicationId && !publication) return { ok: false, error: "Pick one of this brand's publications." };
  if (input.guruIds.length) {
    const allowed = new Set(gurus.map((g) => g.id));
    if (input.guruIds.some((id) => !allowed.has(id))) return { ok: false, error: "Pick gurus linked to this brand's publications." };
  }
  return { publication: publication ? { id: publication.id, publisherId: publication.publisherId } : null };
}

function checkDates(input: Pick<ProjectInput, "targetedDate" | "launchDate">): string | null {
  for (const d of [input.targetedDate, input.launchDate]) if (d && !isDay(d)) return "Dates must look like 2027-01-31.";
  return null;
}

function audit(scope: ProjectScope, action: string, targetId: string, metadata?: Record<string, unknown>) {
  return appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action, targetType: "promo_project", targetId, ...(metadata ? { metadata: metadata as Prisma.InputJsonValue } : {}) });
}

/**
 * A new promo project without a copy platform ("+ Promo project"): its promo starts as a draft (own organization
 * only, never in the Brain), in the chosen stage of the brand's list. The person creating it owns it.
 */
/** createProject with races (P2002, P2003) answered with a plain message. */
export async function createProject(scope: ProjectScope, input: ProjectInput & { stageId: string; copywriterIds: string[] }): Promise<{ ok: true; id: string; promoId: string; launchEvent: boolean } | Fail> {
  return withRaceMessage(() => createProjectOnce(scope, input));
}

async function createProjectOnce(scope: ProjectScope, input: ProjectInput & { stageId: string; copywriterIds: string[] }): Promise<{ ok: true; id: string; promoId: string; launchEvent: boolean } | Fail> {
  if (!input.title.trim()) return { ok: false, error: "Give the promo a title." };
  const dateError = checkDates(input);
  if (dateError) return { ok: false, error: dateError };
  const stages = await brandStages(scope.organizationId, scope.brandId);
  const stage = stages.find((s) => s.id === input.stageId);
  if (!stage) return { ok: false, error: "Pick a stage from the list." };
  // A new project has no draft yet, and reaching the launch stage makes the promo live with one (Go Live).
  if (stage.isLaunch) return { ok: false, error: `Start it in an earlier stage: it goes live when it reaches ${stage.name} with a draft.` };
  const links = await checkLinks(scope, input);
  if ("ok" in links) return links;
  const members = new Set((await projectMembers(scope.organizationId)).map((m) => m.userId));
  const copywriters = [...new Set(input.copywriterIds)].filter((id) => members.has(id)).slice(0, 10);

  const out = await withOrgContext(rawPrisma(), scope.organizationId, async (tx) => {
    const promo = await tx.promo.create({
      data: {
        organizationId: scope.organizationId,
        brandId: scope.brandId,
        title: input.title.trim(),
        publicationRefId: links.publication?.id ?? null,
        publisherRefId: links.publication?.publisherId ?? null,
        registryLinkSource: "staff",
        ownership: "internal",
        source: "promo_project",
        uploadedById: scope.userId,
        lifecycle: "draft",
        visibility: "organization",
        visibilitySource: "draft",
      },
      select: { id: true },
    });
    if (input.guruIds.length) {
      await tx.promoGuru.createMany({ data: input.guruIds.map((guruId) => ({ organizationId: scope.organizationId, promoId: promo.id, guruId, role: "guru", source: "staff" })), skipDuplicates: true });
    }
    const project = await tx.promoProject.create({
      data: {
        organizationId: scope.organizationId,
        brandId: scope.brandId,
        promoId: promo.id,
        stageId: stage.id,
        ownerId: scope.userId,
        format: input.format,
        targetedDate: fromDay(input.targetedDate),
        launchDate: fromDay(input.launchDate),
        launchEstimated: input.launchEstimated,
        notes: input.notes,
        hotlistPageUrl: input.hotlistPageUrl,
        promoFileUrl: input.promoFileUrl,
        copyOpenedAt: stage.opensCopy ? new Date() : null,
        createdById: scope.actorId,
        updatedById: scope.actorId,
      },
      select: { id: true },
    });
    if (copywriters.length) {
      await tx.promoProjectPerson.createMany({ data: copywriters.map((userId) => ({ organizationId: scope.organizationId, projectId: project.id, userId, role: "copywriter", createdById: scope.actorId })) });
    }
    await tx.promoProjectActivity.create({ data: { organizationId: scope.organizationId, projectId: project.id, kind: "created", toValue: stage.name, actorId: scope.actorId } });
    return { projectId: project.id, promoId: promo.id };
  });
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "promo.created", targetType: "promo", targetId: out.promoId, metadata: { from: "promo_project", lifecycle: "draft" } });
  await audit(scope, "promo_project.created", out.projectId, { stage: stage.name, copywriters: copywriters.length });
  const launch = await syncProjectLaunchEvent(scope, out.projectId);
  teachProjectLater(scope.organizationId, out.projectId, scope.actorId);
  syncCalendarsSoon(scope.organizationId, scope.actorId);
  return { ok: true, id: out.projectId, promoId: out.promoId, launchEvent: Boolean(launch) };
}

type Change = { field: string; from: string | null; to: string | null };

/** Save the project's details: title, publication and gurus on the promo; dates, format, links and notes on the project. */
export async function updateProject(scope: ProjectScope, loaded: LoadedProject, input: ProjectInput): Promise<{ ok: true; changed: string[]; launchEvent: boolean } | Fail> {
  if (!input.title.trim()) return { ok: false, error: "Give the promo a title." };
  const dateError = checkDates(input);
  if (dateError) return { ok: false, error: dateError };
  const links = await checkLinks(scope, input, loaded);
  if ("ok" in links) return links;
  const p = loaded.project;
  const pubs = await publicationInfo([loaded.promo.publicationRefId, input.publicationId]);
  const pubLabel = (id: string | null) => (id ? (pubs.get(id)?.code ?? pubs.get(id)?.name ?? null) : null);
  const beforeGurus = loaded.gurus.map((g) => g.id).sort();
  const afterGurus = [...new Set(input.guruIds)].sort();
  const changes: Change[] = [];
  const track = (field: string, from: string | null | undefined, to: string | null | undefined) => {
    if ((from ?? "") !== (to ?? "")) changes.push({ field, from: from || null, to: to || null });
  };
  track("Title", loaded.promo.title, input.title.trim());
  track("Publication", pubLabel(loaded.promo.publicationRefId), pubLabel(input.publicationId));
  track("Format", p.format, input.format);
  track("Targeted date", p.targetedDate, input.targetedDate);
  track("Launch date", p.launchDate, input.launchDate);
  track("Launch date is an estimate", p.launchEstimated ? "yes" : "no", input.launchEstimated ? "yes" : "no");
  track("Hotlist page", p.hotlistPageUrl, input.hotlistPageUrl);
  track("Promo file", p.promoFileUrl, input.promoFileUrl);
  if ((p.notes ?? "") !== (input.notes ?? "")) changes.push({ field: "Notes", from: null, to: null });
  const gurusChanged = beforeGurus.join() !== afterGurus.join();
  if (gurusChanged) changes.push({ field: "Gurus", from: null, to: null });
  if (!changes.length) return { ok: true, changed: [], launchEvent: false };

  await withOrgContext(rawPrisma(), scope.organizationId, async (tx) => {
    // draft-promos: the project's own promo, read and written by id.
    await tx.promo.updateMany({
      where: { id: loaded.promo.id, organizationId: scope.organizationId },
      data: { title: input.title.trim(), publicationRefId: links.publication?.id ?? null, publisherRefId: links.publication?.publisherId ?? null, registryLinkSource: "staff" },
    });
    if (gurusChanged) {
      await tx.promoGuru.deleteMany({ where: { promoId: loaded.promo.id, role: "guru", guruId: { notIn: afterGurus } } });
      if (afterGurus.length) {
        await tx.promoGuru.createMany({ data: afterGurus.map((guruId) => ({ organizationId: scope.organizationId, promoId: loaded.promo.id, guruId, role: "guru", source: "staff" })), skipDuplicates: true });
      }
    }
    await tx.promoProject.updateMany({
      where: { id: p.id },
      data: {
        format: input.format,
        targetedDate: fromDay(input.targetedDate),
        launchDate: fromDay(input.launchDate),
        launchEstimated: input.launchEstimated,
        notes: input.notes,
        hotlistPageUrl: input.hotlistPageUrl,
        promoFileUrl: input.promoFileUrl,
        updatedById: scope.actorId,
      },
    });
    await tx.promoProjectActivity.createMany({
      data: changes.map((c) => ({ organizationId: scope.organizationId, projectId: p.id, kind: "updated", field: c.field, fromValue: c.from, toValue: c.to, actorId: scope.actorId })),
    });
  });
  await audit(scope, "promo_project.updated", p.id, { changed: changes.map((c) => c.field) });
  const launch = await syncProjectLaunchEvent(scope, p.id);
  teachProjectLater(scope.organizationId, p.id, scope.actorId);
  syncCalendarsSoon(scope.organizationId, scope.actorId);
  return { ok: true, changed: changes.map((c) => c.field), launchEvent: Boolean(launch) };
}

/**
 * Move a project to another stage of its brand's list. Reaching a stage that opens the copy stamps copy_opened_at
 * (it stays). Reaching the launch stage while the promo is a draft is Go Live (go-live.ts) with the newest draft: it
 * needs a draft and someone who may read the drafts (`draftsVisible`). Leaving the launch stage never un-lives a
 * promo: it stays live and the history and the answer say so. Reaching a stage marked "Analyze the newest draft
 * automatically" queues the newest draft's analysis once (drafts.ts), run after the response.
 */
export type MoveOptions = { draftsVisible?: boolean; who?: string };
export type MoveResult = { ok: true; changed: boolean; stage: StageRow; wentLive: string | null; stillLive: boolean; analyzing: boolean };

/** moveProjectStage with races (P2002, P2003) answered with a plain message. */
export async function moveProjectStage(scope: ProjectScope, loaded: LoadedProject, stageId: string, options: MoveOptions = {}): Promise<MoveResult | Fail> {
  return withRaceMessage(() => moveProjectStageOnce(scope, loaded, stageId, options));
}

async function moveProjectStageOnce(scope: ProjectScope, loaded: LoadedProject, stageId: string, options: MoveOptions): Promise<MoveResult | Fail> {
  const to = loaded.stages.find((s) => s.id === stageId);
  if (!to) return { ok: false, error: "Pick a stage from this brand's list." };
  if (to.id === loaded.stage.id) return { ok: true, changed: false, stage: to, wentLive: null, stillLive: false, analyzing: false };
  if (to.isLaunch && loaded.promo.lifecycle === "draft") {
    if (!options.draftsVisible) return { ok: false, error: `Moving to ${to.name} makes the promo live with its newest draft. ${NOT_A_DRAFT_READER}` };
    if (!(await countDrafts(scope.organizationId, loaded.project.id))) return { ok: false, error: `Upload a draft first: moving to ${to.name} makes the promo live with its newest draft.` };
    const live = await goLive(scope, loaded, { draftId: null, moveToLaunch: true, who: options.who ?? "Someone", draftsVisible: true });
    if (!live.ok) return live;
    return { ok: true, changed: true, stage: to, wentLive: live.label, stillLive: false, analyzing: false };
  }
  const now = new Date();
  const moved = await tenantDb(scope.organizationId).promoProject.updateMany({
    where: { id: loaded.project.id, stageId: loaded.stage.id },
    data: { stageId: to.id, stageChangedAt: now, updatedById: scope.actorId, ...(to.opensCopy && !loaded.project.copyOpenedAt ? { copyOpenedAt: now } : {}) },
  });
  if (!moved.count) return { ok: false, error: "Someone just moved this project. Refresh and try again." };
  // A live promo stays live when its project leaves the launch stage (going back never un-publishes it).
  const stillLive = loaded.stage.isLaunch && loaded.promo.lifecycle === "live";
  await tenantDb(scope.organizationId).promoProjectActivity.create({
    data: { organizationId: scope.organizationId, projectId: loaded.project.id, kind: "stage_changed", field: "Stage", fromValue: loaded.stage.name, toValue: to.name, note: stillLive ? "the promo stays live" : null, actorId: scope.actorId },
  });
  await audit(scope, "promo_project.stage_changed", loaded.project.id, { from: loaded.stage.name, to: to.name, ...(stillLive ? { stillLive: true } : {}) });
  const queued = to.autoAnalyze ? await queueStageAnalysis(scope, loaded.project.id) : null;
  if (queued) runDraftAnalysisLater(scope.organizationId, queued);
  await syncProjectLaunchEvent(scope, loaded.project.id);
  teachProjectLater(scope.organizationId, loaded.project.id, scope.actorId);
  syncCalendarsSoon(scope.organizationId, scope.actorId);
  return { ok: true, changed: true, stage: to, wentLive: null, stillLive, analyzing: Boolean(queued) };
}

/** Add a person (copywriter by default) to the project. Only active members of the organization. */
/** addProjectPerson with races (P2002, P2003) answered with a plain message. */
export async function addProjectPerson(scope: ProjectScope, loaded: LoadedProject, userId: string, role: "copywriter" | "editor" | "viewer"): Promise<{ ok: true; name: string } | Fail> {
  return withRaceMessage(() => addProjectPersonOnce(scope, loaded, userId, role));
}

async function addProjectPersonOnce(scope: ProjectScope, loaded: LoadedProject, userId: string, role: "copywriter" | "editor" | "viewer"): Promise<{ ok: true; name: string } | Fail> {
  const member = (await projectMembers(scope.organizationId)).find((m) => m.userId === userId);
  if (!member) return { ok: false, error: "Pick a member of this organization." };
  if (loaded.project.people.some((p) => p.userId === userId)) return { ok: false, error: `${member.name} is already on this project.` };
  await tenantDb(scope.organizationId).promoProjectPerson.create({ data: { organizationId: scope.organizationId, projectId: loaded.project.id, userId, role, createdById: scope.actorId } });
  await tenantDb(scope.organizationId).promoProjectActivity.create({
    data: { organizationId: scope.organizationId, projectId: loaded.project.id, kind: "shared", field: role, toValue: member.name, actorId: scope.actorId },
  });
  await audit(scope, "promo_project.person_added", loaded.project.id, { userId, role });
  if (role === "copywriter") teachProjectLater(scope.organizationId, loaded.project.id, scope.actorId);
  return { ok: true, name: member.name };
}

export async function removeProjectPerson(scope: ProjectScope, loaded: LoadedProject, personId: string): Promise<{ ok: true; name: string } | Fail> {
  const person = loaded.project.people.find((p) => p.id === personId);
  if (!person) return { ok: false, error: "That person is no longer on this project." };
  await tenantDb(scope.organizationId).promoProjectPerson.deleteMany({ where: { id: person.id, projectId: loaded.project.id } });
  const name = loaded.names.get(person.userId) ?? "A person";
  await tenantDb(scope.organizationId).promoProjectActivity.create({
    data: { organizationId: scope.organizationId, projectId: loaded.project.id, kind: "unshared", field: person.role, fromValue: name, actorId: scope.actorId },
  });
  await audit(scope, "promo_project.person_removed", loaded.project.id, { userId: person.userId, role: person.role });
  if (person.role === "copywriter") teachProjectLater(scope.organizationId, loaded.project.id, scope.actorId);
  return { ok: true, name };
}

/** Take a project off the Calendar (soft delete). Its promo stays as it is; a draft promo stays hidden. */
export async function removeProject(scope: ProjectScope, loaded: LoadedProject): Promise<void> {
  await tenantDb(scope.organizationId).promoProject.updateMany({ where: { id: loaded.project.id }, data: { deletedAt: new Date(), updatedById: scope.actorId } });
  await audit(scope, "promo_project.deleted", loaded.project.id);
  // Its research loses the project link but keeps its Big Idea link: research of an idea is owner-only again.
  await unlinkResearchFromRemovedProject(scope.organizationId, loaded.project.id, scope.actorId);
  syncCalendarsSoon(scope.organizationId, scope.actorId);
}

/**
 * The project's launch event (one Sales event per project): made once when the project is past the Idea stage and
 * has a launch or targeted date (never re-made after someone deletes it); while it exists, its name, date, publication
 * and host gurus follow the project. Hosts are registry guru links (calendar_event_gurus), set through the Calendar's
 * registry helpers. Returns the new event's id when one was made.
 */
export async function syncProjectLaunchEvent(scope: ProjectScope, projectId: string): Promise<string | null> {
  const loaded = await loadProject(scope.organizationId, projectId);
  if (!loaded) return null;
  const p = loaded.project;
  const db = tenantDb(scope.organizationId);
  const day = projectDate(p).day;
  if (!day) return null;
  const name = loaded.promo.title;
  const guruIds = await launchGuruIds(loaded);
  const publicationId = loaded.publication?.id ?? null;
  const eventAudit = (action: string, eventId: string, metadata: Record<string, unknown>) =>
    appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action, targetType: "calendar_event", targetId: eventId, metadata: { ...metadata, promoProjectId: p.id, launchEvent: true } as Prisma.InputJsonValue });
  if (!p.launchEventCreated) {
    if (!projectSchedulable(loaded.stage, loaded.stages)) return null;
    const options = await loadOptions(scope.organizationId, p.brandId);
    const event = await db.calendarEvent.create({
      data: {
        organizationId: scope.organizationId,
        brandId: p.brandId,
        name,
        eventType: "Sales event",
        format: launchFormat(p.format),
        stage: options["event.stage"][0] ?? "Idea",
        eventDate: fromDay(day),
        offer: loaded.publication?.code ?? null,
        publicationId,
        promoProjectId: p.id,
        createdById: scope.actorId,
        updatedById: scope.actorId,
      },
      select: { id: true },
    });
    // Claim the flag only if nobody else did, so two saves never make two launch events.
    const claimed = await db.promoProject.updateMany({ where: { id: p.id, launchEventCreated: false }, data: { launchEventCreated: true, launchEventId: event.id } });
    if (!claimed.count) {
      await db.calendarEvent.deleteMany({ where: { id: event.id } });
      return null;
    }
    if (guruIds.length) await setEventGurus(scope.organizationId, [event.id], guruIds);
    await eventAudit("calendar.event.created", event.id, { eventDate: day, publicationId, guruIds });
    await db.promoProjectActivity.create({ data: { organizationId: scope.organizationId, projectId: p.id, kind: "updated", field: "Launch event", toValue: day, note: `Launch event added for ${day}`, actorId: scope.actorId } });
    return event.id;
  }
  if (!p.launchEventId) return null;
  const event = await db.calendarEvent.findFirst({ where: { id: p.launchEventId, deletedAt: null }, select: { id: true, name: true, eventDate: true, publicationId: true } });
  if (!event) return null;
  const currentGurus = (await eventGuruIds(scope.organizationId, [event.id])).get(event.id) ?? [];
  const gurusChanged = currentGurus.join("\n") !== guruIds.join("\n");
  const changed = [
    event.name !== name ? "name" : null,
    toDay(event.eventDate) !== day ? "eventDate" : null,
    event.publicationId !== publicationId ? "publicationId" : null,
    gurusChanged ? "gurus" : null,
  ].filter((f): f is string => Boolean(f));
  if (!changed.length) return null;
  await db.calendarEvent.updateMany({ where: { id: event.id, deletedAt: null }, data: { name, eventDate: fromDay(day), publicationId, updatedById: scope.actorId } });
  if (gurusChanged) await setEventGurus(scope.organizationId, [event.id], guruIds);
  await eventAudit("calendar.event.updated", event.id, { changed, publicationId, guruIds });
  // A Webinar Room whose countdown follows the launch event gets its new day.
  if (changed.includes("eventDate")) pushEventStartLater(scope.organizationId, [event.id], scope.actorId);
  return null;
}

/**
 * The launch event's host gurus (registry ids): the gurus picked on the promo, else the gurus linked to its
 * publication in the registry (ispy_guru_publications).
 */
async function launchGuruIds(loaded: LoadedProject): Promise<string[]> {
  if (loaded.gurus.length) return loaded.gurus.map((g) => g.id).slice(0, 10);
  if (!loaded.publication) return [];
  return (await publicationGurus([loaded.publication.id])).map((g) => g.id).slice(0, 10);
}
