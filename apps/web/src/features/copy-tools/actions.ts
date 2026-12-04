"use server";

import { appendOrgAudit, rawPrisma, tenantDb, withOrgContext, type Prisma } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { assertAgentMay } from "@/lib/auth";
import { readIdeaForm } from "../../../../../modules/copy-tools/ideas";
import {
  TITLE_MAX,
  readPlatformForm,
  readSections,
} from "../../../../../modules/copy-tools/platform";
import { copyToolsContext, type CopyViewer } from "./context";
import { brandPublications, findIdea, findPlatform, publicationGurus } from "./data";
import { sendPlatform } from "./send";

function text(formData: FormData, key: string, max = 300): string {
  return String(formData.get(key) ?? "").trim().slice(0, max);
}

function go(path: string, message?: { error?: string; notice?: string }): never {
  const params = new URLSearchParams();
  if (message?.error) params.set("error", message.error);
  if (message?.notice) params.set("notice", message.notice);
  const query = params.toString();
  redirect(query ? `${path}${path.includes("?") ? "&" : "?"}${query}` : path);
}

async function writer(back: string): Promise<CopyViewer> {
  const context = await copyToolsContext();
  if (!context.ok) go("/copy-tools", { error: context.error });
  if (!context.viewer.canWrite) go(back, { error: "You can look at Copy tools but not add or change anything. Ask an admin for Copy tools edit access." });
  return context.viewer;
}

function audit(viewer: CopyViewer, action: string, targetType: string, targetId: string, metadata?: Record<string, unknown>) {
  return appendOrgAudit(viewer.organizationId, { actorId: viewer.actorId, action, targetType, targetId, ...(metadata ? { metadata: metadata as Prisma.InputJsonValue } : {}) });
}

async function checkPublication(viewer: CopyViewer, publicationId: string | null, back: string): Promise<void> {
  if (!publicationId) return;
  const pubs = await brandPublications(viewer);
  if (!pubs.some((p) => p.id === publicationId)) go(back, { error: "Pick one of this brand's publications." });
}

// ---------------------------------------------------------------------------
// Big ideas (private to their owner)
// ---------------------------------------------------------------------------

export async function createIdea(formData: FormData) {
  const viewer = await writer("/copy-tools");
  const { value, error } = readIdeaForm((key) => formData.get(key));
  if (error) go("/copy-tools", { error });
  await checkPublication(viewer, value.publicationId, "/copy-tools");
  const idea = await tenantDb(viewer.organizationId).copyIdea.create({
    data: { organizationId: viewer.organizationId, brandId: viewer.brandId, ownerId: viewer.userId, title: value.title, body: value.body, publicationId: value.publicationId, status: "new" },
    select: { id: true },
  });
  // Ideas are private: the audit row names the record only, never its words.
  await audit(viewer, "copy_idea.created", "copy_idea", idea.id);
  go("/copy-tools", { notice: "Idea saved. Only you can see it." });
}

export async function updateIdea(formData: FormData) {
  const viewer = await writer("/copy-tools");
  const idea = await findIdea(viewer, text(formData, "ideaId", 40));
  if (!idea) go("/copy-tools", { error: "That idea no longer exists." });
  const { value, error } = readIdeaForm((key) => formData.get(key));
  if (error) go(`/copy-tools?edit=${idea.id}`, { error });
  await checkPublication(viewer, value.publicationId, "/copy-tools");
  await tenantDb(viewer.organizationId).copyIdea.updateMany({
    where: { id: idea.id, ownerId: viewer.userId },
    data: { title: value.title, body: value.body, publicationId: value.publicationId, status: value.status },
  });
  await audit(viewer, "copy_idea.updated", "copy_idea", idea.id);
  go("/copy-tools", { notice: "Idea updated." });
}

export async function setIdeaStatus(formData: FormData) {
  const viewer = await writer("/copy-tools");
  const idea = await findIdea(viewer, text(formData, "ideaId", 40));
  if (!idea) go("/copy-tools", { error: "That idea no longer exists." });
  const status = text(formData, "status", 20);
  if (!["new", "exploring", "parked"].includes(status)) go("/copy-tools", { error: "Pick a status." });
  await tenantDb(viewer.organizationId).copyIdea.updateMany({ where: { id: idea.id, ownerId: viewer.userId }, data: { status } });
  await audit(viewer, "copy_idea.status", "copy_idea", idea.id, { status });
  go("/copy-tools");
}

export async function deleteIdea(formData: FormData) {
  await assertAgentMay("delete", "copy-tools");
  const viewer = await writer("/copy-tools");
  const idea = await findIdea(viewer, text(formData, "ideaId", 40));
  if (!idea) go("/copy-tools", { error: "That idea no longer exists." });
  await tenantDb(viewer.organizationId).copyIdea.updateMany({ where: { id: idea.id, ownerId: viewer.userId }, data: { deletedAt: new Date() } });
  await audit(viewer, "copy_idea.deleted", "copy_idea", idea.id);
  go("/copy-tools", { notice: "Idea deleted." });
}

/** "Create research project" on an idea: a Research Extractor project linked to it (private to its owner, as always). */
export async function researchFromIdea(formData: FormData) {
  const viewer = await writer("/copy-tools");
  if (!viewer.canResearchWrite) go("/copy-tools", { error: "You need Research Extractor edit access to start a research project." });
  const idea = await findIdea(viewer, text(formData, "ideaId", 40));
  if (!idea) go("/copy-tools", { error: "That idea no longer exists." });
  const db = tenantDb(viewer.organizationId);
  // An idea whose copy platform was already sent: the research goes straight to its promo project.
  const sent = await db.copyPlatform.findFirst({ where: { ideaId: idea.id, status: "sent", deletedAt: null, project: { is: { deletedAt: null } } }, orderBy: { sentAt: "asc" }, select: { projectId: true } });
  const project = await db.researchProject.create({
    data: { organizationId: viewer.organizationId, brandId: viewer.brandId, ownerId: viewer.userId, name: idea.title.slice(0, 160), description: "", ideaId: idea.id, promoProjectId: sent?.projectId ?? null },
    select: { id: true },
  });
  await appendOrgAudit(viewer.organizationId, {
    actorId: viewer.actorId,
    action: "research.project.created",
    targetType: "research_project",
    targetId: project.id,
    metadata: { from: "copy_idea", ideaId: idea.id, ...(sent?.projectId ? { promoProjectId: sent.projectId } : {}) },
  });
  go(`/research/${project.id}`, { notice: sent?.projectId ? "Research project started for your idea's promo project." : "Research project started for your idea. Only you can see it until the idea's copy platform is sent." });
}

// ---------------------------------------------------------------------------
// Copy platforms
// ---------------------------------------------------------------------------

/** "Create copy platform" (from an idea, or blank): a new unsent platform, then its form. */
export async function newPlatform(formData: FormData) {
  const viewer = await writer("/copy-tools/platforms");
  const ideaId = text(formData, "ideaId", 40);
  const idea = ideaId ? await findIdea(viewer, ideaId) : null;
  if (ideaId && !idea) go("/copy-tools", { error: "That idea no longer exists." });
  const platform = await tenantDb(viewer.organizationId).copyPlatform.create({
    data: {
      organizationId: viewer.organizationId,
      brandId: viewer.brandId,
      authorId: viewer.userId,
      ideaId: idea?.id ?? null,
      status: "draft",
      workingTitle: idea?.title.slice(0, TITLE_MAX) ?? "",
      publicationId: idea?.publicationId ?? null,
      platformDate: new Date(new Date().toISOString().slice(0, 10)),
      sections: { ...readSections({}), copywriterUserId: viewer.userId, premise: idea?.body ?? "" },
    },
    select: { id: true },
  });
  await audit(viewer, "copy_platform.created", "copy_platform", platform.id, idea ? { from: "copy_idea" } : undefined);
  go(`/copy-tools/platforms/${platform.id}`);
}

/** "New version" of a sent platform: a copy of its sections on the same project, to change and send as v2, v3… */
export async function newVersion(formData: FormData) {
  const viewer = await writer("/copy-tools/platforms");
  const source = await findPlatform(viewer, text(formData, "platformId", 40));
  if (!source || source.status !== "sent" || !source.projectId) go("/copy-tools/platforms", { error: "Pick a sent platform to start a new version." });
  const existing = await tenantDb(viewer.organizationId).copyPlatform.findFirst({
    where: { projectId: source.projectId, status: "draft", authorId: viewer.userId, deletedAt: null },
    select: { id: true },
  });
  if (existing) go(`/copy-tools/platforms/${existing.id}`, { notice: "You already have an unsent version of this platform." });
  const platform = await tenantDb(viewer.organizationId).copyPlatform.create({
    data: {
      organizationId: viewer.organizationId,
      brandId: viewer.brandId,
      authorId: viewer.userId,
      ideaId: source.ideaId,
      projectId: source.projectId,
      status: "draft",
      platformDate: new Date(new Date().toISOString().slice(0, 10)),
      sections: readSections(source.sections) as unknown as Prisma.InputJsonValue,
    },
    select: { id: true },
  });
  await audit(viewer, "copy_platform.created", "copy_platform", platform.id, { from: "new_version", projectId: source.projectId });
  go(`/copy-tools/platforms/${platform.id}`);
}

export async function savePlatform(formData: FormData) {
  const viewer = await writer("/copy-tools/platforms");
  const platformId = text(formData, "platformId", 40);
  const platform = await findPlatform(viewer, platformId);
  const back = `/copy-tools/platforms/${platformId}`;
  if (!platform) go("/copy-tools/platforms", { error: "That platform no longer exists." });
  if (platform.status !== "draft" || platform.authorId !== viewer.userId) go(back, { error: "Only the person writing an unsent platform can change it." });
  const input = readPlatformForm((key) => formData.get(key), (key) => formData.getAll(key));
  const db = tenantDb(viewer.organizationId);
  if (!platform.projectId) {
    await checkPublication(viewer, input.publicationId, back);
    if (input.guruIds.length) {
      const pubs = await brandPublications(viewer);
      const allowed = new Set((await publicationGurus(pubs.map((p) => p.id))).map((g) => g.id));
      if (input.guruIds.some((id) => !allowed.has(id))) go(back, { error: "Pick gurus linked to this brand's publications." });
    }
  }
  await db.copyPlatform.updateMany({
    where: { id: platform.id, status: "draft", authorId: viewer.userId },
    data: {
      // A new version reads its title and publication from its promo (CHECK: a platform with a project holds none).
      ...(platform.projectId ? {} : { workingTitle: input.workingTitle, publicationId: input.publicationId }),
      platformDate: input.platformDate ? new Date(input.platformDate) : null,
      sections: input.sections as unknown as Prisma.InputJsonValue,
    },
  });
  if (!platform.projectId) {
    await withOrgContext(rawPrisma(), viewer.organizationId, async (tx) => {
      await tx.copyPlatformGuru.deleteMany({ where: { platformId: platform.id } });
      if (input.guruIds.length) {
        await tx.copyPlatformGuru.createMany({ data: input.guruIds.map((guruId) => ({ organizationId: viewer.organizationId, platformId: platform.id, guruId })), skipDuplicates: true });
      }
    });
  }
  await audit(viewer, "copy_platform.updated", "copy_platform", platform.id);
  if (text(formData, "next", 10) === "review") go(`${back}/send`);
  go(back, { notice: "Saved." });
}

export async function deletePlatform(formData: FormData) {
  await assertAgentMay("delete", "copy-tools");
  const viewer = await writer("/copy-tools/platforms");
  const platform = await findPlatform(viewer, text(formData, "platformId", 40));
  if (!platform) go("/copy-tools/platforms", { error: "That platform no longer exists." });
  if (platform.status !== "draft" || platform.authorId !== viewer.userId) go(`/copy-tools/platforms/${platform.id}`, { error: "Only an unsent platform can be deleted, by the person writing it." });
  await tenantDb(viewer.organizationId).copyPlatform.updateMany({ where: { id: platform.id, status: "draft", authorId: viewer.userId }, data: { deletedAt: new Date() } });
  await audit(viewer, "copy_platform.deleted", "copy_platform", platform.id);
  go("/copy-tools/platforms", { notice: "Unsent platform deleted." });
}

export async function sendPlatformAction(formData: FormData) {
  const viewer = await writer("/copy-tools/platforms");
  const platformId = text(formData, "platformId", 40);
  const platform = await findPlatform(viewer, platformId);
  if (!platform) go("/copy-tools/platforms", { error: "That platform no longer exists." });
  const result = await sendPlatform(viewer, platform, {
    subject: text(formData, "subject", 300),
    body: text(formData, "body", 8000),
    extraRecipients: text(formData, "extraRecipients", 4000),
  });
  if (!result.ok) go(`/copy-tools/platforms/${platformId}/send`, { error: result.error });
  const emailNote =
    result.email === "sent"
      ? "The email went out."
      : result.email === "logged"
        ? "The email was not sent: connect your organization's Resend key in Settings → Email."
        : `The email failed (${result.emailReason ?? "unknown reason"}); download the Word document and send it yourself.`;
  go(`/copy-tools/platforms/${platformId}`, {
    ...(result.email === "failed" ? { error: `Platform v${result.versionNo} sent and the promo project ${result.versionNo === 1 ? "created" : "updated"}. ${emailNote}` } : {}),
    ...(result.email !== "failed" ? { notice: `Platform v${result.versionNo} sent${result.versionNo === 1 ? " and the promo project created" : ""}. ${emailNote}` } : {}),
  });
}
