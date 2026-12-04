"use server";

import { appendOrgAudit, tenantDb } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { assertAgentMay } from "@/lib/auth";
import { projectFor, researchContext, type ResearchViewer } from "./context";
import { removesLink, reopenedNotice, setResearchLinks, type LinkChange } from "./links";

/** Research links from the research form, a Big Idea's Research card and a promo project's Research card. */

function text(formData: FormData, key: string, max = 300): string {
  return String(formData.get(key) ?? "").trim().slice(0, max);
}

/** Only our own pages, never an outside address. */
function safeBack(formData: FormData, fallback: string): string {
  const back = text(formData, "back", 300);
  return /^\/(research|copy-tools|editorial)(\/|\?|$)/.test(back) ? back : fallback;
}

function go(path: string, message: { error?: string; notice?: string }): never {
  const params = new URLSearchParams();
  if (message.error) params.set("error", message.error);
  if (message.notice) params.set("notice", message.notice);
  redirect(`${path}${path.includes("?") ? "&" : "?"}${params}`);
}

async function viewerOrBack(back: string): Promise<ResearchViewer> {
  const context = await researchContext();
  if (!context.ok) go(back, { error: context.error });
  return context.viewer;
}

/** A form field that is present: "" clears the link, an id sets it; a missing field leaves the link alone. */
function linkField(formData: FormData, key: string): string | null | undefined {
  if (!formData.has(key)) return undefined;
  return text(formData, key, 40) || null;
}

async function apply(viewer: ResearchViewer, projectId: string, change: LinkChange, back: string, done: string) {
  const found = await projectFor(viewer, projectId);
  if (!found) go(back, { error: "That research project no longer exists, or you cannot open it." });
  // Unlinking counts as removing for AI agents (their level must allow deletes).
  if (removesLink(found.project, change)) await assertAgentMay("delete", "research");
  const result = await setResearchLinks(viewer, found, change);
  if (!result.ok) go(back, { error: result.error });
  if (!result.changed.length) go(back, { notice: "Nothing changed." });
  if (result.ownerOnly && viewer.userId !== (found.project.idea?.ownerId ?? found.project.ownerId)) {
    // Someone else (an admin) made it owner-only: they can no longer open it, so not back to its page.
    go(/^\/research\//.test(back) ? "/research" : back, { notice: `${done} Now only its owner can see it, until the idea's copy platform is sent.` });
  }
  const extra = result.ownerOnly ? " Only you can see it until the idea's copy platform is sent." : result.reopened ? ` ${reopenedNotice(result.reopened)}` : "";
  go(back, { notice: `${done}${extra}` });
}

/** The research form's "Big idea" and "Promo project" pickers (Sharing & settings). */
export async function saveResearchLinks(formData: FormData) {
  const projectId = text(formData, "projectId", 40);
  const back = safeBack(formData, `/research/${projectId}?tab=settings`);
  const viewer = await viewerOrBack(back);
  await apply(viewer, projectId, { ideaId: linkField(formData, "ideaId"), promoProjectId: linkField(formData, "promoProjectId") }, back, "Links saved.");
}

/** "Link research" on a Big Idea or a promo project. */
export async function linkResearch(formData: FormData) {
  const projectId = text(formData, "researchId", 40);
  const ideaId = text(formData, "ideaId", 40);
  const promoProjectId = text(formData, "promoProjectId", 40);
  const back = safeBack(formData, "/research");
  const viewer = await viewerOrBack(back);
  if (!projectId) go(back, { error: "Pick a research project." });
  await apply(viewer, projectId, ideaId ? { ideaId } : { promoProjectId: promoProjectId || null }, back, "Research linked.");
}

/** ✕ on a Research card: takes the research off this idea or project (the research itself stays). */
export async function unlinkResearch(formData: FormData) {
  await assertAgentMay("delete", "research");
  const projectId = text(formData, "researchId", 40);
  const back = safeBack(formData, "/research");
  const viewer = await viewerOrBack(back);
  const which = text(formData, "which", 20);
  await apply(viewer, projectId, which === "idea" ? { ideaId: null } : { promoProjectId: null }, back, "Research unlinked. The research project itself is kept.");
}

/** "New research for this project" on a promo project: a research project linked to it from the start. */
export async function newResearchForProject(formData: FormData) {
  const promoProjectId = text(formData, "promoProjectId", 40);
  const back = safeBack(formData, `/editorial/promos/${promoProjectId}`);
  const viewer = await viewerOrBack(back);
  if (!viewer.canWrite) go(back, { error: "You need Research Extractor edit access to start a research project." });
  if (!viewer.canCalendar) go(back, { error: "You need Calendar access to link a promo project." });
  const name = text(formData, "name", 160);
  if (!name) go(back, { error: "Give the research project a name." });
  const db = tenantDb(viewer.organizationId);
  const target = /^[0-9a-f-]{36}$/i.test(promoProjectId) ? await db.promoProject.findFirst({ where: { id: promoProjectId, brandId: viewer.brandId, deletedAt: null }, select: { id: true } }) : null;
  if (!target) go(back, { error: "That promo project is not in this brand." });
  const project = await db.researchProject.create({
    data: { organizationId: viewer.organizationId, brandId: viewer.brandId, ownerId: viewer.userId, name, description: "", promoProjectId: target.id },
    select: { id: true },
  });
  await appendOrgAudit(viewer.organizationId, { actorId: viewer.actorId, action: "research.project.created", targetType: "research_project", targetId: project.id, metadata: { from: "promo_project", promoProjectId: target.id } });
  redirect(`/research/${project.id}?notice=${encodeURIComponent("Research project started for this promo project.")}`);
}
