"use server";

import { assertAgentMay } from "@/lib/auth";
import { NOT_DRAFT_PROMO, appendOrgAudit, platformTx, tenantDb } from "@pubcommand/db";
import { auditPromoWrite, isConsoleContext, ownerDeleteWarning, ownerNameOf, promoScope, type PromoScope } from "./record-scope";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";
import { promoAction } from "./guard";
import { PROMO_STATUSES, PROMO_TYPES } from "../../../../../modules/promo-studio/analysis";
import { retier } from "./insights";
import { extractSource, runPromoAnalysis } from "./server";
import { parseBucket, parseMonth, setCreativeCode, syncCodesFromPromoCode } from "../promo-model/codes";
import { UPLOAD_SOURCE } from "../promo-model/pipeline";
import { checkNewPromoLinks, clearRegistryCache, loadRegistryIndex, orgRegistry, setPromoLinks } from "../promo-model/registry-links";
import { OWNER_VISIBLE } from "../promo-model/visibility";
import { suggestCreativeCodes } from "../promo-model/reporting-results";

const MAX_FILE_BYTES = 50 * 1024 * 1024;

/** The org context with a brand, or a redirect (guard.ts promoAction: module on, permission, a brand). */
async function promoContext(permission: "promo.read" | "promo.write") {
  return promoAction(permission);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOf = (value: FormDataEntryValue | null) => (typeof value === "string" && UUID.test(value.trim()) ? value.trim().toLowerCase() : null);

function text(formData: FormData, key: string, max = 300): string {
  return String(formData.get(key) ?? "").trim().slice(0, max);
}

/**
 * The Details fields. Never the publisher, product or gurus text: those are registry links (setPromoLinks), and the
 * legacy text columns are only a fallback for old promos (AGENTS.md "One record per real thing").
 */
function details(formData: FormData) {
  const promoType = text(formData, "promoType");
  const promoStatus = text(formData, "promoStatus");
  const runStart = text(formData, "runStartDate");
  const price = Number(text(formData, "pricePoint").replace(/[$,]/g, ""));
  return {
    promoType: (PROMO_TYPES as readonly string[]).includes(promoType) ? promoType : null,
    promoStatus: (PROMO_STATUSES as readonly string[]).includes(promoStatus) ? promoStatus : null,
    promoCode: text(formData, "promoCode", 80) || null,
    // The approximate mail date (Details tab only; Reporting's mail date wins). Left as is when the form has no such field.
    ...(formData.has("runStartDate") ? { runStartDate: /^\d{4}-\d{2}-\d{2}$/.test(runStart) ? new Date(`${runStart}T00:00:00Z`) : null } : {}),
    pricePoint: text(formData, "pricePoint") && Number.isFinite(price) && price >= 0 ? price : null,
  };
}

/** Analyze in the background, in the promo's own organization and brand (the owner's, from the console). */
function startAnalysis(scope: { organizationId: string; brand: Parameters<typeof runPromoAnalysis>[0]["brand"]; actorId: string; chargeTo?: PromoScope["chargeTo"] }, promoId: string) {
  after(() =>
    runPromoAnalysis({
      organizationId: scope.organizationId,
      promoId,
      brand: scope.brand,
      actorId: scope.actorId,
      chargeTo: scope.chargeTo ?? null,
    }),
  );
}

/**
 * Upload a promo (Promo Analyzer → Upload promo, organization sites and the console). Every new promo needs a registry
 * publisher (a publication brings its own) and at least one guru: checked here again (the form also requires them)
 * and refused with a clear message, before anything is saved.
 */
export async function createPromo(formData: FormData) {
  const ctx = await promoContext("promo.write");
  const index = orgRegistry(await loadRegistryIndex({ fresh: true }), ctx.resolved.id);
  const checked = checkNewPromoLinks(index, {
    publisherId: uuidOf(formData.get("publisherId")),
    publicationId: uuidOf(formData.get("publicationId")),
    guruIds: formData.getAll("guruId").map(uuidOf).filter((id): id is string => Boolean(id)).slice(0, 20),
  });
  if (!checked.ok) redirect(`/promo-studio/new?error=${encodeURIComponent(checked.error)}`);
  const file = formData.get("file");
  const upload = file instanceof File && file.size > 0 ? file : null;
  if (upload && upload.size > MAX_FILE_BYTES) redirect("/promo-studio/new?error=That file is over 50 MB.");
  const source = await extractSource(upload, String(formData.get("pasted") ?? ""));
  if ("error" in source) redirect(`/promo-studio/new?error=${encodeURIComponent(source.error)}`);
  const title = text(formData, "title", 200) || upload?.name.replace(/\.(docx|pdf|txt|md)$/i, "") || "Untitled promo";
  const db = tenantDb(ctx.resolved.id);
  // The promo and its publisher, publication and gurus (set by staff: the link job leaves them alone) are saved in one
  // transaction: a promo never exists without the links the person chose.
  const { promo, links } = await platformTx(async (tx) => {
    const promo = await tx.promo.create({
      data: {
        organizationId: ctx.resolved.id,
        brandId: ctx.brand.id,
        title,
        filename: source.file?.filename ?? null,
        inputType: source.inputType,
        sourceText: source.text,
        analysisStatus: "QUEUED",
        uploadedById: ctx.auth.user.id,
        ...details(formData),
        // Promo Model: front-end or back-end, and the planned mail month (Reporting's mail date replaces it later).
        bucket: parseBucket(formData.get("bucket")),
        mailMonth: parseMonth(text(formData, "mailMonth", 7)),
        // Marks the upload form: its first review may start a pre-mail prediction by itself (shouldAutoScore).
        source: UPLOAD_SOURCE,
      },
    });
    const links = await setPromoLinks(tx, index, promo.id, checked.links, ctx.auth.user.id);
    if (!links) throw new Error("The promo's links could not be saved.");
    return { promo, links };
  });
  clearRegistryCache();
  // The creative code becomes the promo's one creative promo_codes row (the model's product and results key).
  if (promo.promoCode) await setCreativeCode(ctx.resolved.id, promo.id, promo.promoCode.split(/[,;\n]+/)[0]!.trim() || null);
  if (source.file) {
    await db.promoFile.create({
      data: {
        organizationId: ctx.resolved.id,
        promoId: promo.id,
        kind: "source",
        filename: source.file.filename,
        mimeType: source.file.mimeType,
        size: source.file.data.length,
        data: new Uint8Array(source.file.data),
      },
    });
  }
  await appendOrgAudit(ctx.resolved.id, {
    actorId: ctx.auth.user.id,
    action: "promo.created",
    targetType: "promo",
    targetId: promo.id,
    metadata: { publisherId: links.publisherId, publicationId: links.publicationId, gurus: links.guruIds.length },
  });
  startAnalysis({ organizationId: ctx.resolved.id, brand: ctx.brand, actorId: ctx.auth.user.id }, promo.id);
  redirect(`/promo-studio/${promo.id}`);
}

/**
 * The upload form's creative code suggestions: Reporting's creative codes for the chosen publication's pub code
 * (reporting-results.ts suggestCreativeCodes). Codes only, never money; only a publication of a publisher linked to this
 * organization (any publication in the console). Read-only, so not audited.
 */
export async function suggestReportingCodes(publicationId: string): Promise<string[]> {
  const ctx = await promoContext("promo.write");
  const id = uuidOf(publicationId);
  if (!id) return [];
  return suggestCreativeCodes({ publicationId: id, organizationId: ctx.resolved.id, console: ctx.resolved.slug === CONSOLE_ORG_SLUG });
}

/**
 * The promo and the scope it is changed in (record-scope.ts): the organization's own promo (a "Platform admins only"
 * promo is hidden from its organization), or, in the console, any organization's live promo in its owning organization.
 */
async function ownPromo(ctx: Awaited<ReturnType<typeof promoContext>>, promoId: string) {
  const scope = await promoScope(ctx, promoId);
  if (!scope) redirect(isConsoleContext(ctx) ? "/promo-studio?error=That promo no longer exists, or you do not have permission." : "/promo-studio?error=That promo no longer exists.");
  const promo = await tenantDb(scope.organizationId).promo.findFirst({ where: { ...NOT_DRAFT_PROMO, id: promoId, brandId: scope.console ? scope.brandId : undefined, deletedAt: null, ...(scope.console ? {} : { AND: [OWNER_VISIBLE] }) } });
  if (!promo) redirect("/promo-studio?error=That promo no longer exists.");
  return { scope, promo };
}

export async function reanalyzePromo(formData: FormData) {
  const ctx = await promoContext("promo.write");
  const { scope, promo } = await ownPromo(ctx, text(formData, "promoId", 40));
  await tenantDb(scope.organizationId).promo.updateMany({ where: { id: promo.id }, data: { analysisStatus: "QUEUED", analysisError: null } });
  await auditPromoWrite(scope, { action: "promo.reanalyzed", targetType: "promo", targetId: promo.id });
  startAnalysis(scope, promo.id);
  redirect(`/promo-studio/${promo.id}`);
}

export async function updatePromoDetails(formData: FormData) {
  const ctx = await promoContext("promo.write");
  const { scope, promo } = await ownPromo(ctx, text(formData, "promoId", 40));
  const title = text(formData, "title", 200) || promo.title;
  const next = details(formData);
  await tenantDb(scope.organizationId).promo.updateMany({ where: { id: promo.id }, data: { title, ...next } });
  // A new code or type changes which results match and which cohort the promo ranks in.
  if (next.promoCode !== promo.promoCode) {
    await setCreativeCode(scope.organizationId, promo.id, next.promoCode?.split(/[,;\n]+/)[0]!.trim() || null);
    // The other codes typed there become (or stop being) alias records, so Reporting links the promo on every one.
    await syncCodesFromPromoCode(scope.organizationId, promo.id, next.promoCode);
  }
  if (next.promoCode !== promo.promoCode || next.promoType !== promo.promoType) await retier(scope.organizationId, promo.brandId);
  await auditPromoWrite(scope, { action: "promo.updated", targetType: "promo", targetId: promo.id });
  redirect(`/promo-studio/${promo.id}?tab=more&notice=Saved.#details`);
}

export async function deletePromo(formData: FormData) {
  await assertAgentMay("delete", "promo-studio");
  const ctx = await promoContext("promo.write");
  const { scope, promo } = await ownPromo(ctx, text(formData, "promoId", 40));
  // The console deleting another organization's promo, or a market promo, must confirm the owner first.
  const warning = ownerDeleteWarning({ console: scope.console, ownerName: await ownerNameOf(scope), market: promo.ownership === "external" });
  if (warning && formData.get("confirmOwner") !== "on") {
    redirect(`/promo-studio/${promo.id}?tab=more&error=${encodeURIComponent(`${warning} Tick the box to confirm.`)}#history`);
  }
  await tenantDb(scope.organizationId).promo.updateMany({ where: { id: promo.id }, data: { deletedAt: new Date() } });
  await retier(scope.organizationId, promo.brandId);
  await auditPromoWrite(scope, { action: "promo.deleted", targetType: "promo", targetId: promo.id, ...(warning ? { metadata: { ownerConfirmed: true } } : {}) });
  redirect("/promo-studio?notice=Promo deleted.");
}

export async function addPromoFile(formData: FormData) {
  const ctx = await promoContext("promo.write");
  const { scope, promo } = await ownPromo(ctx, text(formData, "promoId", 40));
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) redirect(`/promo-studio/${promo.id}?tab=more&error=Choose a file.#files`);
  if (file.size > MAX_FILE_BYTES) redirect(`/promo-studio/${promo.id}?tab=more&error=That file is over 50 MB.#files`);
  const created = await tenantDb(scope.organizationId).promoFile.create({
    data: {
      organizationId: scope.organizationId,
      promoId: promo.id,
      kind: "supplemental",
      category: text(formData, "category", 60) || null,
      filename: file.name.slice(0, 200),
      mimeType: file.type || "application/octet-stream",
      size: file.size,
      data: new Uint8Array(await file.arrayBuffer()),
    },
    select: { id: true },
  });
  await auditPromoWrite(scope, { action: "promo_file.created", targetType: "promo_file", targetId: created.id, metadata: { promoId: promo.id } });
  redirect(`/promo-studio/${promo.id}?tab=more&notice=File added.#files`);
}

export async function removePromoFile(formData: FormData) {
  await assertAgentMay("delete", "promo-studio");
  const ctx = await promoContext("promo.write");
  const { scope, promo } = await ownPromo(ctx, text(formData, "promoId", 40));
  const fileId = text(formData, "fileId", 40);
  const removed = await tenantDb(scope.organizationId).promoFile.deleteMany({ where: { id: fileId, promoId: promo.id, kind: "supplemental" } });
  if (removed.count) await auditPromoWrite(scope, { action: "promo_file.removed", targetType: "promo_file", targetId: fileId, metadata: { promoId: promo.id } });
  redirect(`/promo-studio/${promo.id}?tab=more&notice=File removed.#files`);
}
