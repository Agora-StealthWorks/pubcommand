/**
 * Copy lab runner: reads each variant (true lead reading + second reading, reused by copy hash), judges all variants
 * together with up to 10 of the product's past promos twice (shuffled orders), and saves the result on the
 * `copy_lab_comparisons` row. One comparison runs at a time per server process; the others wait in a queue, and the
 * result page shows the step through `copyLabState`.
 *
 * Readings are saved to `promo_readings` like the scoring pipeline's (immutable, keyed by copy hash), so the same
 * copy is never read twice. The second reading gets web search only when the planned mail month is this month or later.
 */
import { readS3Config } from "@pubcommand/core";
import { NOT_DRAFT_PROMO, platformTx, tenantDb, type Prisma } from "@pubcommand/db";
import { s3Get } from "@/lib/s3";
import { logAiUsage } from "../ai/usage";
import { averageRuns, bookTraits, type Answer } from "../../../../../modules/promo-studio/model";
import { loadModelArtifact, trainingGroupRows } from "./artifacts";
import { buildLabGroup, copyBand, h2hBand, mergeRankings, separatingAnswers, type Separator, type VariantAnswers } from "./copy-lab";
import type { OwnPromo } from "./h2h-group";
import { cleanForModel, monthKey, openingFrom, r2Key, READER_MODEL, storedRuns, wordCount } from "./pipeline";
import type { BlindInput, TranscribeInput } from "./readers/firewall";
import { RUBRIC_VERSION, R2_WEB_SUFFIX, type Answers, type ReaderPart } from "./readers/rubrics";
import { copyHash, runReading, runTwice, type H2hAnswers, type ReadingResult, type SavedReading } from "./readers/run";
import type { PromoBand, PromoBucket } from "./view-types";

const MIN_TEXT_CHARS = 100;

// ---------------------------------------------------------------------------------------------------------
// What is stored in copy_lab_comparisons

/** One variant in `variants` (JSON). */
export type StoredVariant = {
  key: string;
  label: string;
  /** pasted | docx | pdf_text | vision_transcript | page_capture | version */
  source: string;
  promoId?: string | null;
  versionId?: string | null;
  /** The raw text (a transcript once images or scanned pages were read). */
  text: string;
  /** sha256 of the cleaned copy the readers saw. */
  copyHash: string | null;
  words: number;
  readingIds: { lead: string[]; r2: string[] };
  result?: {
    rank: number;
    band: PromoBand;
    /** "copy": the model's copy-only parts; "h2h": the judge position alone. */
    bandSource: "copy" | "h2h";
    percentile: number;
    position: number;
    separators: Separator[];
    /** Held-rule answers (averaged over two runs), for the side-by-side table. */
    answers: Record<string, number>;
  };
};

/** One judge run in `ranking_run1` / `ranking_run2` (JSON). Empty object while it runs. */
export type StoredRun = { order?: string[]; groupSize?: number; confidence?: number; whyTop?: string; whyBottom?: string; readingId?: string; error?: string };

/** The comparison's settings (front-end or back-end, planned mail month, source promo), kept under `ranking_run1.settings`. */
export type LabSettings = { bucket: PromoBucket; mailMonth: string | null; pastPromos?: number; sourcePromoId?: string | null };

// ---------------------------------------------------------------------------------------------------------
// Progress and the queue

export type CopyLabState = { state: "queued" | "running"; step: string } | { state: "failed"; reason: string } | { state: "done" };

const store = globalThis as unknown as { __copyLabStates?: Map<string, CopyLabState>; __copyLabQueue?: Promise<void> };
const states = (store.__copyLabStates ??= new Map<string, CopyLabState>());

/** Progress of a comparison on this server, or null when it is not running here. */
export function copyLabState(id: string): CopyLabState | null {
  return states.get(id) ?? null;
}

/** Bytes for variants that must be transcribed first (uploaded page images or scanned PDFs). Kept in memory only. */
export type PendingPages = Record<string, TranscribeInput>;

export type RunInput = { organizationId: string; comparisonId: string; actorId: string | null; pages?: PendingPages };

/** Run one comparison after any that are already running (one at a time per process). */
export function enqueueComparison(input: RunInput): Promise<void> {
  states.set(input.comparisonId, { state: "queued", step: "Waiting for another comparison to finish" });
  const run = (store.__copyLabQueue ?? Promise.resolve()).then(() => runComparison(input));
  store.__copyLabQueue = run.catch(() => undefined);
  return run;
}

export async function runComparison(input: RunInput): Promise<void> {
  const step = (s: string) => states.set(input.comparisonId, { state: "running", step: s });
  step("Reading the variants");
  try {
    await compare(input, step);
    states.set(input.comparisonId, { state: "done" });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "The comparison failed.";
    states.set(input.comparisonId, { state: "failed", reason });
    await tenantDb(input.organizationId)
      .copyLabComparison.updateMany({ where: { id: input.comparisonId }, data: { rankingRun1: { error: reason.slice(0, 500) }, rankingRun2: { error: reason.slice(0, 500) } } })
      .catch(() => undefined);
  }
}

// ---------------------------------------------------------------------------------------------------------
// Readings

type Ctx = { organizationId: string; actorId: string | null; promoId: string | null; versionId: string | null };

function saver(ctx: Ctx, ids: string[], overrideHash?: string) {
  return async (r: SavedReading) => {
    const row = await platformTx((tx) =>
      tx.promoReading.create({
        data: {
          orgId: ctx.organizationId, promoId: ctx.promoId, versionId: ctx.versionId, copyHash: overrideHash ?? r.copyHash,
          part: r.part === "transcribe" ? "transcript" : r.part, rubricVersion: r.rubricVersion, readerModel: r.readerModel, run: r.run,
          answers: r.answers as unknown as Prisma.InputJsonValue, inputTokens: r.inputTokens, outputTokens: r.outputTokens,
        },
        select: { id: true },
      }),
    );
    ids.push(row.id);
    await logAiUsage({ organizationId: ctx.organizationId, moduleId: "promo-studio", feature: `promo.copy_lab.${r.part}`, actorId: ctx.actorId, usage: { model: r.readerModel, inputTokens: r.inputTokens, outputTokens: r.outputTokens } });
  };
}

/** Two runs of a reading: the stored pair for this key when there is one, else two new runs (saved). */
async function twoRuns<P extends "lead" | "r2" | "h2h">(
  ctx: Ctx,
  part: P,
  input: BlindInput[P],
  key: string,
  accepted: readonly string[],
  web: boolean,
): Promise<{ runs: (P extends "h2h" ? H2hAnswers : Answers)[]; ids: string[] }> {
  type A = P extends "h2h" ? H2hAnswers : Answers;
  const stored = await storedRuns(key, part as ReaderPart, accepted);
  if (stored.length >= 2) return { runs: stored.map((s) => s.answers as A), ids: stored.map((s) => s.id) };
  const ids: string[] = [];
  const twice = await runTwice({ part, input, model: READER_MODEL, current: web, save: saver(ctx, ids, part === "r2" ? key : undefined) });
  const ok = twice.runs.filter((r): r is Extract<ReadingResult, { status: "ok" }> => r.status === "ok");
  if (!ok.length) throw new Error((twice.runs[0] as { reason?: string }).reason ?? "A reading failed.");
  return { runs: ok.map((r) => r.answers as A), ids };
}

async function fileBytes(file: { data: Uint8Array; storageKey: string | null }): Promise<Uint8Array | null> {
  if (file.data && file.data.length > 0) return file.data;
  const config = readS3Config();
  return file.storageKey && config ? s3Get(config, file.storageKey) : null;
}

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** A promo version's pages (draft files are linked by category `version:<id>`; the primary upload has none). */
async function versionPages(organizationId: string, promoId: string, versionId: string, primary: boolean): Promise<TranscribeInput | null> {
  const files = await tenantDb(organizationId).promoFile.findMany({
    where: { promoId, category: primary ? null : `version:${versionId}`, kind: { in: ["source", "page_image", "draft_source"] } },
    orderBy: [{ pageNumber: "asc" }, { createdAt: "asc" }],
  });
  const pages: { base64: string; mediaType: "image/jpeg" | "image/png" | "image/webp" }[] = [];
  for (const f of files.filter((f) => IMAGE_TYPES.has(f.mimeType))) {
    const bytes = await fileBytes(f);
    if (bytes) pages.push({ base64: Buffer.from(bytes).toString("base64"), mediaType: f.mimeType as "image/jpeg" | "image/png" | "image/webp" });
  }
  if (pages.length) return { pages };
  const pdf = files.find((f) => f.mimeType === "application/pdf");
  const bytes = pdf ? await fileBytes(pdf) : null;
  return bytes ? { pdf: { base64: Buffer.from(bytes).toString("base64") } } : null;
}

// ---------------------------------------------------------------------------------------------------------
// The comparison

/** This organization's own scored promos of the product (for the judge group), the source promo left out. */
async function ownProductPromos(organizationId: string, product: string, excludePromoId: string | null): Promise<OwnPromo[]> {
  const db = tenantDb(organizationId);
  const others = await db.promo.findMany({
    where: { ...NOT_DRAFT_PROMO, deletedAt: null, mergedIntoId: null, currentPredictionId: { not: null }, ...(excludePromoId ? { id: { not: excludePromoId } } : {}) },
    select: { id: true, title: true, filename: true, promoCode: true, currentPredictionId: true },
  });
  if (!others.length) return [];
  const predictions = await platformTx((tx) =>
    tx.promoPrediction.findMany({ where: { id: { in: others.map((o) => o.currentPredictionId!) }, product }, select: { promoId: true, versionId: true, codeKey: true, mailMonth: true, bucket: true } }),
  );
  const versions = await db.promoVersion.findMany({ where: { id: { in: predictions.map((p) => p.versionId).filter((v): v is string => Boolean(v)) } }, select: { id: true, text: true } });
  const out: OwnPromo[] = [];
  for (const p of predictions) {
    const o = others.find((x) => x.id === p.promoId);
    const v = versions.find((x) => x.id === p.versionId);
    if (!o || !v) continue;
    out.push({ id: o.id, codeKey: p.codeKey, launchMonth: monthKey(p.mailMonth), bucket: p.bucket === "back_end" ? "be" : "fe", cleanCopy: cleanForModel(v.text, { promoCode: o.promoCode, fileName: o.filename, title: o.title }) });
  }
  return out;
}

async function compare(input: RunInput, step: (s: string) => void): Promise<void> {
  const db = tenantDb(input.organizationId);
  const row = await db.copyLabComparison.findFirst({ where: { id: input.comparisonId } });
  if (!row) throw new Error("That comparison no longer exists.");
  const variants = row.variants as unknown as StoredVariant[];
  const settings = ((row.rankingRun1 as { settings?: LabSettings }).settings ?? { bucket: "front_end", mailMonth: null }) as LabSettings;
  const bucket: PromoBucket = settings.bucket === "back_end" ? "back_end" : "front_end";
  const mb = bucket === "back_end" ? "be" : "fe";
  const offerType = bucket === "back_end" ? "back-end" : "front-end";
  const month = settings.mailMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(settings.mailMonth) ? settings.mailMonth : null;
  // Web search only for copy that mails this month or later (never for past promos).
  const web = Boolean(month && month >= new Date().toISOString().slice(0, 7));

  // Source promos' metadata: stripped from the copy the readers see.
  const sourceIds = [...new Set(variants.map((v) => v.promoId).filter((v): v is string => Boolean(v)))];
  const sources = sourceIds.length ? await db.promo.findMany({ where: { ...NOT_DRAFT_PROMO, id: { in: sourceIds } }, select: { id: true, title: true, filename: true, promoCode: true } }) : [];
  const codes = sourceIds.length ? await db.promoCode.findMany({ where: { promoId: { in: sourceIds } }, select: { promoId: true, code: true, codeKey: true, kind: true } }) : [];

  const cleaned: { key: string; clean: string }[] = [];
  const answers: VariantAnswers[] = [];
  const leadRuns = new Map<string, Answers[]>();
  for (const [i, v] of variants.entries()) {
    const ctx: Ctx = { organizationId: input.organizationId, actorId: input.actorId, promoId: v.promoId ?? null, versionId: v.versionId ?? null };
    if (v.text.trim().length < MIN_TEXT_CHARS) {
      step(`Transcribing variant ${v.key}`);
      let pages = input.pages?.[v.key] ?? null;
      if (!pages && v.promoId && v.versionId) {
        const version = await db.promoVersion.findFirst({ where: { id: v.versionId, promoId: v.promoId }, select: { isPrimary: true } });
        pages = version ? await versionPages(input.organizationId, v.promoId, v.versionId, version.isPrimary) : null;
      }
      if (!pages) throw new Error(`Variant ${v.key} has no copy to read.`);
      const ids: string[] = [];
      const t = await runReading({ part: "transcribe", input: pages, model: READER_MODEL, run: 1, save: saver(ctx, ids) });
      if (t.status !== "ok") throw new Error(`Variant ${v.key} could not be transcribed: ${t.reason}`);
      v.text = String((t.answers as Answers).text ?? "");
      v.source = v.source === "version" ? "version" : "vision_transcript";
      if (v.text.trim().length < MIN_TEXT_CHARS) throw new Error(`The transcription of variant ${v.key} found too little copy.`);
    }
    const src = sources.find((s) => s.id === v.promoId);
    const clean = cleanForModel(v.text, { promoCode: src?.promoCode, fileName: src?.filename, title: src?.title, codes: codes.filter((c) => c.promoId === v.promoId).map((c) => c.code) });
    if (clean.length < MIN_TEXT_CHARS) throw new Error(`After cleaning, variant ${v.key} has too little copy to read.`);
    const hash = copyHash(clean);
    v.copyHash = hash;
    v.words = wordCount(clean);
    step(`Reading variant ${v.key} (${i + 1} of ${variants.length}): lead and second reading`);
    const [lead, r2] = await Promise.all([
      twoRuns(ctx, "lead", { copy: clean }, hash, [RUBRIC_VERSION.lead], false),
      twoRuns(ctx, "r2", { copy: clean, offerType, ...(month ? { launchMonth: month } : {}) }, r2Key(hash, month, offerType), [RUBRIC_VERSION.r2, RUBRIC_VERSION.r2 + R2_WEB_SUFFIX], web),
    ]);
    v.readingIds = { lead: lead.ids, r2: r2.ids };
    leadRuns.set(v.key, lead.runs);
    answers.push({ key: v.key, lead: averageRuns(lead.runs as Record<string, Answer>[]), r2: averageRuns(r2.runs as Record<string, Answer>[]) });
    cleaned.push({ key: v.key, clean });
  }

  step("Head-to-head: ranking the variants with the product's past promos (twice, order shuffled)");
  const sourceCode = codes.find((c) => c.promoId === settings.sourcePromoId && c.kind === "creative")?.codeKey ?? null;
  const group = buildLabGroup({
    variants: cleaned.map((c) => ({ key: c.key, cleanCopy: c.clean })),
    product: row.product,
    bucket: mb,
    launchMonth: month,
    corpus: row.product ? await trainingGroupRows() : [],
    own: row.product ? await ownProductPromos(input.organizationId, row.product, settings.sourcePromoId ?? null) : [],
    excludeCodeKey: sourceCode,
  });
  const judgeCtx: Ctx = { organizationId: input.organizationId, actorId: input.actorId, promoId: null, versionId: null };
  const judgeIds: string[] = [];
  const twice = await runTwice({ part: "h2h", input: { items: group.items }, model: READER_MODEL, save: saver(judgeCtx, judgeIds) });
  const runs = twice.runs.map((r) => (r.status === "ok" ? (r.answers as H2hAnswers) : null));
  const ok = runs.filter((r): r is H2hAnswers => r !== null);
  if (!ok.length) throw new Error(`The head-to-head judge failed: ${(twice.runs[0] as { reason?: string }).reason ?? "no answer"}`);
  const merged = mergeRankings(ok);

  step("Bands and the answers that separate the variants");
  const separators = separatingAnswers(answers, bucket, Boolean(month));
  const art = await loadModelArtifact().catch(() => null);
  for (const v of variants) {
    const a = answers.find((x) => x.key === v.key)!;
    const position = merged.positions[v.key] ?? 0;
    let band: { band: PromoBand; percentile: number; source: "copy" | "h2h" };
    try {
      if (!art) throw new Error("no artifact");
      const c = copyBand(
        { bucket: mb, product: row.product, secondReading: a.r2, leadReading: openingFrom(averageRuns((leadRuns.get(v.key) ?? []) as Record<string, Answer>[])), traits: bookTraits(cleaned.find((c) => c.key === v.key)!.clean, mb), hasMailMonth: Boolean(month) },
        art,
      );
      band = { band: c.band, percentile: c.percentile, source: "copy" };
    } catch {
      const h = h2hBand(position, merged.groupSize);
      band = { band: h.band, percentile: h.share, source: "h2h" };
    }
    const shown: Record<string, number> = {};
    for (const s of Object.values(separators).flat()) {
      const [part, ...rest] = s.factor.split(".");
      const value = Number((part === "lead" ? a.lead : a.r2)[rest.join(".")]);
      if (Number.isFinite(value)) shown[s.factor] = Math.round(value * 100) / 100;
    }
    v.result = { rank: merged.order.indexOf(v.key) + 1, band: band.band, bandSource: band.source, percentile: band.percentile, position, separators: separators[v.key] ?? [], answers: shown };
  }

  const stored = (i: number): StoredRun => {
    const r = runs[i];
    const base: StoredRun = r
      ? { order: r.ranking.filter((l) => l.startsWith("variant:")).map((l) => l.slice(8)), groupSize: r.ranking.length, confidence: r.confidence, whyTop: r.why_top, whyBottom: r.why_bottom, readingId: judgeIds[i] }
      : { error: (twice.runs[i] as { reason?: string }).reason ?? "No answer." };
    return base;
  };
  await db.copyLabComparison.updateMany({
    where: { id: input.comparisonId },
    data: {
      variants: variants as unknown as Prisma.InputJsonValue,
      rankingRun1: { ...stored(0), settings: { ...settings, pastPromos: group.pastPromos } } as unknown as Prisma.InputJsonValue,
      rankingRun2: stored(1) as unknown as Prisma.InputJsonValue,
      tooClose: merged.tooClose,
    },
  });
}

