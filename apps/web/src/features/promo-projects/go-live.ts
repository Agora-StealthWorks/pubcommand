import { after } from "next/server";
import { appendOrgAudit, rawPrisma, tenantDb, withOrgContext, type Prisma } from "@pubcommand/db";
import { cleanForModel, wordCount } from "../promo-model/pipeline";
import { copyHash } from "../promo-model/readers/run";
import { syncCalendarsSoon } from "../calendar/sync/soon";
import { runPromoAnalysis } from "../promos/server";
import { teachProjectLater } from "./brain";
import type { LoadedProject } from "./data";
import { syncProjectLaunchEvent, type Fail, type ProjectScope } from "./records";

/**
 * Go Live: a project's draft promo becomes a live promo, in one transaction.
 *
 * - the promo's lifecycle becomes `live` and its visibility goes back to the default (visibility_source is no longer
 *   `draft`), so the rules for live promos apply;
 * - the chosen draft (else the newest) becomes the promo's live primary `promo_versions` row, with the same fields
 *   the Promo Analyzer's primary version gets (status live, is_primary, copy hash of the cleaned copy, word count,
 *   mail month), and the promo's copy, input type and file name; an uploaded file becomes the promo's source file;
 * - the project records the draft that went live and who launched it, opens its copy (copy_opened_at) and moves to
 *   the launch stage when asked (only from the stage the caller saw);
 * - its history and the audit log say so; afterwards the launch event follows the project, the Promo Analyzer
 *   analyzes the promo as it does an upload (status QUEUED, then runPromoAnalysis after the response: the review,
 *   the Promo Model score and the Brain), and teachProject teaches the Brain the project.
 *
 * Callers have checked that the person may read the drafts (draft-access.ts): only a draft reader launches.
 * Refused with a plain message when the project has no draft, or the promo is already live.
 */

const VERSION_SOURCE: Record<string, string> = { docx: "docx", pdf_text: "pdf_text", pasted: "pasted", tool: "pasted" };
const INPUT_TYPE: Record<string, string> = { docx: "docx", pdf_text: "pdf", pasted: "text", tool: "text" };

class Refused extends Error {}

/** Go Live publishes draft copy, so only someone who may read the drafts launches (draft-access.ts). */
export const NOT_A_DRAFT_READER = "Only the project's owner, the people on it or someone who can view promo drafts can make the promo live.";

export type GoLiveResult = { ok: true; label: string; versionId: string; movedTo: string | null };

export async function goLive(scope: ProjectScope, loaded: LoadedProject, input: { draftId: string | null; moveToLaunch: boolean; who: string; draftsVisible: boolean }): Promise<GoLiveResult | Fail> {
  if (!input.draftsVisible) return { ok: false, error: NOT_A_DRAFT_READER };
  if (loaded.promo.lifecycle !== "draft") return { ok: false, error: "This promo is already live." };
  const launch = loaded.stages.find((s) => s.isLaunch) ?? null;
  const moveTo = input.moveToLaunch && launch && launch.id !== loaded.stage.id ? launch : null;
  try {
    const out = await withOrgContext(rawPrisma(), scope.organizationId, async (tx) => {
      const draft = input.draftId
        ? await tx.promoDraft.findFirst({ where: { id: input.draftId, projectId: loaded.project.id, deletedAt: null }, include: { file: { select: { id: true } } } })
        : await tx.promoDraft.findFirst({ where: { projectId: loaded.project.id, deletedAt: null }, orderBy: { versionNo: "desc" }, include: { file: { select: { id: true } } } });
      if (!draft) throw new Refused(input.draftId ? "That draft no longer exists. Pick another." : "Upload a draft first: Go Live publishes a draft as the promo's copy.");
      // draft-promos: the project's own promo, read by id to make it live.
      const promo = await tx.promo.findFirst({ where: { id: loaded.promo.id }, select: { id: true, brandId: true, title: true, promoCode: true, mailMonth: true, lifecycle: true } });
      if (!promo || promo.lifecycle !== "draft") throw new Refused("This promo is already live.");
      const now = new Date();
      const inputType = INPUT_TYPE[draft.source] ?? "text";
      const filename = draft.filename ?? null;
      const launchMonth = loaded.project.launchDate ? new Date(`${loaded.project.launchDate.slice(0, 7)}-01T00:00:00Z`) : null;
      const mailMonth = promo.mailMonth ?? launchMonth;
      // Only a draft promo turns live here (two people clicking at once: the second is refused).
      const turned = await tx.promo.updateMany({
        where: { id: promo.id, lifecycle: "draft" },
        data: { lifecycle: "live", visibility: null, visibilitySource: "default", sourceText: draft.text, inputType, filename, mailMonth, analysisStatus: "QUEUED", analysisError: null },
      });
      if (!turned.count) throw new Refused("This promo is already live.");
      const clean = cleanForModel(draft.text, { promoCode: promo.promoCode, fileName: filename, title: promo.title });
      const version = await tx.promoVersion.create({
        data: {
          organizationId: scope.organizationId,
          brandId: promo.brandId,
          promoId: promo.id,
          label: "Primary copy",
          status: "live",
          isPrimary: true,
          source: VERSION_SOURCE[draft.source] ?? "pasted",
          text: draft.text,
          copyHash: copyHash(clean || draft.text),
          wordCount: wordCount(draft.text),
          mailMonth,
          createdById: scope.actorId,
        },
        select: { id: true },
      });
      await tx.promo.updateMany({ where: { id: promo.id }, data: { currentVersionId: version.id } });
      if (draft.file) {
        // Copied inside the database: a large file never passes through the server (or holds the transaction open).
        await tx.$executeRaw`INSERT INTO promo_files (id, organization_id, promo_id, kind, filename, mime_type, size, data)
          SELECT gen_random_uuid(), f.organization_id, ${promo.id}::uuid, 'source', f.filename, f.mime_type, f.size, f.data
          FROM promo_draft_files f WHERE f.id = ${draft.file.id}::uuid AND f.organization_id = ${scope.organizationId}::uuid`;
      }
      // The draft must still be there (and not live already): one removed since it was read is refused, rolling back.
      const marked = await tx.promoDraft.updateMany({ where: { id: draft.id, deletedAt: null, promoVersionId: null }, data: { promoVersionId: version.id } });
      if (!marked.count) throw new Refused(`${draft.label} was just removed. Pick another draft.`);
      // The stage move only from the stage the caller saw: someone who moved the project meanwhile wins.
      const stamped = await tx.promoProject.updateMany({
        where: { id: loaded.project.id, ...(moveTo ? { stageId: loaded.stage.id } : {}) },
        data: {
          launchedAt: now,
          launchedById: scope.actorId,
          liveDraftId: draft.id,
          updatedById: scope.actorId,
          copyOpenedAt: loaded.project.copyOpenedAt ?? now,
          ...(moveTo ? { stageId: moveTo.id, stageChangedAt: now } : {}),
        },
      });
      if (!stamped.count) throw new Refused("Someone just moved this project to another stage. Look again, then try once more.");
      if (moveTo) {
        await tx.promoProjectActivity.create({ data: { organizationId: scope.organizationId, projectId: loaded.project.id, kind: "stage_changed", field: "Stage", fromValue: loaded.stage.name, toValue: moveTo.name, actorId: scope.actorId } });
      }
      await tx.promoProjectActivity.create({
        data: { organizationId: scope.organizationId, projectId: loaded.project.id, kind: "launched", toValue: draft.label, note: `${input.who} made ${draft.label} live: the promo is live`, actorId: scope.actorId },
      });
      return { draftId: draft.id, label: draft.label, versionId: version.id, promoId: promo.id };
    });
    const actor = { actorId: scope.actorId };
    await appendOrgAudit(scope.organizationId, { ...actor, action: "promo.went_live", targetType: "promo", targetId: out.promoId, metadata: { projectId: loaded.project.id, draftId: out.draftId } });
    await appendOrgAudit(scope.organizationId, { ...actor, action: "promo_version.created", targetType: "promo_version", targetId: out.versionId, metadata: { promoId: out.promoId, status: "live", from: "promo_draft", draftId: out.draftId } });
    await appendOrgAudit(scope.organizationId, { ...actor, action: "promo_draft.published", targetType: "promo_draft", targetId: out.draftId, metadata: { projectId: loaded.project.id, versionId: out.versionId } });
    await appendOrgAudit(scope.organizationId, {
      ...actor,
      action: "promo_project.launched",
      targetType: "promo_project",
      targetId: loaded.project.id,
      metadata: { draftId: out.draftId, ...(moveTo ? { from: loaded.stage.name, to: moveTo.name } : {}) } as Prisma.InputJsonValue,
    });
    await syncProjectLaunchEvent(scope, loaded.project.id);
    teachProjectLater(scope.organizationId, loaded.project.id, scope.actorId);
    analyzePromoLater(scope.organizationId, out.promoId, scope.brandId, scope.actorId);
    syncCalendarsSoon(scope.organizationId, scope.actorId);
    return { ok: true, label: out.label, versionId: out.versionId, movedTo: moveTo?.name ?? null };
  } catch (error) {
    if (error instanceof Refused) return { ok: false, error: error.message };
    throw error;
  }
}

/** The Promo Analyzer's own analysis of the now-live promo, after the response (as an upload starts it). */
function analyzePromoLater(organizationId: string, promoId: string, brandId: string, actorId: string | null): void {
  after(async () => {
    const brand = await tenantDb(organizationId).brand.findFirst({ where: { id: brandId }, select: { id: true, name: true, niche: true, audience: true, complianceNotes: true } });
    if (brand) await runPromoAnalysis({ organizationId, promoId, brand, actorId });
  });
}
