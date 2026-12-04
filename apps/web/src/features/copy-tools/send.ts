import { renderEmailLayout } from "@pubcommand/core";
import { appendOrgAudit, rawPrisma, tenantDb, withOrgContext } from "@pubcommand/db";
import { sendOrgEmail } from "../email/org-email";
import {
  PLATFORM_EMAIL_KIND,
  cleanRecipients,
  displayDate,
  effectivePlatformTemplate,
  mergePlatformText,
  missingForSend,
  platformFilename,
  startStage,
  type PlatformEmailTemplate,
} from "../../../../../modules/copy-tools/platform";
import { effectiveStages } from "../../../../../modules/editorial/projects";
import type { CopyViewer } from "./context";
import {
  brandPublications,
  copywriterOptions,
  findPlatform,
  guruNames,
  memberNames,
  platformGuruIds,
  platformIdentity,
  publicationGurus,
  publicationNames,
  sectionsOf,
  type LoadedPlatform,
} from "./data";
import { platformDocx } from "./docx";
import { refreshBrainNote } from "../research/server";

/**
 * The copy platform email (Settings → Calendar): the brand's own template when it has one, else the organization
 * default (brand null), else the built-in wording. Pass brandId null for the organization default itself.
 * `source` says which one is in effect; `saved` whether the one asked for (brand or default) has its own row.
 */
export async function loadPlatformTemplate(
  organizationId: string,
  brandId: string | null,
): Promise<PlatformEmailTemplate & { saved: boolean; source: "brand" | "organization" | "built-in" }> {
  const rows = await tenantDb(organizationId).calendarEmailTemplate.findMany({ where: { kind: PLATFORM_EMAIL_KIND, OR: [{ brandId: null }, ...(brandId ? [{ brandId }] : [])] } });
  const own = brandId ? rows.find((r) => r.brandId === brandId) : undefined;
  const fallback = rows.find((r) => r.brandId === null);
  const row = own ?? fallback;
  return { ...effectivePlatformTemplate(row), saved: Boolean(brandId ? own : fallback), source: own ? "brand" : fallback ? "organization" : "built-in" };
}

/** Names and merge values for a platform (the review page, the email and the Word document). */
export async function platformView(viewer: CopyViewer, platform: LoadedPlatform) {
  const sections = sectionsOf(platform);
  const identity = platformIdentity(platform);
  const guruIds = await platformGuruIds(viewer, platform);
  const [pubs, gurus, people, outside] = await Promise.all([
    publicationNames([identity.publicationId]),
    guruNames(guruIds),
    memberNames(viewer, [sections.copywriterUserId, platform.authorId]),
    guruNames(sections.outsideCopywriterGuruId ? [sections.outsideCopywriterGuruId] : []),
  ]);
  const publication = identity.publicationId ? pubs.get(identity.publicationId) : undefined;
  const copywriter = [sections.copywriterUserId ? people.get(sections.copywriterUserId) : null, sections.outsideCopywriterGuruId ? outside.get(sections.outsideCopywriterGuruId) : null].filter(Boolean).join(", ");
  const nextVersion = platform.status === "sent" ? platform.versionNo : platform.projectId ? null : 1;
  return {
    sections,
    title: identity.title,
    publicationId: identity.publicationId,
    publication: publication ? `${publication.name}${publication.code ? ` (${publication.code})` : ""}` : "",
    publicationCode: publication?.code ?? publication?.name ?? "",
    gurus: guruIds.map((id) => gurus.get(id)).filter((n): n is string => Boolean(n)),
    copywriter,
    authorName: platform.authorId ? people.get(platform.authorId) ?? "" : "",
    versionNo: nextVersion,
  };
}

export type PlatformViewData = Awaited<ReturnType<typeof platformView>>;

export function mergeValues(view: PlatformViewData, extra: { senderName: string; brandName: string; platformLink: string; versionNo: number | null }): Record<string, string> {
  return {
    promoTitle: view.title,
    publication: view.publicationCode || view.publication,
    copywriter: view.copywriter,
    gurus: view.gurus.join(", "),
    format: view.sections.format,
    premise: view.sections.premise,
    version: extra.versionNo && extra.versionNo > 1 ? `v${extra.versionNo}` : "",
    senderName: extra.senderName,
    brandName: extra.brandName,
    platformLink: extra.platformLink,
  };
}

export function platformLink(viewer: CopyViewer, platformId: string): string {
  // Through /open, which switches to the platform's brand first (a recipient may be working in another brand).
  return `${viewer.origin.replace(/\/$/, "")}/copy-tools/platforms/${platformId}/open`;
}

export type SendResult = { ok: true; projectId: string; versionNo: number; email: "sent" | "logged" | "failed"; emailReason?: string } | { ok: false; error: string };

class Refused extends Error {}

/**
 * Sends a copy platform. The first send creates the promo (lifecycle 'draft', own organization only, never in the
 * Brain) and its promo project, moves the platform's title, publication and gurus to the promo, and links the
 * idea's research projects to the new project. A later version (v2, v3…) of a sent platform is numbered on its
 * project. Then the Word document is emailed through the organization's own Resend set-up.
 */
export async function sendPlatform(
  viewer: CopyViewer,
  platform: LoadedPlatform,
  input: { subject: string; body: string; extraRecipients: string },
): Promise<SendResult> {
  if (platform.status !== "draft") return { ok: false, error: "This platform was already sent. Start a new version to send it again." };
  if (platform.authorId !== viewer.userId) return { ok: false, error: "Only the person writing this platform can send it." };
  const sections = sectionsOf(platform);
  const missing = missingForSend({ workingTitle: platform.workingTitle, publicationId: platform.publicationId, sections, hasProject: Boolean(platform.projectId) });
  if (missing.length) return { ok: false, error: `Fill in before sending: ${missing.join(", ")}.` };

  // Ids must be this brand's records (the composite foreign keys are only the backstop).
  const guruIds = platform.gurus.map((g) => g.guruId);
  const pubs = platform.projectId ? [] : await brandPublications(viewer);
  if (!platform.projectId) {
    const publication = pubs.find((p) => p.id === platform.publicationId);
    if (!publication) return { ok: false, error: "Pick one of this brand's publications." };
    const allowed = new Set((await publicationGurus(pubs.map((p) => p.id))).map((g) => g.id));
    if (guruIds.some((id) => !allowed.has(id))) return { ok: false, error: "A guru on this platform is not linked to this brand's publications. Pick the gurus again." };
  }
  if (sections.copywriterUserId && !(await copywriterOptions(viewer)).some((m) => m.userId === sections.copywriterUserId)) {
    return { ok: false, error: "The copywriter is no longer a member of this organization. Pick another one." };
  }

  const template = await loadPlatformTemplate(viewer.organizationId, viewer.brandId);
  const recipients = cleanRecipients([...template.recipients, input.extraRecipients]);
  if (recipients.invalid.length) return { ok: false, error: `Not an email address: ${recipients.invalid.slice(0, 3).join(", ")}.` };
  if (!recipients.valid.length) return { ok: false, error: "Add at least one recipient. (An admin can set the usual recipients in Settings → Calendar.)" };
  const subjectTemplate = input.subject.trim() || template.subject;
  const bodyTemplate = input.body.trim() || template.body;

  let projectId: string;
  let versionNo: number;
  let created = false;
  let promoId: string | null = null;
  let moved: { id: string; shareWithBrain: boolean }[] = [];
  try {
    const out = await withOrgContext(rawPrisma(), viewer.organizationId, async (tx) => {
      const now = new Date();
      if (platform.projectId) {
        // One version number at a time per project: two people sending new versions at once would both pick the same.
        await tx.$queryRaw`SELECT id FROM promo_projects WHERE id = ${platform.projectId}::uuid FOR UPDATE`;
        const sent = await tx.copyPlatform.findMany({ where: { projectId: platform.projectId, status: "sent" }, select: { versionNo: true } });
        const next = Math.max(0, ...sent.map((p) => p.versionNo ?? 0)) + 1;
        const claimed = await tx.copyPlatform.updateMany({
          where: { id: platform.id, status: "draft", authorId: viewer.userId },
          data: { status: "sent", versionNo: next, sentAt: now, sentById: viewer.userId },
        });
        if (claimed.count !== 1) throw new Refused("This platform was already sent.");
        await tx.promoProjectActivity.create({
          data: { organizationId: viewer.organizationId, projectId: platform.projectId, kind: "platform_sent", toValue: `v${next}`, actorId: viewer.actorId },
        });
        return { projectId: platform.projectId, promoId: null as string | null, versionNo: next, created: false, research: [] as { id: string; shareWithBrain: boolean }[] };
      }

      // The brand's own stage list when it has one, else the organization default (never mixed).
      const stageRows = await tx.promoProjectStage.findMany({
        where: { organizationId: viewer.organizationId },
        select: { id: true, brandId: true, name: true, sortOrder: true, isClosed: true, isLaunch: true },
      });
      const stage = startStage(effectiveStages(stageRows, viewer.brandId));
      if (!stage) throw new Refused("This organization has no open promo project stages. An admin can add them in Settings → Calendar.");
      const publication = pubs.find((p) => p.id === platform.publicationId)!;

      const promo = await tx.promo.create({
        data: {
          organizationId: viewer.organizationId,
          brandId: viewer.brandId,
          title: platform.workingTitle!.trim(),
          publicationRefId: publication.id,
          publisherRefId: publication.publisherId,
          registryLinkSource: "staff",
          ownership: "internal",
          source: "copy_platform",
          uploadedById: viewer.userId,
          lifecycle: "draft",
          visibility: "organization",
          visibilitySource: "draft",
        },
        select: { id: true },
      });
      const promoGurus = guruIds.map((guruId) => ({ organizationId: viewer.organizationId, promoId: promo.id, guruId, role: "guru", source: "staff" }));
      if (promoGurus.length) await tx.promoGuru.createMany({ data: promoGurus, skipDuplicates: true });

      const project = await tx.promoProject.create({
        data: {
          organizationId: viewer.organizationId,
          brandId: viewer.brandId,
          promoId: promo.id,
          stageId: stage.id,
          ownerId: viewer.userId,
          format: sections.format || null,
          createdById: viewer.actorId,
          updatedById: viewer.actorId,
        },
        select: { id: true },
      });
      if (sections.copywriterUserId) {
        await tx.promoProjectPerson.create({
          data: { organizationId: viewer.organizationId, projectId: project.id, userId: sections.copywriterUserId, role: "copywriter", createdById: viewer.actorId },
        });
      }
      await tx.promoProjectActivity.createMany({
        data: [
          { organizationId: viewer.organizationId, projectId: project.id, kind: "created", toValue: stage.name, actorId: viewer.actorId },
          { organizationId: viewer.organizationId, projectId: project.id, kind: "platform_sent", toValue: "v1", actorId: viewer.actorId },
        ],
      });
      // The platform now reads its title, publication and gurus from the promo (CHECK: a platform with a project holds none).
      const claimed = await tx.copyPlatform.updateMany({
        where: { id: platform.id, status: "draft", authorId: viewer.userId, projectId: null },
        data: { status: "sent", versionNo: 1, sentAt: now, sentById: viewer.userId, projectId: project.id, workingTitle: null, publicationId: null },
      });
      if (claimed.count !== 1) throw new Refused("This platform was already sent.");
      await tx.copyPlatformGuru.deleteMany({ where: { platformId: platform.id } });
      let research: { id: string; shareWithBrain: boolean }[] = [];
      if (platform.ideaId) {
        // The idea's research follows it to the project (same transaction): it stops being owner-only and follows the
        // project's visibility from now on.
        research = await tx.researchProject.findMany({ where: { ideaId: platform.ideaId, promoProjectId: null, deletedAt: null }, select: { id: true, shareWithBrain: true } });
        if (research.length) await tx.researchProject.updateMany({ where: { id: { in: research.map((r) => r.id) }, promoProjectId: null }, data: { promoProjectId: project.id } });
      }
      return { projectId: project.id, promoId: promo.id as string | null, versionNo: 1, created: true, research };
    });
    projectId = out.projectId;
    promoId = out.promoId;
    versionNo = out.versionNo;
    created = out.created;
    moved = out.research;
  } catch (error) {
    if (error instanceof Refused) return { ok: false, error: error.message };
    // Two first sends racing past the claim would hit the one-project-per-promo or version keys: say so plainly.
    if ((error as { code?: string })?.code === "P2002") return { ok: false, error: "This platform or version was just sent by someone else. Refresh and try again." };
    throw error;
  }

  if (created && promoId) {
    await appendOrgAudit(viewer.organizationId, { actorId: viewer.actorId, action: "promo.created", targetType: "promo", targetId: promoId, metadata: { from: "copy_platform", lifecycle: "draft" } });
    await appendOrgAudit(viewer.organizationId, { actorId: viewer.actorId, action: "promo_project.created", targetType: "promo_project", targetId: projectId, metadata: { from: "copy_platform", platformId: platform.id } });
  }
  for (const r of moved) {
    await appendOrgAudit(viewer.organizationId, { actorId: viewer.actorId, action: "research.promo_project.linked", targetType: "research_project", targetId: r.id, metadata: { promoProjectId: projectId, from: "copy_platform_sent" } });
    // The new project's promo is a draft, so research stays out of the Brain (any old note goes); it is taught at launch.
    if (r.shareWithBrain) await refreshBrainNote({ organizationId: viewer.organizationId, projectId: r.id, brand: { name: viewer.brand.name }, actorId: viewer.actorId }).catch((error) => console.error("[copy-tools] research Brain note", error));
  }
  await appendOrgAudit(viewer.organizationId, {
    actorId: viewer.actorId,
    action: "copy_platform.sent",
    targetType: "copy_platform",
    targetId: platform.id,
    metadata: { projectId, versionNo, recipients: recipients.valid.length },
  });

  // The email: the platform as it now stands (read again: its title and publication moved to the promo).
  const sent = await findPlatform(viewer, platform.id);
  if (!sent) return { ok: true, projectId, versionNo, email: "failed", emailReason: "The platform could not be read back." };
  const view = await platformView(viewer, sent);
  const values = mergeValues(view, { senderName: viewer.name, brandName: viewer.brand.name, platformLink: platformLink(viewer, platform.id), versionNo });
  const subject = mergePlatformText(subjectTemplate, values).replace(/\s+/g, " ").slice(0, 300);
  const text = mergePlatformText(bodyTemplate, values);
  const document = await platformDocx({
    date: displayDate(sent.platformDate ? sent.platformDate.toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10)),
    copywriter: view.copywriter,
    promoTitle: view.title,
    publication: view.publication,
    format: view.sections.format,
    gurus: view.gurus,
    sections: view.sections,
  });
  const layout = renderEmailLayout({
    senderName: viewer.brand.name,
    heading: `Copy platform: ${view.title}`,
    // One paragraph per line, so "Promo: … / Publication: …" lines stay on their own lines in the HTML email.
    paragraphs: text.split(/\n+/).map((line) => line.trim()).filter(Boolean),
    button: { label: "Open the copy platform", url: values.platformLink },
  });
  const result = await sendOrgEmail({
    organizationId: viewer.organizationId,
    brandId: viewer.brandId,
    publicationId: null,
    displayName: viewer.brand.name,
    to: recipients.valid,
    subject,
    html: layout.html,
    text,
    attachments: [{ filename: platformFilename(view.title, versionNo), content: document }],
    kind: "copy_platform",
  });
  return { ok: true, projectId, versionNo, email: result.status, ...(result.status === "failed" ? { emailReason: result.reason } : {}) };
}
