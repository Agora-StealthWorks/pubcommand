import { appendOrgAudit, platformTx, tenantDb, type Prisma } from "@pubcommand/db";
import { after } from "next/server";
import { logAiUsage } from "../ai/usage";
import { wordCount } from "../promo-model/pipeline";
import { refreshPromoTypes, ungradedReasonOfPromo } from "../promo-model/registry-links";
import { analyzeDraftText, compareDrafts, readDraftAnalysis, type AnalyzeInput, type DraftAnalysis, type DraftChange } from "./draft-analysis";
import type { LoadedProject } from "./data";
import type { Fail, ProjectScope } from "./records";

/**
 * Draft copy of a promo project (promo_drafts): uploads, removal (soft delete), analysis requests and the analysis
 * run. Callers have checked editorial.write in the brand and the draft visibility rule (draft-access.ts). Every write
 * is audited (targetType promo_draft) and goes into the project's history. Draft text never leaves these tables
 * before Go Live (go-live.ts): not to promo_versions, the Promo Model or the Brain.
 */

type Who = { organizationId: string; actorId: string | null };

export const MAX_DRAFT_BYTES = 50 * 1024 * 1024;
export const MAX_DRAFT_CHARS = 2_000_000;

/** A draft file's content type, from its extension (never the type the browser sent): Word or PDF, else a plain download. */
export function draftFileType(filename: string): string {
  if (/\.docx$/i.test(filename)) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (/\.pdf$/i.test(filename)) return "application/pdf";
  return "application/octet-stream";
}

export type DraftRow = {
  id: string;
  versionNo: number;
  label: string;
  source: string;
  note: string | null;
  wordCount: number;
  filename: string | null;
  hasFile: boolean;
  createdById: string | null;
  createdAt: Date;
  analysisStatus: string;
  analysisError: string | null;
  score: number | null;
  analysis: DraftAnalysis | null;
  analyzedAt: Date | null;
  live: boolean;
  /** Against the previous analyzed draft (older), when both are analyzed. */
  change: DraftChange | null;
};

const ROW_SELECT = {
  id: true,
  versionNo: true,
  label: true,
  source: true,
  note: true,
  wordCount: true,
  filename: true,
  createdById: true,
  createdAt: true,
  analysisStatus: true,
  analysisError: true,
  score: true,
  analysis: true,
  analyzedAt: true,
  promoVersionId: true,
  file: { select: { id: true } },
} as const;

/** A project's drafts, newest first, without their text. Only call after the visibility check. */
export async function listDrafts(organizationId: string, projectId: string): Promise<DraftRow[]> {
  const rows = await tenantDb(organizationId).promoDraft.findMany({ where: { projectId, deletedAt: null }, select: ROW_SELECT, orderBy: { versionNo: "desc" }, take: 200 });
  // The last finished analysis stays while a new run waits, runs or after it fails (status says which).
  const analyses = rows.map((r) => readDraftAnalysis(r.analysis));
  return rows.map((r, i) => {
    const previous = analyses.slice(i + 1).find((a) => a !== null) ?? null;
    return {
      id: r.id,
      versionNo: r.versionNo,
      label: r.label,
      source: r.source,
      note: r.note,
      wordCount: r.wordCount,
      filename: r.filename,
      hasFile: Boolean(r.file),
      createdById: r.createdById,
      createdAt: r.createdAt,
      analysisStatus: r.analysisStatus,
      analysisError: r.analysisError,
      score: r.score,
      analysis: analyses[i] ?? null,
      analyzedAt: r.analyzedAt,
      live: Boolean(r.promoVersionId),
      change: compareDrafts(previous, analyses[i] ?? null),
    };
  });
}

/** The number of drafts (what a teammate who cannot read them sees). */
export function countDrafts(organizationId: string, projectId: string): Promise<number> {
  return tenantDb(organizationId).promoDraft.count({ where: { projectId, deletedAt: null } });
}

/** One draft with its text. Only call after the visibility check. */
export async function loadDraft(organizationId: string, projectId: string, draftId: string) {
  return tenantDb(organizationId).promoDraft.findFirst({ where: { id: draftId, projectId, deletedAt: null }, select: { ...ROW_SELECT, text: true } });
}

/** A draft's uploaded file. Only call after the visibility check. */
export async function loadDraftFile(organizationId: string, projectId: string, draftId: string) {
  const draft = await tenantDb(organizationId).promoDraft.findFirst({ where: { id: draftId, projectId, deletedAt: null }, select: { id: true } });
  if (!draft) return null;
  return tenantDb(organizationId).promoDraftFile.findFirst({ where: { draftId: draft.id } });
}

function activity(scope: Who, projectId: string, kind: string, note: string, extra: { fromValue?: string; toValue?: string } = {}) {
  return tenantDb(scope.organizationId).promoProjectActivity.create({ data: { organizationId: scope.organizationId, projectId, kind, note, actorId: scope.actorId, ...extra } });
}

function audit(scope: Who, action: string, draftId: string, metadata: Record<string, unknown>) {
  return appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action, targetType: "promo_draft", targetId: draftId, metadata: metadata as Prisma.InputJsonValue });
}

export type NewDraft = {
  text: string;
  /** docx | pdf_text | pasted */
  source: "docx" | "pdf_text" | "pasted";
  note: string | null;
  file: { filename: string; mimeType: string; data: Uint8Array } | null;
};

/** Add Draft N (numbered after every draft the project ever had, removed ones too). */
export async function addDraft(scope: ProjectScope, loaded: LoadedProject, input: NewDraft, who: string): Promise<{ ok: true; id: string; label: string } | Fail> {
  const text = input.text.trim();
  if (text.length < 200) return { ok: false, error: "That draft has too little copy. Upload the Word or PDF file, or paste the full copy." };
  if (text.length > MAX_DRAFT_CHARS) return { ok: false, error: "That draft is too long (over 2 million characters)." };
  const db = tenantDb(scope.organizationId);
  for (let attempt = 0; attempt < 3; attempt++) {
    const last = await db.promoDraft.findFirst({ where: { projectId: loaded.project.id }, orderBy: { versionNo: "desc" }, select: { versionNo: true } });
    const versionNo = (last?.versionNo ?? 0) + 1;
    const label = `Draft ${versionNo}`;
    try {
      const draft = await db.promoDraft.create({
        data: {
          organizationId: scope.organizationId,
          projectId: loaded.project.id,
          versionNo,
          label,
          source: input.source,
          text,
          wordCount: wordCount(text),
          filename: input.file?.filename.slice(0, 200) ?? null,
          note: input.note,
          createdById: scope.actorId,
        },
        select: { id: true },
      });
      if (input.file) {
        await db.promoDraftFile.create({
          data: { organizationId: scope.organizationId, draftId: draft.id, filename: input.file.filename.slice(0, 200), mimeType: draftFileType(input.file.filename), size: input.file.data.length, data: input.file.data as Uint8Array<ArrayBuffer> },
        });
      }
      await activity(scope, loaded.project.id, "draft_added", `${who} uploaded ${label}`, { toValue: label });
      await audit(scope, "promo_draft.created", draft.id, { projectId: loaded.project.id, versionNo, source: input.source, words: wordCount(text), file: Boolean(input.file) });
      return { ok: true, id: draft.id, label };
    } catch (error) {
      // Two uploads at once took the same number: try the next one.
      if ((error as { code?: string }).code === "P2002") continue;
      throw error;
    }
  }
  return { ok: false, error: "Someone else just uploaded a draft. Try again." };
}

/** Remove a draft (soft delete). The draft that went live stays. */
export async function removeDraft(scope: ProjectScope, loaded: LoadedProject, draftId: string, who: string): Promise<{ ok: true; label: string } | Fail> {
  const db = tenantDb(scope.organizationId);
  const draft = await db.promoDraft.findFirst({ where: { id: draftId, projectId: loaded.project.id, deletedAt: null }, select: { id: true, label: true, promoVersionId: true } });
  if (!draft) return { ok: false, error: "That draft is already gone." };
  if (draft.promoVersionId) return { ok: false, error: `${draft.label} is the live copy of this promo, so it stays.` };
  const done = await db.promoDraft.updateMany({ where: { id: draft.id, deletedAt: null, promoVersionId: null }, data: { deletedAt: new Date(), deletedById: scope.actorId } });
  if (!done.count) return { ok: false, error: "That draft is already gone." };
  await activity(scope, loaded.project.id, "draft_removed", `${who} removed ${draft.label}`, { fromValue: draft.label });
  await audit(scope, "promo_draft.deleted", draft.id, { projectId: loaded.project.id });
  return { ok: true, label: draft.label };
}

export type AnalysisTrigger = "manual" | "stage" | "agent";

/**
 * Ask for an analysis: the draft is queued (a run already queued or running is left alone). The caller starts the
 * run after the response (runDraftAnalysis); the draft-analysis job picks up anything left queued.
 */
export async function requestAnalysis(scope: Pick<ProjectScope, "organizationId" | "actorId">, projectId: string, draftId: string, trigger: AnalysisTrigger): Promise<{ ok: true; queued: boolean; label: string } | Fail> {
  const db = tenantDb(scope.organizationId);
  const draft = await db.promoDraft.findFirst({ where: { id: draftId, projectId, deletedAt: null }, select: { id: true, label: true, analysisStatus: true } });
  if (!draft) return { ok: false, error: "That draft no longer exists." };
  if (draft.analysisStatus === "queued" || draft.analysisStatus === "running") return { ok: true, queued: false, label: draft.label };
  const claimed = await db.promoDraft.updateMany({
    where: { id: draft.id, analysisStatus: { notIn: ["queued", "running"] } },
    data: { analysisStatus: "queued", analysisTrigger: trigger, analysisRequestedAt: new Date(), analysisError: null, analyzedById: scope.actorId },
  });
  if (!claimed.count) return { ok: true, queued: false, label: draft.label };
  await audit(scope, "promo_draft.analysis_requested", draft.id, { projectId, trigger });
  return { ok: true, queued: true, label: draft.label };
}

/**
 * A stage marked "Analyze the newest draft automatically" was reached: queue the newest draft once. A draft that was
 * already analyzed, or is queued or running, is left alone, so moving in and out of the stage never analyzes twice.
 */
export async function queueStageAnalysis(scope: Pick<ProjectScope, "organizationId" | "actorId">, projectId: string): Promise<string | null> {
  const newest = await tenantDb(scope.organizationId).promoDraft.findFirst({ where: { projectId, deletedAt: null }, orderBy: { versionNo: "desc" }, select: { id: true, analysisStatus: true } });
  if (!newest || newest.analysisStatus !== "none") return null;
  const r = await requestAnalysis(scope, projectId, newest.id, "stage");
  return r.ok && r.queued ? newest.id : null;
}

/** How long a run may sit in "running" before the job treats it as interrupted (a server restart). */
export const STALE_ANALYSIS_MS = 30 * 60_000;

/**
 * Run one queued analysis: claim it (queued → running), read and score the text (draft-analysis.ts), store the
 * result on the draft. Idempotent: a draft that is not queued is skipped.
 */
export async function runDraftAnalysis(organizationId: string, draftId: string, options: { reader?: AnalyzeInput["reader"] } = {}): Promise<"done" | "failed" | "skipped"> {
  const db = tenantDb(organizationId);
  const claimed = await db.promoDraft.updateMany({ where: { id: draftId, analysisStatus: "queued", deletedAt: null }, data: { analysisStatus: "running", analysisStartedAt: new Date() } });
  if (!claimed.count) return "skipped";
  const draft = await db.promoDraft.findFirst({
    where: { id: draftId },
    select: { id: true, label: true, text: true, projectId: true, analyzedById: true, analysisTrigger: true, project: { select: { launchDate: true, targetedDate: true, promoId: true } } },
  });
  if (!draft) return "skipped";
  const actorId = draft.analyzedById;
  const fail = async (error: string) => {
    await db.promoDraft.updateMany({ where: { id: draft.id }, data: { analysisStatus: "failed", analysisError: error.slice(0, 500) } });
    await audit({ organizationId, actorId }, "promo_draft.analysis_failed", draft.id, { projectId: draft.projectId });
    return "failed" as const;
  };
  try {
    // The promo's type follows its publication (a draft promo too); read here, never written to the Promo Model.
    await platformTx((tx) => refreshPromoTypes(tx, [draft.project.promoId], actorId));
    // draft-promos: the project's own promo, read by id for its title, type and publication (no copy is read).
    const promo = await db.promo.findFirst({ where: { id: draft.project.promoId }, select: { title: true, bucket: true, bucketSource: true, publicationRefId: true } });
    if (!promo) return await fail("The promo of this project no longer exists.");
    if (!promo.bucket && promo.bucketSource === "publication") {
      return await fail((await ungradedReasonOfPromo(promo.publicationRefId)) ?? "This publication's type is not graded by the Promo Model.");
    }
    const month = (draft.project.launchDate ?? draft.project.targetedDate)?.toISOString().slice(0, 7) ?? null;
    const result = await analyzeDraftText({
      text: draft.text,
      title: promo.title,
      bucket: promo.bucket === "back_end" ? "back_end" : promo.bucket === "front_end" ? "front_end" : null,
      launchMonth: month,
      reader: options.reader,
      onUsage: (r) => logAiUsage({ organizationId, moduleId: "editorial", feature: `promo_draft.analyze.${r.part}`, actorId, usage: { model: r.readerModel, inputTokens: r.inputTokens, outputTokens: r.outputTokens } }),
    });
    if (!result.ok) return await fail(result.error);
    const a = result.analysis;
    const stored = await db.promoDraft.updateMany({
      where: { id: draft.id, analysisStatus: "running" },
      data: { analysisStatus: "done", analysis: a as unknown as Prisma.InputJsonValue, score: a.score, analyzedAt: new Date(), analysisError: null },
    });
    if (!stored.count) return "skipped";
    // No score in the history or the audit log: everyone on the Calendar reads those, and a score is part of the draft.
    await activity({ organizationId, actorId }, draft.projectId, "draft_analyzed", `${draft.label} was analyzed`, { toValue: draft.label });
    await audit({ organizationId, actorId }, "promo_draft.analyzed", draft.id, { projectId: draft.projectId, trigger: draft.analysisTrigger });
    return "done";
  } catch (error) {
    return fail(error instanceof Error ? error.message : "The analysis failed.");
  }
}

/**
 * The draft-analysis job: every queued analysis (oldest first, up to `limit`) in every organization, and runs left
 * "running" past STALE_ANALYSIS_MS (a server restart) are queued again once (then failed).
 */
export async function drainDraftAnalyses(options: { limit?: number; now?: Date; reader?: AnalyzeInput["reader"] } = {}): Promise<{ done: number; failed: number; skipped: number; requeued: number }> {
  const now = options.now ?? new Date();
  const stale = await platformTx((tx) =>
    tx.promoDraft.findMany({ where: { analysisStatus: "running", analysisStartedAt: { lt: new Date(now.getTime() - STALE_ANALYSIS_MS) }, deletedAt: null }, select: { id: true, organizationId: true, analysisError: true }, take: 50 }),
  );
  let requeued = 0;
  for (const s of stale) {
    const again = s.analysisError !== "interrupted";
    await platformTx((tx) =>
      tx.promoDraft.updateMany({ where: { id: s.id, analysisStatus: "running" }, data: again ? { analysisStatus: "queued", analysisError: "interrupted" } : { analysisStatus: "failed", analysisError: "The analysis was interrupted twice. Click Analyze to try again." } }),
    );
    if (again) requeued++;
  }
  const queued = await platformTx((tx) =>
    tx.promoDraft.findMany({ where: { analysisStatus: "queued", deletedAt: null }, orderBy: { analysisRequestedAt: "asc" }, select: { id: true, organizationId: true }, take: options.limit ?? 10 }),
  );
  const out = { done: 0, failed: 0, skipped: 0, requeued };
  for (const q of queued) out[await runDraftAnalysis(q.organizationId, q.id, { reader: options.reader })]++;
  return out;
}

/** Start a queued analysis after the response (the page never waits); the job picks it up if this server stops. */
export function runDraftAnalysisLater(organizationId: string, draftId: string): void {
  after(() => runDraftAnalysis(organizationId, draftId).then(() => undefined));
}
