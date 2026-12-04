import { after } from "next/server";
import { projectBrainNote } from "../../../../../modules/editorial/brain";
import { teachBrain } from "../brain/teach";
import { loadProject } from "./data";

/**
 * The Brain note of one promo project (`promo-project:<id>`, the brand's Brain, folder "Marketing Calendar"), written
 * or refreshed after each change, the way calendar promos taught it before. Planning facts only (stage, publication,
 * gurus, copywriters, dates, notes): never draft copy. A project whose promo is still a draft is not taught: nothing
 * from a draft promo reaches the Brain (docs/DATA-MODEL.md); its note is written once the promo is live.
 */
export async function teachProject(input: { organizationId: string; projectId: string; actorId: string | null }): Promise<"taught" | "skipped"> {
  try {
    const loaded = await loadProject(input.organizationId, input.projectId);
    if (!loaded || loaded.promo.lifecycle === "draft") return "skipped";
    const p = loaded.project;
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
      sourceRef: `promo-project:${p.id}`,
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

