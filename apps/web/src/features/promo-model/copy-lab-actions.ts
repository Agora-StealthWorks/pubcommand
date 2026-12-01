"use server";

/**
 * Copy lab actions: start a comparison, record the split-test winner, run a comparison again. All need
 * promo.write in the brand and are audited (target `copy_lab_comparison`).
 *
 * New comparison form fields: `title`, `product` (3-letter pub code), `bucket` (front_end | back_end), `mailMonth`
 * (YYYY-MM, optional), `sourcePromoId` (optional), `count`, then per variant i (0-based): `label_i`, and one of
 * `versionId_i` (a promo version, with `promoId_i`), `text_i` (pasted) or `file_i` (one Word/PDF/text file, or
 * several page images).
 */
import { aiConfigured } from "@pubcommand/ai";
import { appendOrgAudit, tenantDb, type Prisma } from "@pubcommand/db";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { extractSource } from "../promos/server";
import { promoAction } from "../promos/guard";
import { isConsoleContext, promoScope } from "../promos/record-scope";
import { COPY_LAB_PATH } from "./copy-lab-href";
import { MAX_VARIANTS, MIN_VARIANTS, VARIANT_KEYS } from "./copy-lab";
import { copyLabState, enqueueComparison, type LabSettings, type PendingPages, type StoredRun, type StoredVariant } from "./copy-lab-run";
import { parseMonth } from "./codes";

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const IMAGE_TYPES: Record<string, "image/png" | "image/jpeg" | "image/webp"> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
const MIN_PASTED_CHARS = 100;

const field = (formData: FormData, key: string, max = 300) => String(formData.get(key) ?? "").trim().slice(0, max);
const enc = encodeURIComponent;
const fail: (message: string) => never = (message) => redirect(`${COPY_LAB_PATH}?new=1&error=${enc(message)}`);

/** Start a comparison: save the variants, then read and judge them in the background (one at a time per server). */
export async function createComparison(formData: FormData) {
  const ctx = await promoAction("promo.write", COPY_LAB_PATH);
  if (!aiConfigured()) fail("The AI key is not set, so Copy lab cannot run yet.");
  const db = tenantDb(ctx.resolved.id);
  const count = Math.min(MAX_VARIANTS, Math.max(0, Number.parseInt(field(formData, "count", 2), 10) || 0));
  const bucketRaw = field(formData, "bucket", 20);
  if (bucketRaw !== "front_end" && bucketRaw !== "back_end") fail("Choose front-end or back-end.");
  const product = field(formData, "product", 10).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3);
  const month = parseMonth(field(formData, "mailMonth", 7));
  const sourcePromoId = field(formData, "sourcePromoId", 40) || null;

  const variants: StoredVariant[] = [];
  const pages: PendingPages = {};
  for (let i = 0; i < count; i += 1) {
    const key = VARIANT_KEYS[variants.length]!;
    const label = field(formData, `label_${i}`, 120) || `Variant ${key}`;
    const versionId = field(formData, `versionId_${i}`, 40);
    const promoId = field(formData, `promoId_${i}`, 40);
    const base = { key, label, readingIds: { lead: [], r2: [] }, copyHash: null, words: 0 };
    if (versionId && promoId) {
      // In the console a variant may be a version of any organization's promo (read in its owner organization).
      const scope = isConsoleContext(ctx) ? await promoScope(ctx, promoId) : null;
      const version = scope?.console
        ? await tenantDb(scope.organizationId).promoVersion.findFirst({ where: { id: versionId, promoId, brandId: scope.brandId }, select: { id: true, text: true } })
        : await db.promoVersion.findFirst({ where: { id: versionId, promoId, brandId: ctx.brand.id }, select: { id: true, text: true } });
      if (!version) fail(`Variant ${key}: that promo version no longer exists.`);
      variants.push({ ...base, source: "version", promoId, versionId, text: version!.text });
      continue;
    }
    const uploads = formData.getAll(`file_${i}`).filter((f): f is File => f instanceof File && f.size > 0);
    const pasted = field(formData, `text_${i}`, 2_000_000);
    if (!uploads.length && !pasted) continue; // an empty row
    if (uploads.some((f) => f.size > MAX_FILE_BYTES)) fail(`Variant ${key}: that file is over 50 MB.`);
    const imageType = (f: File) => IMAGE_TYPES[f.name.toLowerCase().split(".").pop() ?? ""];
    if (uploads.length && uploads.every((f) => imageType(f))) {
      if (uploads.length > 40) fail(`Variant ${key}: choose up to 40 page images.`);
      pages[key] = { pages: await Promise.all(uploads.map(async (f) => ({ base64: Buffer.from(await f.arrayBuffer()).toString("base64"), mediaType: imageType(f)! }))) };
      variants.push({ ...base, source: "page_capture", text: "" });
      continue;
    }
    if (uploads.length > 1) fail(`Variant ${key}: choose one Word or PDF file, or several page images.`);
    if (!uploads.length) {
      if (pasted.length < MIN_PASTED_CHARS) fail(`Variant ${key}: paste at least a few sentences of copy.`);
      variants.push({ ...base, source: "pasted", text: pasted });
      continue;
    }
    const extracted = await extractSource(uploads[0]!, "");
    if ("error" in extracted) fail(`Variant ${key}: ${extracted.error}`);
    const x = extracted as Exclude<typeof extracted, { error: string }>;
    if (x.inputType === "scanned-pdf" && x.file) {
      pages[key] = { pdf: { base64: x.file.data.toString("base64") } };
      variants.push({ ...base, source: "vision_transcript", text: "" });
      continue;
    }
    variants.push({ ...base, source: x.inputType === "docx" ? "docx" : x.inputType === "pdf" ? "pdf_text" : "pasted", text: x.text.trim() });
  }
  if (variants.length < MIN_VARIANTS) fail(`Add at least ${MIN_VARIANTS} variants.`);

  const settings: LabSettings = { bucket: bucketRaw as LabSettings["bucket"], mailMonth: month ? month.toISOString().slice(0, 7) : null, sourcePromoId };
  const title = field(formData, "title", 160) || `${product || "Copy"} · ${variants.map((v) => v.label).join(" vs ").slice(0, 120)}`;
  const row = await db.copyLabComparison.create({
    data: {
      organizationId: ctx.resolved.id, brandId: ctx.brand.id, product, title,
      variants: variants as unknown as Prisma.InputJsonValue,
      rankingRun1: { settings } as unknown as Prisma.InputJsonValue, rankingRun2: {},
      createdById: ctx.auth.user.id,
    },
    select: { id: true },
  });
  await appendOrgAudit(ctx.resolved.id, {
    actorId: ctx.auth.user.id, action: "copy_lab_comparison.created", targetType: "copy_lab_comparison", targetId: row.id,
    metadata: { variants: variants.length, product, bucket: settings.bucket, sources: variants.map((v) => v.source), sourcePromoId },
  });
  const job = { organizationId: ctx.resolved.id, comparisonId: row.id, actorId: ctx.auth.user.id, pages };
  after(() => enqueueComparison(job));
  redirect(`${COPY_LAB_PATH}/${row.id}?notice=${enc("Comparison started: this takes a few minutes.")}`);
}

async function ownComparison(organizationId: string, brandId: string, id: string) {
  const row = await tenantDb(organizationId).copyLabComparison.findFirst({ where: { id, brandId } });
  if (!row) redirect(`${COPY_LAB_PATH}?error=${enc("That comparison no longer exists.")}`);
  return row!;
}

/** Record which variant won the split test (or clear it with an empty `winner`). Stores the winner and the date. */
export async function recordSplitTestWinner(formData: FormData) {
  const ctx = await promoAction("promo.write", COPY_LAB_PATH);
  const row = await ownComparison(ctx.resolved.id, ctx.brand.id, field(formData, "comparisonId", 40));
  const winner = field(formData, "winner", 5);
  const keys = (row.variants as unknown as StoredVariant[]).map((v) => v.key);
  if (winner && !keys.includes(winner)) redirect(`${COPY_LAB_PATH}/${row.id}?error=${enc("Pick one of the variants.")}`);
  await tenantDb(ctx.resolved.id).copyLabComparison.updateMany({
    where: { id: row.id },
    data: { splitTestWinner: winner || null, recordedAt: winner ? new Date() : null },
  });
  const run1 = row.rankingRun1 as StoredRun;
  await appendOrgAudit(ctx.resolved.id, {
    actorId: ctx.auth.user.id, action: winner ? "copy_lab_comparison.winner_recorded" : "copy_lab_comparison.winner_cleared", targetType: "copy_lab_comparison", targetId: row.id,
    metadata: { winner: winner || null, toolTopPick: run1.order?.[0] ?? null, tooClose: row.tooClose },
  });
  redirect(`${COPY_LAB_PATH}/${row.id}?notice=${enc(winner ? "Split-test winner recorded." : "Winner cleared.")}`);
}

/** Run a comparison again (after it failed or did not finish). Stored readings are reused. */
export async function rerunComparison(formData: FormData) {
  const ctx = await promoAction("promo.write", COPY_LAB_PATH);
  const row = await ownComparison(ctx.resolved.id, ctx.brand.id, field(formData, "comparisonId", 40));
  const state = copyLabState(row.id);
  if (state && (state.state === "queued" || state.state === "running")) redirect(`${COPY_LAB_PATH}/${row.id}?notice=${enc("Already running.")}`);
  const settings = (row.rankingRun1 as { settings?: LabSettings }).settings ?? null;
  await tenantDb(ctx.resolved.id).copyLabComparison.updateMany({ where: { id: row.id }, data: { rankingRun1: { settings } as unknown as Prisma.InputJsonValue, rankingRun2: {}, tooClose: false } });
  await appendOrgAudit(ctx.resolved.id, { actorId: ctx.auth.user.id, action: "copy_lab_comparison.rerun", targetType: "copy_lab_comparison", targetId: row.id, metadata: {} });
  const job = { organizationId: ctx.resolved.id, comparisonId: row.id, actorId: ctx.auth.user.id };
  after(() => enqueueComparison(job));
  redirect(`${COPY_LAB_PATH}/${row.id}?notice=${enc("Running it again.")}`);
}
