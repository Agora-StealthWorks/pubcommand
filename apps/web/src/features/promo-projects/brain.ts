import { appendOrgAudit, tenantDb } from "@pubcommand/db";
import { after } from "next/server";
import { projectBrainNote } from "../../../../../modules/editorial/brain";
import { teachBrain } from "../brain/teach";
import { refreshProjectResearchNotes } from "../research/server";
import { loadProject } from "./data";

/**
 * A project's Brain note key: the old calendar promo's key (`calendar-promo:<id>`) for a project the switch-over made,
 * so there is one note per real thing, else `promo-project:<id>`.
 */
export function projectNoteRef(project: { id: string; legacyCalendarPromoId: string | null }): string {
  return project.legacyCalendarPromoId ? `calendar-promo:${project.legacyCalendarPromoId}` : `promo-project:${project.id}`;
}

/**
 * Retire notes (the Brain's soft delete, as Delete in the Brain does: the note can be restored, and a later teach
 * brings it back). Audited one row per note. Returns how many were retired.
 */
async function retireNotes(organizationId: string, refs: string[], actorId: string | null, why: string): Promise<number> {
  if (!refs.length) return 0;
  const db = tenantDb(organizationId);
  const notes = await db.knowledgePage.findMany({ where: { sourceRef: { in: refs }, deletedAt: null }, select: { id: true } });
  if (!notes.length) return 0;
  await db.knowledgePage.updateMany({ where: { id: { in: notes.map((n) => n.id) }, deletedAt: null }, data: { deletedAt: new Date() } });
  for (const note of notes) {
    await appendOrgAudit(organizationId, { actorId, action: "brain.note.retired", targetType: "knowledge_page", targetId: note.id, metadata: { why } });
  }
  return notes.length;
}

/**
 * The Brain note of one promo project (brand Brain, folder "Marketing Calendar"; key from projectNoteRef), written or
 * refreshed after each change. Planning facts only (stage, publication, gurus, copywriters, dates, notes): never draft
 * copy. While the promo is a draft nothing about it is in the Brain (docs/DATA-MODEL.md): its note is retired, and
 * it comes back once the promo is live.
 */
export async function teachProject(input: { organizationId: string; projectId: string; actorId: string | null }): Promise<"taught" | "retired" | "skipped"> {
  try {
    const loaded = await loadProject(input.organizationId, input.projectId);
    if (!loaded) return "skipped";
    const p = loaded.project;
    const ref = projectNoteRef(p);
    // The project's research follows the promo: kept out of the Brain while it is a draft, taught once it is live.
    await refreshProjectResearchNotes(input.organizationId, input.projectId, input.actorId).catch((error) => console.error("[promo-projects] research notes", error));
    if (loaded.promo.lifecycle === "draft") {
      await retireNotes(input.organizationId, [ref], input.actorId, "draft promo");
      return "retired";
    }
    const note = projectBrainNote({
      title: loaded.promo.title,
      stage: loaded.stage.name,
      format: p.format,
      publicationCode: loaded.publication?.code ?? null,
      publicationName: loaded.publication?.name ?? null,
      registryPublicationId: loaded.publication?.id ?? null,
      gurus: loaded.gurus.map((g) => g.name),
      copywriters: p.people.filter((x) => x.role === "copywriter").map((x) => loaded.names.get(x.userId) ?? "").filter(Boolean),
      launchDate: p.launchDate,
      launchEstimated: p.launchEstimated,
      targetedDate: p.targetedDate,
      notes: p.notes,
    });
    await teachBrain({
      organizationId: input.organizationId,
      brandId: p.brandId,
      sourceRef: ref,
      title: note.title,
      body: note.body,
      folder: "Marketing Calendar",
      source: "marketing-calendar",
      actorId: input.actorId,
    });
    return "taught";
  } catch (error) {
    console.error("[promo-projects] could not teach the Brain about a project", error);
    return "skipped";
  }
}

/** Teach after the response (the save never waits on the Brain). */
export function teachProjectLater(organizationId: string, projectId: string, actorId: string | null): void {
  after(() => teachProject({ organizationId, projectId, actorId }));
}


/**
 * Once, after the switch-over (boot): retire the old calendar promo notes (`calendar-promo:<id>`) whose project's promo
 * is a draft. Cheap when there is nothing to do; a note already retired is left alone.
 */
export async function retireDraftCalendarPromoNotes(organizationId: string): Promise<number> {
  const db = tenantDb(organizationId);
  const notes = await db.knowledgePage.findMany({ where: { sourceRef: { startsWith: "calendar-promo:" }, deletedAt: null }, select: { sourceRef: true }, take: 5000 });
  if (!notes.length) return 0;
  const legacyIds = notes.map((n) => n.sourceRef!.slice("calendar-promo:".length));
  // draft-promos: finds the projects whose promo is still a draft, to take their notes out of the Brain.
  const drafts = await db.promoProject.findMany({ where: { legacyCalendarPromoId: { in: legacyIds }, promo: { lifecycle: "draft" } }, select: { legacyCalendarPromoId: true } });
  return retireNotes(organizationId, drafts.map((d) => `calendar-promo:${d.legacyCalendarPromoId}`), null, "draft promo after the switch-over");
}
