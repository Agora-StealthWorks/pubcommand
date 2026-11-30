"use server";

/**
 * Promo Model actions on a promo record: add a draft version, score a version now, correct the breakdown, and
 * set the model's fields (front-end/back-end, creative code, planned mail month). All need promo.write in the
 * brand and are audited.
 */
import { appendOrgAudit, tenantDb, type Prisma } from "@pubcommand/db";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { extractSource } from "../promos/server";
import { promoAction } from "../promos/guard";
import { retier } from "../promos/insights";
import { parseBucket, parseMonth, setCreativeCode } from "./codes";
import { isScoring, scorePromoVersion, wordCount } from "./pipeline";
import { copyHash } from "./readers/run";
import { readBreakdown } from "./review-parse";
import type { PromoBreakdown } from "./view-types";

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const IMAGE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

const field = (formData: FormData, key: string, max = 300) => String(formData.get(key) ?? "").trim().slice(0, max);
const page = (promoId: string, query: string) => `/promo-studio/${promoId}?${query}`;
const enc = encodeURIComponent;

async function ownPromo(organizationId: string, brandId: string, promoId: string) {
  const promo = await tenantDb(organizationId).promo.findFirst({ where: { id: promoId, brandId, deletedAt: null } });
  if (!promo) redirect("/promo-studio?error=That promo no longer exists.");
  return promo;
}

function startScore(input: { organizationId: string; brandId: string; promoId: string; versionId: string | null; actorId: string; plannedMailMonth?: string | null }) {
  after(() => scorePromoVersion({ ...input, current: true }).then(() => undefined));
}

/**
 * + Add new draft: an uploaded file (Word, PDF, scanned pages, screenshots) or pasted copy becomes a new
 * promo_versions row with status draft, never a new promo. Images and scanned PDFs are kept as files and
 * transcribed when the draft is scored. `next` = "score" scores it now; anything else just saves it.
 */
export async function addDraft(formData: FormData) {
  const ctx = await promoAction("promo.write");
  const promo = await ownPromo(ctx.resolved.id, ctx.brand.id, field(formData, "promoId", 40));
  const back = (q: string) => page(promo.id, q);
  const file = formData.get("file");
  const upload = file instanceof File && file.size > 0 ? file : null;
  if (upload && upload.size > MAX_FILE_BYTES) redirect(back(`error=${enc("That file is over 50 MB.")}`));
  const ext = upload?.name.toLowerCase().split(".").pop() ?? "";
  const imageType = upload ? IMAGE_TYPES[ext] : undefined;

  let text = "";
  let source = "pasted";
  let keep: { filename: string; mimeType: string; data: Buffer; kind: string } | null = null;
  if (upload && imageType) {
    source = "page_capture";
    keep = { filename: upload.name.slice(0, 200), mimeType: imageType, data: Buffer.from(await upload.arrayBuffer()), kind: "page_image" };
  } else {
    const extracted = await extractSource(upload, field(formData, "pasted", 2_000_000));
    if ("error" in extracted) redirect(back(`error=${enc(extracted.error)}`));
    text = extracted.text;
    source = extracted.inputType === "docx" ? "docx" : extracted.inputType === "pdf" ? "pdf_text" : extracted.inputType === "scanned-pdf" ? "vision_transcript" : "pasted";
    if (extracted.file) keep = { ...extracted.file, kind: "draft_source" };
  }
  const plannedMonth = parseMonth(field(formData, "mailMonth", 7));
  const db = tenantDb(ctx.resolved.id);
  const count = await db.promoVersion.count({ where: { promoId: promo.id } });
  const version = await db.promoVersion.create({
    data: {
      organizationId: ctx.resolved.id, brandId: promo.brandId, promoId: promo.id,
      label: field(formData, "label", 120) || `Draft ${count + 1}`,
      status: "draft", source, text, copyHash: copyHash(text), wordCount: wordCount(text),
      mailMonth: plannedMonth, createdById: ctx.auth.user.id,
    },
  });
  if (keep) {
    await db.promoFile.create({
      data: {
        organizationId: ctx.resolved.id, promoId: promo.id, kind: keep.kind, category: `version:${version.id}`, filename: keep.filename,
        mimeType: keep.mimeType, size: keep.data.length, data: new Uint8Array(keep.data), pageNumber: keep.kind === "page_image" ? 1 : null,
      },
    });
  }
  await appendOrgAudit(ctx.resolved.id, { actorId: ctx.auth.user.id, action: "promo_version.created", targetType: "promo_version", targetId: version.id, metadata: { promoId: promo.id, status: "draft", source } });
  const score = field(formData, "next", 20) === "score";
  if (score) {
    startScore({ organizationId: ctx.resolved.id, brandId: promo.brandId, promoId: promo.id, versionId: version.id, actorId: ctx.auth.user.id, plannedMailMonth: plannedMonth?.toISOString().slice(0, 7) ?? null });
  }
  redirect(back(`version=${version.id}&notice=${enc(score ? "Draft saved. Scoring it now: this takes a few minutes." : "Draft saved.")}`));
}

/** Score a version now (default: the promo's current copy). Adds a new frozen prediction; older ones stay. */
export async function scoreNow(formData: FormData) {
  const ctx = await promoAction("promo.write");
  const promo = await ownPromo(ctx.resolved.id, ctx.brand.id, field(formData, "promoId", 40));
  const versionId = field(formData, "versionId", 40) || null;
  if (versionId && !(await tenantDb(ctx.resolved.id).promoVersion.findFirst({ where: { id: versionId, promoId: promo.id }, select: { id: true } }))) {
    redirect(page(promo.id, `error=${enc("That version no longer exists.")}`));
  }
  if (isScoring(promo.id)) redirect(page(promo.id, `${versionId ? `version=${versionId}&` : ""}notice=${enc("Already scoring this promo.")}`));
  await appendOrgAudit(ctx.resolved.id, { actorId: ctx.auth.user.id, action: "promo_prediction.requested", targetType: "promo", targetId: promo.id, metadata: { versionId } });
  startScore({ organizationId: ctx.resolved.id, brandId: promo.brandId, promoId: promo.id, versionId, actorId: ctx.auth.user.id });
  redirect(page(promo.id, `${versionId ? `version=${versionId}&` : ""}notice=${enc("Scoring started: this takes a few minutes.")}`));
}

/** Staff correction of the promo breakdown. Once edited, a new review no longer overwrites it. */
export async function updateBreakdown(formData: FormData) {
  const ctx = await promoAction("promo.write");
  const promo = await ownPromo(ctx.resolved.id, ctx.brand.id, field(formData, "promoId", 40));
  const s = (key: string, max = 1000) => field(formData, key, max) || null;
  const conf = field(formData, "teasedConfidence", 10);
  const teasedWhat = s("teasedWhat", 300);
  const next: PromoBreakdown = {
    about: s("about"),
    bigIdea: s("bigIdea"),
    mechanism: s("mechanism"),
    expert: s("expert", 200),
    product: s("product", 200),
    price: s("price", 300),
    payment: s("payment", 300),
    premiums: field(formData, "premiums", 4000).split("\n").map((p) => p.trim()).filter(Boolean).slice(0, 30),
    guarantee: s("guarantee", 500),
    urgency: s("urgency", 500),
    teased: teasedWhat ? { what: teasedWhat, guess: s("teasedGuess", 300), confidence: conf === "high" || conf === "medium" || conf === "low" ? conf : null } : null,
    editedByStaff: true,
  };
  const before = readBreakdown(promo.breakdown);
  await tenantDb(ctx.resolved.id).promo.updateMany({ where: { id: promo.id }, data: { breakdown: next as unknown as Prisma.InputJsonValue } });
  await appendOrgAudit(ctx.resolved.id, { actorId: ctx.auth.user.id, action: "promo.breakdown.updated", targetType: "promo", targetId: promo.id, metadata: { firstEdit: !before?.editedByStaff } });
  redirect(page(promo.id, `notice=${enc("Breakdown saved.")}`));
}

/** Front-end or back-end, the creative code (one per promo) and the planned mail month. */
export async function setPromoModelFields(formData: FormData) {
  const ctx = await promoAction("promo.write");
  const promo = await ownPromo(ctx.resolved.id, ctx.brand.id, field(formData, "promoId", 40));
  const db = tenantDb(ctx.resolved.id);
  const data: Prisma.PromoUpdateManyMutationInput = {};
  if (formData.has("bucket")) data.bucket = parseBucket(formData.get("bucket"));
  if (formData.has("mailMonth")) data.mailMonth = parseMonth(field(formData, "mailMonth", 7));
  if (Object.keys(data).length) await db.promo.updateMany({ where: { id: promo.id }, data });
  if (formData.has("creativeCode")) {
    await setCreativeCode(ctx.resolved.id, promo.id, field(formData, "creativeCode", 80) || null);
    // A new code changes which results match the promo.
    await retier(ctx.resolved.id, promo.brandId).catch(() => undefined);
  }
  await appendOrgAudit(ctx.resolved.id, {
    actorId: ctx.auth.user.id, action: "promo.model_fields.updated", targetType: "promo", targetId: promo.id,
    metadata: { fields: ["bucket", "mailMonth", "creativeCode"].filter((k) => formData.has(k)) },
  });
  redirect(page(promo.id, `notice=${enc("Saved.")}`));
}
