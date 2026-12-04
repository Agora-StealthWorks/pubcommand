"use server";

import { redirect } from "next/navigation";
import { assertAgentMay } from "@/lib/auth";
import { calendarAction, field, UUID, withMessage, type CalendarCtx } from "../calendar/context";
import { extractSource } from "../promos/server";
import { loadProject, type LoadedProject } from "./data";
import { canSeeDrafts, holdsViewAll } from "./draft-access";
import { addDraft, listDrafts, MAX_DRAFT_BYTES, MAX_DRAFT_CHARS, removeDraft, requestAnalysis, runDraftAnalysisLater } from "./drafts";
import { goLive } from "./go-live";
import type { ProjectScope } from "./records";

/**
 * Drafts on a promo project page: upload, remove, analyze and Go Live. Each needs editorial.write in the brand and
 * the draft visibility rule (draft-access.ts): only people who may read the drafts change them.
 */

const BOARD = "/editorial/promos";

type Ready = { ctx: CalendarCtx; loaded: LoadedProject; scope: ProjectScope; back: string; who: string; draftsVisible: boolean };

async function ready(formData: FormData): Promise<Ready> {
  const ctx = await calendarAction("editorial.write", BOARD);
  const id = field(formData, "projectId", 40);
  const loaded = UUID.test(id) ? await loadProject(ctx.resolved.id, id) : null;
  if (!loaded || loaded.project.brandId !== ctx.brand.id) redirect(withMessage(BOARD, "error", "That promo project no longer exists in this brand."));
  const back = `${BOARD}/${loaded.project.id}`;
  const draftsVisible = canSeeDrafts({ userId: ctx.effectiveUserId, viewAll: holdsViewAll(ctx.subject, ctx.scope), project: loaded.project });
  if (!draftsVisible) {
    redirect(withMessage(back, "error", "Only the project's owner and the people on it can work on its drafts until the copy opens."));
  }
  return {
    ctx,
    loaded,
    scope: { organizationId: ctx.resolved.id, brandId: ctx.brand.id, actorId: ctx.actorId, userId: ctx.effectiveUserId },
    back,
    who: ctx.auth.user.name || ctx.auth.user.email,
    draftsVisible,
  };
}

/** Upload a draft: a Word or PDF file (its text is read) or pasted copy, with an optional note. */
export async function uploadDraftAction(formData: FormData) {
  const r = await ready(formData);
  const file = formData.get("file");
  const upload = file instanceof File && file.size > 0 ? file : null;
  if (upload && upload.size > MAX_DRAFT_BYTES) redirect(withMessage(r.back, "error", "That file is over 50 MB."));
  if (upload && !/\.(docx|pdf)$/i.test(upload.name)) redirect(withMessage(r.back, "error", "Upload a Word (.docx) or PDF file, or paste the copy."));
  const pasted = String(formData.get("text") ?? "").slice(0, MAX_DRAFT_CHARS);
  const extracted = await extractSource(upload, pasted);
  if ("error" in extracted) redirect(withMessage(r.back, "error", extracted.error));
  if (extracted.inputType === "scanned-pdf") redirect(withMessage(r.back, "error", "That PDF has no text we can read (it looks scanned). Upload the Word file, or paste the copy."));
  const source = extracted.inputType === "docx" ? "docx" : extracted.inputType === "pdf" ? "pdf_text" : "pasted";
  const result = await addDraft(
    r.scope,
    r.loaded,
    { text: extracted.text, source, note: field(formData, "note", 300) || null, file: extracted.file ? { filename: extracted.file.filename, mimeType: extracted.file.mimeType, data: new Uint8Array(extracted.file.data) } : null },
    r.who,
  );
  if (!result.ok) redirect(withMessage(r.back, "error", result.error));
  redirect(withMessage(`${r.back}#drafts`, "notice", `${result.label} uploaded.`));
}

export async function removeDraftAction(formData: FormData) {
  await assertAgentMay("delete", "editorial");
  const r = await ready(formData);
  const result = await removeDraft(r.scope, r.loaded, field(formData, "draftId", 40), r.who);
  if (!result.ok) redirect(withMessage(r.back, "error", result.error));
  redirect(withMessage(`${r.back}#drafts`, "notice", `${result.label} removed.`));
}

/** Analyze a draft (default: the newest). Runs after the response; the page shows "Analyzing…" until it is done. */
export async function analyzeDraftAction(formData: FormData) {
  const r = await ready(formData);
  let draftId = field(formData, "draftId", 40);
  if (!draftId) {
    draftId = (await listDrafts(r.scope.organizationId, r.loaded.project.id))[0]?.id ?? "";
    if (!draftId) redirect(withMessage(r.back, "error", "Upload a draft first."));
  }
  const result = await requestAnalysis(r.scope, r.loaded.project.id, draftId, "manual");
  if (!result.ok) redirect(withMessage(r.back, "error", result.error));
  if (result.queued) runDraftAnalysisLater(r.scope.organizationId, draftId);
  const to = formData.get("from") === "draft" && UUID.test(draftId) ? `${r.back}/drafts/${draftId}` : `${r.back}#drafts`;
  redirect(withMessage(to, "notice", result.queued ? `Analyzing ${result.label}: this takes a few minutes.` : `${result.label} is already being analyzed.`));
}

/** Go Live with the chosen draft: the promo becomes live and the project moves to the launch stage. */
export async function goLiveAction(formData: FormData) {
  const r = await ready(formData);
  const draftId = field(formData, "draftId", 40);
  const result = await goLive(r.scope, r.loaded, { draftId: UUID.test(draftId) ? draftId : null, moveToLaunch: true, who: r.who, draftsVisible: r.draftsVisible });
  if (!result.ok) redirect(withMessage(r.back, "error", result.error));
  redirect(withMessage(r.back, "notice", `${result.label} is live${result.movedTo ? ` and the project is in ${result.movedTo}` : ""}. The Promo Analyzer and the Brain have the promo now.`));
}
