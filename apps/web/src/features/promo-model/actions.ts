"use server";

/**
 * Promo Model actions on a promo record: add a draft version, score a version now, correct the breakdown, and
 * set the model's fields (front-end/back-end, creative code, planned mail month). All need promo.write in the
 * brand and are audited. In the admin console they act on any organization's promo, in its owning organization
 * (promos/record-scope.ts): platform staff with the console's promo permission, audited on the platform and the owner.
 */
import { ownerWhere } from "./visibility";
import { NOT_DRAFT_PROMO, platformTx, tenantDb, type Prisma } from "@pubcommand/db";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { extractSource } from "../promos/server";
import { promoAction, type PromoActionContext } from "../promos/guard";
import { auditPromoWrite, isConsoleContext, promoScope, type PromoScope } from "../promos/record-scope";
import { retier } from "../promos/insights";
import { copyLabNewHref } from "./copy-lab-href";
import { parseBucket, parseMonth, setCreativeCode } from "./codes";
import { cleanForModel, isScoring, scorePromoVersion, wordCount, type ScoreTrigger } from "./pipeline";
import { copyHash } from "./readers/run";
import { readBreakdown } from "./review-parse";
import { clearRegistryCache, loadRegistryIndex, reteachLinkedPromos, setPromoLinks, setStaffBucket } from "./registry-links";
import type { PromoBreakdown } from "./view-types";

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const IMAGE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

const field = (formData: FormData, key: string, max = 300) => String(formData.get(key) ?? "").trim().slice(0, max);
const page = (promoId: string, query: string) => `/promo-studio/${promoId}?${query}`;
const enc = encodeURIComponent;

/**
 * The promo and the scope it is changed in: the organization's own promo, or, in the console, any organization's live
 * promo in its owning organization. A "Platform admins only" promo is hidden from its organization; the console acts on
 * every promo.
 */
async function ownPromo(ctx: PromoActionContext, promoId: string) {
  const scope = await promoScope(ctx, promoId);
  if (!scope) redirect(isConsoleContext(ctx) ? "/promo-studio?error=That promo no longer exists, or you do not have permission." : "/promo-studio?error=That promo no longer exists.");
  const visible = scope.console ? {} : await ownerWhere(scope.organizationId);
  const promo = await tenantDb(scope.organizationId).promo.findFirst({ where: { ...NOT_DRAFT_PROMO, id: promoId, brandId: scope.brandId, deletedAt: null, ...visible } });
  if (!promo) redirect("/promo-studio?error=That promo no longer exists.");
  return { scope, promo };
}


/** Score in the background. Whether it counts as a pre-mail prediction (and may search the web) is decided by the pipeline. */
function startScore(input: { organizationId: string; brandId: string; promoId: string; versionId: string | null; actorId: string; plannedMailMonth?: string | null; trigger: ScoreTrigger; chargeTo: PromoScope["chargeTo"] }) {
  after(() => scorePromoVersion(input).then(() => undefined));
}

/**
 * + Add new draft: an uploaded file (Word, PDF, scanned pages, screenshots: one Word/PDF file or several page
 * images) or pasted copy (`text`, or `pasted`) becomes a new promo_versions row with status draft, never a new
 * promo. Images and scanned PDFs are kept as files and transcribed when the draft is scored. `whatChanged` is
 * added to the label. `next` = "score" scores it now; "lab" opens a new Copy lab comparison of the current version and this draft;
 * "save" just saves it.
 */
export async function addDraft(formData: FormData) {
  const ctx = await promoAction("promo.write");
  const { scope, promo } = await ownPromo(ctx, field(formData, "promoId", 40));
  const back = (q: string) => page(promo.id, q);
  const uploads = formData.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
  if (uploads.some((f) => f.size > MAX_FILE_BYTES)) redirect(back(`error=${enc("That file is over 50 MB.")}`));
  const imageTypeOf = (f: File) => IMAGE_TYPES[f.name.toLowerCase().split(".").pop() ?? ""];
  const allImages = uploads.length > 0 && uploads.every((f) => imageTypeOf(f));
  if (uploads.length > 1 && !allImages) redirect(back(`error=${enc("Choose one Word or PDF file, or several page images.")}`));
  if (uploads.length > 40) redirect(back(`error=${enc("Choose up to 40 page images.")}`));
  const pasted = field(formData, "text", 2_000_000) || field(formData, "pasted", 2_000_000);

  let text = "";
  let source = "pasted";
  const keep: { filename: string; mimeType: string; data: Buffer; kind: string; pageNumber: number | null }[] = [];
  if (allImages) {
    source = "page_capture";
    for (const [i, f] of uploads.entries()) {
      keep.push({ filename: f.name.slice(0, 200), mimeType: imageTypeOf(f)!, data: Buffer.from(await f.arrayBuffer()), kind: "page_image", pageNumber: i + 1 });
    }
  } else {
    const extracted = await extractSource(uploads[0] ?? null, pasted);
    if ("error" in extracted) redirect(back(`error=${enc(extracted.error)}`));
    text = extracted.text;
    source = extracted.inputType === "docx" ? "docx" : extracted.inputType === "pdf" ? "pdf_text" : extracted.inputType === "scanned-pdf" ? "vision_transcript" : "pasted";
    if (extracted.file) keep.push({ ...extracted.file, kind: "draft_source", pageNumber: null });
  }
  const whatChanged = field(formData, "whatChanged", 200);
  const plannedMonth = parseMonth(field(formData, "mailMonth", 7));
  const db = tenantDb(scope.organizationId);
  const count = await db.promoVersion.count({ where: { promoId: promo.id } });
  const version = await db.promoVersion.create({
    data: {
      organizationId: scope.organizationId, brandId: promo.brandId, promoId: promo.id,
      label: [field(formData, "label", 120) || `Draft ${count + 1}`, whatChanged].filter(Boolean).join(" — "),
      status: "draft", source, text, copyHash: copyHash(cleanForModel(text, { promoCode: promo.promoCode, fileName: promo.filename, title: promo.title }) || text), wordCount: wordCount(text),
      mailMonth: plannedMonth, createdById: ctx.auth.user.id,
    },
  });
  for (const k of keep) {
    await db.promoFile.create({
      data: {
        organizationId: scope.organizationId, promoId: promo.id, kind: k.kind, category: `version:${version.id}`, filename: k.filename,
        mimeType: k.mimeType, size: k.data.length, data: new Uint8Array(k.data), pageNumber: k.pageNumber,
      },
    });
  }
  await auditPromoWrite(scope, { action: "promo_version.created", targetType: "promo_version", targetId: version.id, metadata: { promoId: promo.id, status: "draft", source, files: keep.length } });
  const next = field(formData, "next", 20);
  const score = next === "score";
  if (score) {
    startScore({ organizationId: scope.organizationId, brandId: promo.brandId, promoId: promo.id, versionId: version.id, actorId: ctx.auth.user.id, plannedMailMonth: plannedMonth?.toISOString().slice(0, 7) ?? null, trigger: "draft", chargeTo: scope.chargeTo });
  }
  if (next === "lab") redirect(copyLabNewHref(promo.id, version.id));
  redirect(back(`version=${version.id}&notice=${enc(score ? "Draft saved. Scoring it now: this takes a few minutes." : "Draft saved.")}`));
}

/** Score a version now (default: the promo's current copy). Adds a new frozen prediction; older ones stay. */
export async function scoreNow(formData: FormData) {
  const ctx = await promoAction("promo.write");
  const { scope, promo } = await ownPromo(ctx, field(formData, "promoId", 40));
  const versionId = field(formData, "versionId", 40) || null;
  if (versionId && !(await tenantDb(scope.organizationId).promoVersion.findFirst({ where: { id: versionId, promoId: promo.id }, select: { id: true } }))) {
    redirect(page(promo.id, `error=${enc("That version no longer exists.")}`));
  }
  if (isScoring(promo.id)) redirect(page(promo.id, `${versionId ? `version=${versionId}&` : ""}notice=${enc("Already scoring this promo.")}`));
  await auditPromoWrite(scope, { action: "promo_prediction.requested", targetType: "promo", targetId: promo.id, metadata: { versionId } });
  startScore({ organizationId: scope.organizationId, brandId: promo.brandId, promoId: promo.id, versionId, actorId: ctx.auth.user.id, trigger: "score_now", chargeTo: scope.chargeTo });
  redirect(page(promo.id, `${versionId ? `version=${versionId}&` : ""}notice=${enc("Scoring started: this takes a few minutes.")}`));
}

/** Staff correction of the promo breakdown. Once edited, a new review no longer overwrites it. */
export async function updateBreakdown(formData: FormData) {
  const ctx = await promoAction("promo.write");
  const { scope, promo } = await ownPromo(ctx, field(formData, "promoId", 40));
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
  await tenantDb(scope.organizationId).promo.updateMany({ where: { id: promo.id }, data: { breakdown: next as unknown as Prisma.InputJsonValue } });
  await auditPromoWrite(scope, { action: "promo.breakdown.updated", targetType: "promo", targetId: promo.id, metadata: { firstEdit: !before?.editedByStaff } });
  const versionId = field(formData, "versionId", 40);
  redirect(page(promo.id, `tab=breakdown${versionId ? `&version=${enc(versionId)}` : ""}&notice=${enc("Breakdown saved.")}`));
}

/**
 * Front-end or back-end, the creative code (one per promo) and the planned mail month. The model's product is
 * the creative code's first three characters, so a `product` field is not saved here (the promo's Details
 * product is a different, free-text field).
 */
export async function setPromoModelFields(formData: FormData) {
  const ctx = await promoAction("promo.write");
  const { scope, promo } = await ownPromo(ctx, field(formData, "promoId", 40));
  const db = tenantDb(scope.organizationId);
  const data: Prisma.PromoUpdateManyMutationInput = {};
  if (formData.has("bucket")) {
    // A person's choice overrides the publication's type; "Not set" clears the override (the type resolves again).
    // Refused for a promo of an ungraded type (Pro): it never gets a front-end or back-end bucket.
    const set = await platformTx((tx) => setStaffBucket(tx, promo.id, parseBucket(formData.get("bucket")), ctx.auth.user.id));
    if (!set.ok) redirect(page(promo.id, `tab=versions&error=${enc(set.error)}`));
  }
  if (formData.has("mailMonth")) data.mailMonth = parseMonth(field(formData, "mailMonth", 7));
  if (Object.keys(data).length) await db.promo.updateMany({ where: { id: promo.id }, data });
  if (formData.has("creativeCode")) {
    await setCreativeCode(scope.organizationId, promo.id, field(formData, "creativeCode", 80) || null);
    // A new code changes which results match the promo.
    await retier(scope.organizationId, promo.brandId).catch(() => undefined);
  }
  await auditPromoWrite(scope, { action: "promo.model_fields.updated", targetType: "promo", targetId: promo.id,
    metadata: { fields: ["bucket", "mailMonth", "creativeCode"].filter((k) => formData.has(k)) },
  });
  // "Add creative code" on the Results tab goes back there (its results come from Reporting by the new code).
  if (field(formData, "returnTab", 20) === "results") redirect(page(promo.id, `tab=results&notice=${enc("Creative code saved.")}`));
  redirect(page(promo.id, `tab=versions&notice=${enc("Scoring details saved.")}`));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOf = (value: FormDataEntryValue | null) => (typeof value === "string" && UUID.test(value.trim()) ? value.trim() : null);

/**
 * The promo's publisher, publication and gurus from the Publications registry (the record's pickers). Ids only: the
 * names live in the registry. A publication brings its publisher, and its guru when it has exactly one. Marks the
 * links as set by staff (the link-registry job leaves them alone from then on). Audited as promo.registry_linked.
 */
export async function linkPromoRegistryAction(formData: FormData) {
  const ctx = await promoAction("promo.write");
  const { scope, promo } = await ownPromo(ctx, field(formData, "promoId", 40));
  const links = {
    publisherId: uuidOf(formData.get("publisherId")),
    publicationId: uuidOf(formData.get("publicationId")),
    guruIds: formData.getAll("guruId").map(uuidOf).filter((id): id is string => Boolean(id)).slice(0, 20),
  };
  const index = await loadRegistryIndex({ fresh: true });
  const stored = await platformTx((tx) => setPromoLinks(tx, index, promo.id, links, ctx.auth.user.id));
  clearRegistryCache();
  // Its Brain notes name the new links (re-taught from the stored analysis after the response; no AI).
  if (stored) reteachLinkedPromos([promo.id], ctx.auth.user.id);
  await auditPromoWrite(scope, { action: "promo.registry_linked", targetType: "promo", targetId: promo.id,
    metadata: { publisherId: stored?.publisherId ?? null, publicationId: stored?.publicationId ?? null, gurus: stored?.guruIds.length ?? 0 },
  });
  redirect(page(promo.id, `notice=${enc("Publisher, publication and gurus saved.")}`));
}
