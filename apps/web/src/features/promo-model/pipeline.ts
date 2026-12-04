/**
 * Promo Model v1 scoring pipeline (plan §3, §5.4): one version of a promo's copy → blind readings → a FROZEN
 * prediction.
 *
 * 1. The version's text (a primary `promo_versions` row is made from `promos.source_text` on first use; scanned
 *    PDFs and page images are transcribed by the `transcribe` reading and saved as a `vision_transcript` version).
 * 2. cleanCopy + metadata tokens stripped (promo code, creative codes, file name, title) → copy hash.
 * 3. Readings r1, r2, opening: reused when stored for the same copy hash, part, rubric version and reader model;
 *    otherwise run twice and saved to `promo_readings` (immutable). r2 gets the launch month (mail month) and the
 *    offer type, and web search only in the `pre_mail` scoring context (scoringContext below); every other run is a
 *    `backtest`, stored in the prediction's parts.context.
 * 4. Head-to-head against the product's earlier promos (h2h-group.ts), judged twice with shuffled orders.
 * 5. bookTraits + scorePromo (pure code over the production artifact, PRODUCTION_MODEL_VERSION) → a `promo_predictions`
 *    row, written once and frozen with its modelVersion. Under a transaction-level advisory lock, a second prediction
 *    for the same promo and copy (from any model version) is only added by an explicit Score now.
 *
 * At most MAX_CONCURRENT_SCORING runs go at once on a server; the others wait in memory.
 *
 * FIREWALL: readers and the judge get only what buildBlindRequest accepts (cleaned copy, launch month, offer type,
 * excerpts). Results (pulls, sales, the corpus's pullRank) are read only to decide `late`, the product average
 * and the result shown later; none of them goes into a request.
 */
import { ownerWhere } from "./visibility";
import MAIL_MONTHS from "../../../../../modules/promo-studio/model/artifacts/mail-months.json";
import { DEFAULT_MODEL, jevConfigured } from "@pubcommand/ai";
import { readS3Config } from "@pubcommand/core";
import { NOT_DRAFT_PROMO, appendOrgAudit, platformTx, tenantDb, type Prisma } from "@pubcommand/db";
import { s3Get } from "@/lib/s3";
import { logAiUsage, type AiChargeTo } from "../ai/usage";
import { averageRuns, bookTraits, cleanCopy, metadataTokens, percentile, scorePromo, stripTokens, type Answer, type OpeningReading } from "../../../../../modules/promo-studio/model";
import { normalizeCode, promoCodeKeys } from "../../../../../modules/promo-studio/performance";
import type { SectionKey } from "../../../../../modules/promo-studio/sections";
import { loadModelArtifact, trainingGroupRows } from "./artifacts";
import { buildH2hGroup, h2hPosition, type OwnPromo } from "./h2h-group";
import { classifyBucket } from "./classify";
import { bucketOfPromoType } from "./registry-core";
import { linkPromoRegistry, refreshPromoTypes, ungradedReasonOfPromo } from "./registry-links";
import { parseOffer } from "../../../../../modules/promo-studio/parse";
import { breakdownFromSections, readBreakdown } from "./review-parse";
import type { OfferType } from "./readers/excerpts";
import type { BlindInput, TranscribeInput } from "./readers/firewall";
import { RUBRIC_VERSION, R2_WEB_SUFFIX, type Answers, type ReaderPart } from "./readers/rubrics";
import { copyHash, inputHash, runTwice, runReading, type H2hAnswers, type ReadingResult, type SavedReading } from "./readers/run";
import type { PromoBucket, ScoringState } from "./view-types";
import { isUngradedPromo, loadUngraded, withoutUngraded } from "./ungraded";

/** The reader model readings are run with and reused for. */
export const READER_MODEL = DEFAULT_MODEL;
/** Below this many characters a promo's text is treated as missing (a scanned PDF or an image). */
export const MIN_TEXT_CHARS = 200;

// ---------------------------------------------------------------------------------------------------------
// Pure helpers

/** "YYYY-MM" of a date (UTC), or null. */
export function monthKey(date: Date | null | undefined): string | null {
  return date ? date.toISOString().slice(0, 7) : null;
}

/** "YYYY-MM" (or "YYYY-MM-DD") → the first day of that month (UTC), or null. */
export function monthDate(value: string | null | undefined): Date | null {
  const m = /^(\d{4})-(0[1-9]|1[0-2])(?:-\d{2})?$/.exec(value?.trim() ?? "");
  return m ? new Date(`${m[1]}-${m[2]}-01T00:00:00Z`) : null;
}

/**
 * Front-end or back-end: the promo's stored bucket (always the resolved type: staff override → publication funnel →
 * promo type → Jev, registry-core resolvePromoType), else its Analyzer type for rows not resolved yet.
 * A promo whose publication type is its own group (Pro) or not graded is stored with no bucket and source
 * "publication": it has no bucket (never its Analyzer type), so it is never counted as front-end or back-end.
 * Callers that read promos select bucketSource for this.
 */
export function bucketOf(promo: { bucket: string | null; promoType: string | null; bucketSource?: string | null }): PromoBucket | null {
  if (promo.bucket === "front_end" || promo.bucket === "back_end") return promo.bucket;
  if (promo.bucketSource === "publication") return null;
  return bucketOfPromoType(promo.promoType);
}

export const modelBucket = (b: PromoBucket): "fe" | "be" => (b === "back_end" ? "be" : "fe");
const offerTypeOf = (b: PromoBucket): OfferType => (b === "back_end" ? "back-end" : "front-end");

/** The product: the first three characters of the creative code key (`TPU`, `AWN`). */
export function productOf(codeKey: string | null | undefined): string {
  return codeKey ? normalizeCode(codeKey).slice(0, 3) : "";
}

/** Scored after the creative code's first sale: kept out of tracking. */
export function isLate(firstSale: Date | null, now: Date): boolean {
  return Boolean(firstSale && firstSale.getTime() <= now.getTime());
}

/** The copy the readers see: cleaned, with metadata tokens (codes, file name, title words) removed. */
export function cleanForModel(text: string, meta: { promoCode?: string | null; fileName?: string | null; title?: string | null; codes?: readonly string[] }): string {
  const tokens = [...metadataTokens(meta), ...(meta.codes ?? []).filter((c) => c.trim().length >= 3)];
  return stripTokens(cleanCopy(text).text, tokens).replace(/[ \t]+\n/g, "\n").trim();
}

/** The promo_versions source for a promo's original upload. */
export function versionSourceOf(inputType: string): string {
  return inputType === "docx" ? "docx" : inputType === "pdf" ? "pdf_text" : inputType === "scanned-pdf" ? "vision_transcript" : "pasted";
}

export const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** Opening-reading answers (averaged) in the shape scorePromo takes. */
export function openingFrom(answers: Record<string, Answer>): OpeningReading {
  const n = (k: string) => (typeof answers[k] === "number" ? (answers[k] as number) : Number(answers[k] ?? 0)) || 0;
  return {
    new: n("new"), one: n("one"), hook: n("hook"), spec: n("spec"), event: n("event"), emo: n("emo"), cred: n("cred"), big: n("big"), topic: n("topic"),
    type: String(answers.type ?? ""), fmt: String(answers.fmt ?? ""), gut: n("gut"),
  };
}

/**
 * `pre_mail`: a genuine prediction made before the promo mails. Only these get web search on the second reading and
 * count in tracking. Everything else (a past or missing mail month, a code with sales or a Reporting mail date in the
 * past, a past run start date, a promo brought in from iSpy, Intel or an import, a re-review) is a `backtest`.
 */
export type ScoringContext = "pre_mail" | "backtest";

/** Promos created from these sources are always backtests: they are copies of promos that already mailed. */
const IMPORTED_SOURCE = /^(intel-|ispy-|vault:|oxfordhub|past-data|import)/i;

export function scoringContext(input: {
  /** "YYYY-MM": the version's or promo's planned mail month (not Reporting's). */
  plannedMonth: string | null;
  /** Reporting's earliest mail month for the code, when known. */
  reportedMonth?: string | null;
  /** The code has any sale (promo_pulls or sales_records). */
  hasSales: boolean;
  runStartDate?: Date | null;
  source?: string | null;
  copiedFromId?: string | null;
  /** Scored from a re-review of a promo that already had an analysis. */
  earlierAnalysis?: boolean;
  now: Date;
}): ScoringContext {
  const thisMonth = monthKey(input.now)!;
  const today = input.now.toISOString().slice(0, 10);
  if (!input.plannedMonth || input.plannedMonth < thisMonth) return "backtest";
  if (input.hasSales) return "backtest";
  if (input.reportedMonth && input.reportedMonth < thisMonth) return "backtest";
  if (input.runStartDate && input.runStartDate.toISOString().slice(0, 10) < today) return "backtest";
  if (input.copiedFromId || (input.source && IMPORTED_SOURCE.test(input.source))) return "backtest";
  if (input.earlierAnalysis) return "backtest";
  return "pre_mail";
}

/** `promos.source` of a promo created through Promo Analyzer's upload form. */
export const UPLOAD_SOURCE = "upload";

/**
 * Whether a finished review starts scoring by itself: only for a promo with no prediction yet that was created through
 * the upload form with a planned mail month, on its first review. Re-analysis (bulk or one), iSpy and Intel promos and
 * older promos are scored only by Score now, so a bulk re-analysis never spends the readings' tokens on old promos.
 * (A draft added with "Score it" is scored by addDraft itself.)
 */
export function shouldAutoScore(promo: { source: string | null; mailMonth: Date | null; currentPredictionId: string | null }, counts: { analyses: number; predictions: number }): boolean {
  return promo.source === UPLOAD_SOURCE && Boolean(promo.mailMonth) && !promo.currentPredictionId && counts.predictions === 0 && counts.analyses <= 1;
}

/** The key r2 readings are stored and reused under: the copy hash plus what else the reader saw. */
export function r2Key(hash: string, launchMonth: string | null, offerType: OfferType): string {
  return `${hash}|${launchMonth ?? "no-month"}|${offerType}`;
}

// ---------------------------------------------------------------------------------------------------------
// Progress (the record page reads it through scoringState)

const store = globalThis as unknown as { __promoModelScoring?: Map<string, ScoringState> };
const states = (store.__promoModelScoring ??= new Map<string, ScoringState>());
const running = new Set<string>();

/** Scoring runs allowed at once on this server; the rest wait in memory, first come first served. */
export const MAX_CONCURRENT_SCORING = 2;
const gateStore = globalThis as unknown as { __promoModelGate?: { active: number; queue: (() => void)[] } };
const gate = (gateStore.__promoModelGate ??= { active: 0, queue: [] });

async function acquireSlot(): Promise<void> {
  if (gate.active < MAX_CONCURRENT_SCORING) {
    gate.active += 1;
    return;
  }
  // The finishing run hands its slot straight to the next one (active stays the same).
  await new Promise<void>((resolve) => gate.queue.push(resolve));
}

function releaseSlot(): void {
  const next = gate.queue.shift();
  if (next) next();
  else gate.active = Math.max(0, gate.active - 1);
}

/** Running and waiting scoring runs on this server. */
export const scoringSlots = () => ({ active: gate.active, queued: gate.queue.length });

/** Scanned copy whose transcription failed recently (promo:version → when): automatic runs do not retry it for an hour. */
const TRANSCRIBE_RETRY_MS = 60 * 60 * 1000;
const transcribeStore = globalThis as unknown as { __promoModelTranscribeFailed?: Map<string, number> };
const transcribeFailed = (transcribeStore.__promoModelTranscribeFailed ??= new Map<string, number>());

/** In-memory progress of the newest scoring run of a promo on this server, or null when none ran here. */
export function scoringState(promoId: string): ScoringState | null {
  return states.get(promoId) ?? null;
}

const setStep = (promoId: string, step: string, startedAt: string) => states.set(promoId, { state: "running", step, startedAt });

// ---------------------------------------------------------------------------------------------------------
// Database helpers

type Db = ReturnType<typeof tenantDb>;
type PromoRow = NonNullable<Awaited<ReturnType<Db["promo"]["findFirst"]>>>;
type VersionRow = NonNullable<Awaited<ReturnType<Db["promoVersion"]["findFirst"]>>>;

/** The promo's creative code: the first creative promo_codes row, else the first code in promos.promo_code. */
async function creativeCodeOf(db: Db, promo: PromoRow): Promise<{ code: string | null; codeKey: string | null; all: string[] }> {
  const codes = await db.promoCode.findMany({ where: { promoId: promo.id }, orderBy: { createdAt: "asc" } });
  const creative = codes.find((c) => c.kind === "creative");
  const fallback = promoCodeKeys(promo.promoCode)[0] ?? null;
  const code = creative?.code ?? (promo.promoCode ? promo.promoCode.split(/[,;\n]+/)[0]!.trim() : null);
  return { code: code || null, codeKey: creative?.codeKey ?? fallback, all: [...codes.map((c) => c.code), ...(promo.promoCode ? promo.promoCode.split(/[,;\n]+/).map((c) => c.trim()) : [])].filter(Boolean) };
}

/** The code's first sale (promo_pulls, else sales_records) and its earliest Reporting mail month. */
async function salesFacts(codeKey: string | null): Promise<{ firstSale: Date | null; mailMonth: string | null }> {
  if (!codeKey) return { firstSale: null, mailMonth: null };
  return platformTx(async (tx) => {
    const pull = await tx.promoPull.findFirst({ where: { codeKey }, orderBy: { firstSale: "asc" }, select: { firstSale: true, mailMonth: true } });
    const rows = await tx.$queryRaw<{ first_sale: Date | null; mail: Date | null }[]>`
      SELECT min(sale_date) AS first_sale, min(mail_date) AS mail FROM sales_records
      WHERE regexp_replace(upper(creative_code), '[^A-Z0-9]', '', 'g') = ${codeKey}`;
    const sale = rows[0]?.first_sale ?? null;
    const firstSale = [pull?.firstSale ?? null, sale].filter((d): d is Date => Boolean(d)).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
    // Reporting's Mail date is still filling in; fall back to the testbed's earliest mail month per code (dates only).
    const fallback = (MAIL_MONTHS as { months: Record<string, string> }).months[codeKey] ?? null;
    return { firstSale, mailMonth: monthKey(rows[0]?.mail ?? pull?.mailMonth ?? null) ?? (fallback ? fallback.slice(0, 7) : null) };
  });
}

async function fileBytes(file: { data: Uint8Array; storageKey: string | null }): Promise<Uint8Array | null> {
  if (file.data && file.data.length > 0) return file.data;
  const config = readS3Config();
  return file.storageKey && config ? s3Get(config, file.storageKey) : null;
}

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/**
 * The transcription input for a promo (or one draft version): page images when there are any, else the source
 * PDF. Draft files are linked by category `version:<id>`; the promo's own upload has no category.
 */
async function transcribeInput(db: Db, promoId: string, versionId: string | null): Promise<TranscribeInput | null> {
  const files = await db.promoFile.findMany({
    where: { promoId, category: versionId ? `version:${versionId}` : null, kind: { in: ["source", "page_image", "draft_source"] } },
    orderBy: [{ pageNumber: "asc" }, { createdAt: "asc" }],
  });
  const images = files.filter((f) => IMAGE_TYPES.has(f.mimeType));
  if (images.length) {
    const pages: { base64: string; mediaType: "image/jpeg" | "image/png" | "image/webp" }[] = [];
    for (const f of images) {
      const bytes = await fileBytes(f);
      if (bytes) pages.push({ base64: Buffer.from(bytes).toString("base64"), mediaType: f.mimeType as "image/jpeg" | "image/png" | "image/webp" });
    }
    if (pages.length) return { pages };
  }
  const pdf = files.find((f) => f.mimeType === "application/pdf");
  const bytes = pdf ? await fileBytes(pdf) : null;
  return bytes ? { pdf: { base64: Buffer.from(bytes).toString("base64") } } : null;
}

type Ctx = { organizationId: string; promoId: string; actorId: string | null; versionId: string | null; codeKey: string | null; readingIds: string[]; chargeTo: AiChargeTo | null; onUsage?: ((usage: ReadingUsage) => void) | null };

/** One saved reading's spend, reported to a caller that keeps a budget (the score-unscored job). */
export type ReadingUsage = { part: string; model: string; inputTokens: number; outputTokens: number; costUsd: number | null };

/** Save one successful run as an immutable promo_readings row (and log its tokens). */
function saver(ctx: Ctx, overrideHash?: string) {
  return async (r: SavedReading) => {
    const row = await platformTx((tx) =>
      tx.promoReading.create({
        data: {
          orgId: ctx.organizationId, promoId: ctx.promoId, versionId: ctx.versionId, codeKey: ctx.codeKey, copyHash: overrideHash ?? r.copyHash,
          // The table's check constraint names the transcription part "transcript".
          part: r.part === "transcribe" ? "transcript" : r.part, rubricVersion: r.rubricVersion, readerModel: r.readerModel, run: r.run, answers: r.answers as unknown as Prisma.InputJsonValue,
          inputTokens: r.inputTokens, outputTokens: r.outputTokens,
        },
        select: { id: true },
      }),
    );
    ctx.readingIds.push(row.id);
    await logAiUsage({ organizationId: ctx.organizationId, moduleId: "promo-studio", feature: `promo.model.${r.part}`, actorId: ctx.actorId, chargeTo: ctx.chargeTo, usage: { model: r.readerModel, inputTokens: r.inputTokens, outputTokens: r.outputTokens } });
    ctx.onUsage?.({ part: r.part, model: r.readerModel, inputTokens: r.inputTokens, outputTokens: r.outputTokens, costUsd: r.costUsd ?? null });
  };
}

type Runs<A> = { runs: A[]; ids: string[]; rubricVersion: string; readerModel: string; reused: boolean; extra?: { tooCloseToCall?: boolean; agreement?: number } };

/** Stored runs (latest per run number) for a key, part and accepted rubric versions, read by READER_MODEL. */
export async function storedRuns(hash: string, part: ReaderPart, rubricVersions: readonly string[]): Promise<{ id: string; run: number; answers: unknown; rubricVersion: string; readerModel: string }[]> {
  const rows = await platformTx((tx) =>
    tx.promoReading.findMany({ where: { copyHash: hash, part, rubricVersion: { in: [...rubricVersions] }, readerModel: READER_MODEL }, orderBy: { createdAt: "desc" } }),
  );
  const byRun = new Map<number, (typeof rows)[number]>();
  for (const r of rows) if (!byRun.has(r.run)) byRun.set(r.run, r);
  return [...byRun.values()].sort((a, b) => a.run - b.run);
}

/** Two runs of one reading: the stored pair when there is one, else two new runs (saved). */
async function readTwice<P extends Exclude<ReaderPart, "transcribe">>(
  ctx: Ctx,
  part: P,
  input: BlindInput[P],
  key: string,
  accepted: readonly string[],
  current: boolean,
): Promise<Runs<P extends "h2h" ? H2hAnswers : Answers> | { error: string }> {
  type A = P extends "h2h" ? H2hAnswers : Answers;
  const stored = await storedRuns(key, part, accepted);
  if (stored.length >= 2) {
    ctx.readingIds.push(...stored.map((s) => s.id));
    return { runs: stored.map((s) => s.answers as A), ids: stored.map((s) => s.id), rubricVersion: stored[0]!.rubricVersion, readerModel: stored[0]!.readerModel, reused: true };
  }
  const before = ctx.readingIds.length;
  const twice = await runTwice({ part, input, model: READER_MODEL, current, save: saver(ctx, part === "r2" ? key : undefined) });
  const ok = twice.runs.filter((r): r is Extract<ReadingResult, { status: "ok" }> => r.status === "ok");
  if (!ok.length) {
    const failed = twice.runs[0] as Extract<ReadingResult, { status: "failed" | "unavailable" }>;
    return { error: failed.reason };
  }
  return {
    runs: ok.map((r) => r.answers as A),
    ids: ctx.readingIds.slice(before),
    rubricVersion: ok[0]!.rubricVersion,
    readerModel: ok[0]!.readerModel,
    reused: false,
    extra: { ...(twice.h2h ? { tooCloseToCall: twice.h2h.tooCloseToCall, agreement: twice.h2h.rankAgreement } : {}), ...(twice.agreement ? { agreement: twice.agreement.exact } : {}) },
  };
}

/**
 * The version to score: the one asked for, else the promo's current or primary version, else a new primary
 * version made from promos.source_text. Versions without usable text are transcribed from their PDF or page images.
 */
async function versionToScore(db: Db, ctx: Ctx, promo: PromoRow, versionId: string | null | undefined, startedAt: string, trigger: ScoreTrigger): Promise<VersionRow | { error: string }> {
  let version: VersionRow | null = null;
  if (versionId) {
    version = await db.promoVersion.findFirst({ where: { id: versionId, promoId: promo.id } });
    if (!version) return { error: "That version no longer exists." };
  } else {
    version =
      (promo.currentVersionId ? await db.promoVersion.findFirst({ where: { id: promo.currentVersionId, promoId: promo.id } }) : null) ??
      (await db.promoVersion.findFirst({ where: { promoId: promo.id, isPrimary: true }, orderBy: { createdAt: "asc" } }));
  }
  if (version && version.text.trim().length >= MIN_TEXT_CHARS) return version;

  let text = !version && promo.sourceText.trim().length >= MIN_TEXT_CHARS ? promo.sourceText : "";
  let source = versionSourceOf(promo.inputType);
  let pageCount: number | null = null;
  if (!text) {
    const failKey = `${promo.id}:${version?.id ?? "primary"}`;
    const failedAt = transcribeFailed.get(failKey);
    if (trigger !== "score_now" && failedAt && Date.now() - failedAt < TRANSCRIBE_RETRY_MS) {
      return { error: "Reading the pages failed less than an hour ago. Click Score now to try again." };
    }
    setStep(promo.id, "Transcribing the pages", startedAt);
    const input = await transcribeInput(db, promo.id, version && !version.isPrimary ? version.id : null);
    if (!input) return { error: "There is no copy to read: upload the promo's text, PDF or page images." };
    const result = await runReading({ part: "transcribe", input, model: READER_MODEL, run: 1, save: saver({ ...ctx, versionId: version?.id ?? null }) });
    if (result.status !== "ok") {
      transcribeFailed.set(failKey, Date.now());
      return { error: result.reason };
    }
    transcribeFailed.delete(failKey);
    text = String((result.answers as Answers).text ?? "");
    pageCount = Number((result.answers as Answers).pages ?? 0) || null;
    source = "vision_transcript";
    if (text.trim().length < MIN_TEXT_CHARS) return { error: "The transcription found too little copy to read." };
  }
  // Same fingerprint as predictions and the backfill: the cleaned copy with the promo's own metadata stripped.
  const clean = cleanForModel(text, { promoCode: promo.promoCode, fileName: promo.filename, title: promo.title });
  const data = { text, source, copyHash: copyHash(clean || text), wordCount: wordCount(text), pageCount };
  if (version) {
    await db.promoVersion.updateMany({ where: { id: version.id }, data });
    return { ...version, ...data };
  }
  const created = await db.promoVersion.create({
    data: {
      organizationId: promo.organizationId, brandId: promo.brandId, promoId: promo.id, label: source === "vision_transcript" ? "Transcript" : "Primary copy",
      status: "live", isPrimary: true, mailMonth: promo.mailMonth, createdById: ctx.actorId, ...data,
    },
  });
  await db.promo.updateMany({ where: { id: promo.id, currentVersionId: null }, data: { currentVersionId: created.id } });
  return created;
}

/** This organization's own scored promos of the product (for the head-to-head group). */
async function ownProductPromos(db: Db, promo: PromoRow, product: string): Promise<OwnPromo[]> {
  const all = await db.promo.findMany({ where: { ...NOT_DRAFT_PROMO, id: { not: promo.id }, deletedAt: null, mergedIntoId: null, currentPredictionId: { not: null }, ...(await ownerWhere(promo.organizationId)) }, select: { id: true, title: true, filename: true, promoCode: true, currentPredictionId: true, bucket: true, bucketSource: true } });
  // A promo whose publication is ungraded now (Pro) is never in a front-end or back-end group, even with an older prediction.
  const others = all.filter((o) => !isUngradedPromo(o));
  if (!others.length) return [];
  const predictions = await platformTx((tx) =>
    tx.promoPrediction.findMany({ where: { id: { in: others.map((o) => o.currentPredictionId!) }, product }, select: { promoId: true, versionId: true, codeKey: true, creativeCode: true, mailMonth: true, bucket: true } }),
  );
  const versions = await db.promoVersion.findMany({ where: { id: { in: predictions.map((p) => p.versionId).filter((v): v is string => Boolean(v)) } }, select: { id: true, text: true } });
  // Every code of each promo is stripped from its copy, so no code reaches the judge.
  const codeRows = await db.promoCode.findMany({ where: { promoId: { in: predictions.map((p) => p.promoId).filter((id): id is string => Boolean(id)) } }, select: { promoId: true, code: true } });
  const out: OwnPromo[] = [];
  for (const p of predictions) {
    const o = others.find((x) => x.id === p.promoId);
    const v = versions.find((x) => x.id === p.versionId);
    if (!o || !v) continue;
    const codes = [...codeRows.filter((c) => c.promoId === o.id).map((c) => c.code), ...(o.promoCode ? o.promoCode.split(/[,;\n]+/).map((c) => c.trim()) : []), p.creativeCode ?? "", p.codeKey ?? ""].filter(Boolean);
    const bucket = p.bucket === "back_end" ? "be" : p.bucket === "front_end" ? "fe" : null;
    if (!bucket) continue;
    out.push({ id: o.id, codeKey: p.codeKey, launchMonth: monthKey(p.mailMonth), bucket, cleanCopy: cleanForModel(v.text, { promoCode: o.promoCode, fileName: o.filename, title: o.title, codes }) });
  }
  return out;
}

/** Results measured since v1 was fitted, for the product average (code only; never sent to a reader). */
async function extraPastPromos(product: string, bucket: PromoBucket, exclude: string | null): Promise<{ product: string; pullRank: number }[]> {
  if (!product) return [];
  const trained = new Set((await trainingGroupRows()).map((r) => normalizeCode(r.key)));
  const [pulls, ungraded] = await platformTx((tx) =>
    Promise.all([tx.promoPull.findMany({ where: { kind: "frozen30", source: "reporting", bucket, codeKey: { startsWith: product } }, select: { codeKey: true, pullRank: true } }), loadUngraded(tx)]),
  );
  // Results of ungraded promos (Pro) frozen before their publication became ungraded are not front-end or back-end results.
  return withoutUngraded(ungraded, pulls).filter((p) => p.codeKey !== exclude && !trained.has(p.codeKey)).map((p) => ({ product, pullRank: p.pullRank }));
}

// ---------------------------------------------------------------------------------------------------------
// The pipeline

/**
 * What started a run. `score_now`: the Score now button, the only run that may add a second prediction for the same
 * copy and model (a re-score) or retry a transcription that just failed. `draft`: + Add new draft with "Score it".
 * `review`: the automatic run after a promo's first review (shouldAutoScore). `backlog`: the `promo-model.score-unscored`
 * job (score-unscored.ts), always a backtest and never a re-score.
 */
export type ScoreTrigger = "score_now" | "draft" | "review" | "backlog";

export type ScorePromoInput = {
  organizationId: string;
  brandId: string;
  promoId: string;
  versionId?: string | null;
  actorId: string | null;
  trigger: ScoreTrigger;
  /** "YYYY-MM": the planned mail month when the promo has none yet. */
  plannedMailMonth?: string | null;
  /** The console scoring another organization's promo: AI usage is logged on the console workspace (ai/usage.ts). */
  chargeTo?: AiChargeTo | null;
  /**
   * Forces the scoring context. The score-unscored job passes "backtest": its promos already mailed, so the second
   * reading never searches the web and the prediction never counts in tracking. Only ever narrows to a backtest.
   */
  forceContext?: "backtest";
  /** Called after each new (not reused) reading is saved, with its tokens and the provider's cost when reported. */
  onUsage?: ((usage: ReadingUsage) => void) | null;
};

export type ScoreOutcome = { status: "ok"; predictionId: string } | { status: "skipped" | "failed"; reason: string };

export async function scorePromoVersion(input: ScorePromoInput): Promise<ScoreOutcome> {
  if (running.has(input.promoId)) return { status: "skipped", reason: "This promo is already being scored." };
  running.add(input.promoId);
  const startedAt = new Date().toISOString();
  let slot = false;
  try {
    if (gate.active >= MAX_CONCURRENT_SCORING) setStep(input.promoId, "Waiting for other promos to finish scoring", startedAt);
    await acquireSlot();
    slot = true;
    setStep(input.promoId, "Reading the copy", startedAt);
    const out = await score(input, startedAt);
    if (out.status === "failed") states.set(input.promoId, { state: "failed", reason: out.reason });
    else states.set(input.promoId, { state: "done" });
    return out;
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Scoring failed.";
    states.set(input.promoId, { state: "failed", reason });
    return { status: "failed", reason };
  } finally {
    if (slot) releaseSlot();
    running.delete(input.promoId);
  }
}

/** Start scoring in the background (fire and forget): the run's promise, or null when one for this promo is going. */
export function startScoring(input: ScorePromoInput): Promise<ScoreOutcome> | null {
  if (running.has(input.promoId)) return null;
  return scorePromoVersion(input).catch((error: unknown) => ({ status: "failed" as const, reason: error instanceof Error ? error.message : "Scoring failed." }));
}

export const isScoring = (promoId: string) => running.has(promoId);

async function score(input: ScorePromoInput, startedAt: string): Promise<ScoreOutcome> {
  const db = tenantDb(input.organizationId);
  const promo = await db.promo.findFirst({ where: { ...NOT_DRAFT_PROMO, id: input.promoId, brandId: input.brandId, deletedAt: null } });
  if (!promo) return { status: "failed", reason: "That promo no longer exists." };
  // The type in its order (staff override → the publication's funnel → promo type → Jev's stored guess), stored first.
  if (await platformTx((tx) => refreshPromoTypes(tx, [promo.id], input.actorId))) {
    const fresh = await db.promo.findFirst({ where: { ...NOT_DRAFT_PROMO, id: promo.id }, select: { bucket: true, bucketSource: true } });
    if (fresh) Object.assign(promo, fresh);
  }
  // Its publication's type is its own group (Pro) or not graded: the model has no group to grade it in (never front-end).
  if (!promo.bucket && promo.bucketSource === "publication") {
    const reason = await ungradedReasonOfPromo(promo.publicationRefId);
    return { status: "skipped", reason: reason ?? "Not graded: its publication type is not graded by the Promo Model." };
  }
  let bucket = bucketOf(promo);
  const noBucket = "Set front-end or back-end (or the promo type) first.";
  // Without a bucket only Jev can decide it, from the version being scored: stop before any reading when Jev is off.
  if (!bucket && !jevConfigured()) return { status: "failed", reason: noBucket };
  const code = await creativeCodeOf(db, promo);
  const ctx: Ctx = { organizationId: input.organizationId, promoId: promo.id, actorId: input.actorId, versionId: input.versionId ?? null, codeKey: code.codeKey, readingIds: [], chargeTo: input.chargeTo ?? null, onUsage: input.onUsage ?? null };

  const version = await versionToScore(db, ctx, promo, input.versionId, startedAt, input.trigger);
  if ("error" in version) return { status: "failed", reason: version.error };
  ctx.versionId = version.id;
  // No bucket and no telling promo type: ask Jev (classify.ts) about the copy being scored; a confident answer is stored on the promo.
  const jevBucket = bucket ? null : await classifyBucket(version.text);
  if (jevBucket) {
    bucket = jevBucket.bucket;
    await db.promo.updateMany({ where: { id: promo.id }, data: { bucket, bucketSource: "jev" } });
    await appendOrgAudit(input.organizationId, {
      actorId: input.actorId,
      action: "promo.bucket_set",
      targetType: "promo",
      targetId: promo.id,
      metadata: { bucket, previous: promo.bucket ?? null, source: "jev", confidence: jevBucket.confidence, versionId: version.id },
    });
  }
  if (!bucket) return { status: "failed", reason: noBucket };
  const clean = cleanForModel(version.text, { promoCode: promo.promoCode, fileName: promo.filename, title: promo.title, codes: code.all });
  if (clean.length < MIN_TEXT_CHARS) return { status: "failed", reason: "After cleaning there is too little copy to read." };
  const hash = copyHash(clean);
  // Only Score now re-scores the same copy; every other run stops here before spending on readings.
  const rescore = input.trigger === "score_now";
  if (!rescore) {
    const existing = await platformTx((tx) => tx.promoPrediction.findFirst({ where: { promoId: promo.id, copyHash: hash }, select: { id: true } }));
    if (existing) return { status: "skipped", reason: "This copy already has a prediction." };
  }

  const now = new Date();
  const facts = await salesFacts(code.codeKey);
  const late = isLate(facts.firstSale, now);
  const plannedMonth = monthKey(version.mailMonth) ?? monthKey(promo.mailMonth) ?? (monthDate(input.plannedMailMonth) ? input.plannedMailMonth!.slice(0, 7) : null);
  const mailMonth = plannedMonth ?? facts.mailMonth;
  const context: ScoringContext =
    input.forceContext === "backtest"
      ? "backtest"
      : scoringContext({ plannedMonth, reportedMonth: facts.mailMonth, hasSales: Boolean(facts.firstSale), runStartDate: promo.runStartDate, source: promo.source, copiedFromId: promo.copiedFromId, now });
  // Web search only for a genuine pre-mail prediction (plan §3.2): never for a backtest.
  const web = context === "pre_mail";
  const offerType = offerTypeOf(bucket);
  const product = productOf(code.codeKey);

  setStep(promo.id, "Blind readings (full, second and opening)", startedAt);
  const [r1, r2, opening] = await Promise.all([
    readTwice(ctx, "r1", { copy: clean }, hash, [RUBRIC_VERSION.r1], false),
    readTwice(ctx, "r2", { copy: clean, offerType, ...(mailMonth ? { launchMonth: mailMonth } : {}) }, r2Key(hash, mailMonth, offerType), [RUBRIC_VERSION.r2, RUBRIC_VERSION.r2 + R2_WEB_SUFFIX], web),
    readTwice(ctx, "opening", { copy: clean }, hash, [RUBRIC_VERSION.opening], false),
  ]);
  for (const [name, r] of [["full reading", r1], ["second reading", r2], ["opening reading", opening]] as const) {
    if ("error" in r) return { status: "failed", reason: `The ${name} failed: ${r.error}` };
  }
  const R1 = r1 as Runs<Answers>, R2 = r2 as Runs<Answers>, OP = opening as Runs<Answers>;

  setStep(promo.id, "Head-to-head against the product's earlier promos", startedAt);
  const group = buildH2hGroup({
    self: { cleanCopy: clean, launchMonth: mailMonth, bucket: modelBucket(bucket), codeKey: code.codeKey, product },
    corpus: await trainingGroupRows(),
    own: product ? await ownProductPromos(db, promo, product) : [],
  });
  let h2h: { position: number; groupSize: number } | null = null;
  let h2hRuns: Runs<H2hAnswers> | null = null;
  if (group) {
    const judged = await readTwice(ctx, "h2h", { items: group.items }, inputHash("h2h", { items: group.items }), [RUBRIC_VERSION.h2h], false);
    if (!("error" in judged)) {
      h2hRuns = judged;
      h2h = h2hPosition(judged.runs.map((r) => r.ranking));
    }
  }

  setStep(promo.id, "Scoring", startedAt);
  const art = await loadModelArtifact();
  const mb = modelBucket(bucket);
  const result = scorePromo(
    {
      bucket: mb, product,
      fullReading: averageRuns(R1.runs), secondReading: averageRuns(R2.runs), openingReading: openingFrom(averageRuns(OP.runs)),
      traits: bookTraits(clean, mb), h2h, hasMailMonth: Boolean(mailMonth),
      extraPastPromos: await extraPastPromos(product, bucket, code.codeKey),
    },
    art,
  );
  const dist = art.distributions[mb];
  const parts = {
    mode: result.mode,
    copy: { value: result.copy, percentile: percentile(dist.copy, result.copy), byPart: { full: result.percentiles.a, second: result.percentiles.b, opening: result.percentiles.c, traits: result.percentiles.d } },
    productAverage: { value: result.raw.productAverage, percentile: result.percentiles.productAverage, productCount: result.productCount },
    headToHead: h2h && group ? { percentile: result.percentiles.ph, position: h2h.position, groupSize: h2h.groupSize, others: group.others, tooCloseToCall: h2hRuns?.extra?.tooCloseToCall ?? null } : null,
    raw: result.raw, percentiles: result.percentiles, copyV3: result.copyV3, imputed: result.imputed,
    ...(jevBucket ? { bucketSource: "jev", bucketConfidence: jevBucket.confidence } : {}),
    context, trigger: input.trigger, hasMailMonth: Boolean(mailMonth), webSearch: R2.rubricVersion.endsWith(R2_WEB_SUFFIX),
    reused: { r1: R1.reused, r2: R2.reused, opening: OP.reused, h2h: h2hRuns?.reused ?? null },
  };
  const prediction = await platformTx(async (tx) => {
    // One prediction per promo and copy, whatever model made it, across servers (also while servers on two model
    // versions overlap during a deploy), unless Score now asks for a re-score. Earlier predictions are never changed.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`promo-prediction:${promo.id}:${hash}`}))`;
    if (!rescore) {
      const dup = await tx.promoPrediction.findFirst({ where: { promoId: promo.id, copyHash: hash }, select: { id: true } });
      if (dup) return null;
    }
    return tx.promoPrediction.create({
      data: {
        orgId: input.organizationId, promoId: promo.id, versionId: version.id, creativeCode: code.code, codeKey: code.codeKey, product, bucket,
        mailMonth: monthDate(mailMonth), copyHash: hash, modelVersion: art.version,
        rubricVersions: { r1: R1.rubricVersion, r2: R2.rubricVersion, opening: OP.rubricVersion, ...(h2hRuns ? { h2h: h2hRuns.rubricVersion } : {}) },
        readerModels: { r1: R1.readerModel, r2: R2.readerModel, opening: OP.readerModel, ...(h2hRuns ? { h2h: h2hRuns.readerModel } : {}) },
        scoreFinal: result.final, scoreCopy: result.copy, scoreProductAvg: result.raw.productAverage, scoreH2h: result.hc,
        percentile: result.finalPercentile, band: result.band, parts: parts as unknown as Prisma.InputJsonValue, late,
        readingIds: [...new Set([...R1.ids, ...R2.ids, ...OP.ids, ...(h2hRuns?.ids ?? [])])],
      },
      select: { id: true },
    });
  });
  if (!prediction) return { status: "skipped", reason: "This copy already has a prediction." };
  await db.promo.updateMany({ where: { id: promo.id }, data: { currentPredictionId: prediction.id } });
  await appendOrgAudit(input.organizationId, {
    actorId: input.actorId, action: "promo_prediction.created", targetType: "promo_prediction", targetId: prediction.id,
    metadata: { promoId: promo.id, versionId: version.id, band: result.band, mode: result.mode, late, context, trigger: input.trigger },
  });
  return { status: "ok", predictionId: prediction.id };
}

/** What the analyzer detected (modules/promo-studio/stored.ts detectedFrom): a code match beats the AI's guess. */
export type DetectedDetails = { publisher: string; publisherInferred: boolean; gurus: readonly string[]; product: string };

/**
 * The registry hints after a review: the detected (code-matched) publisher, product and gurus first, then the review's
 * OFFER publisher, its product and its INTEL expert. An inferred publisher is never a hint. These only resolve to
 * registry records; they are never written to the promo's legacy text columns.
 */
export function reviewLinkHints(
  offer: { publisher: string; publisherInferred: boolean },
  breakdown: { product?: string | null; expert?: string | null } | null,
  detected?: DetectedDetails | null,
): { publisher: string[]; product: string[]; experts: string[] } {
  const uniq = (values: (string | null | undefined)[]) => [...new Set(values.map((v) => (v ?? "").trim()).filter(Boolean))];
  return {
    publisher: uniq([detected && !detected.publisherInferred ? detected.publisher : null, offer.publisherInferred ? null : offer.publisher]),
    product: uniq([detected?.product, breakdown?.product]),
    experts: uniq([...(detected?.gurus ?? []), breakdown?.expert]),
  };
}

/**
 * After a written review finishes: write the promo breakdown from it (unless staff edited the breakdown) and, only when
 * shouldAutoScore allows it, start the blind prediction in the background. The review's text never reaches the
 * readers. Returns the scoring run's promise, or null when none was started.
 */
export async function afterReview(input: { organizationId: string; brandId: string; promoId: string; sections: Partial<Record<SectionKey, string>>; actorId: string | null; chargeTo?: AiChargeTo | null; detected?: DetectedDetails | null }): Promise<{ scoring: Promise<ScoreOutcome> | null }> {
  const db = tenantDb(input.organizationId);
  const promo = await db.promo.findFirst({ where: { ...NOT_DRAFT_PROMO, id: input.promoId, deletedAt: null }, select: { breakdown: true, source: true, mailMonth: true, currentPredictionId: true } });
  if (!promo) return { scoring: null };
  const next = breakdownFromSections(input.sections);
  if (next && !readBreakdown(promo.breakdown)?.editedByStaff) {
    await db.promo.updateMany({ where: { id: input.promoId }, data: { breakdown: next as unknown as Prisma.InputJsonValue } });
  }
  // The detected details, the review's OFFER publisher and product and its INTEL expert fill the promo's empty registry
  // links (never a new registry record; what does not match goes to Publications → Unlinked promo fields).
  const offer = parseOffer(input.sections.OFFER ?? "");
  // The analyzer teaches the Brain notes right after (with the new links), so no separate re-teach here.
  await linkPromoRegistry(input.promoId, reviewLinkHints(offer, next, input.detected), { reteach: false }).catch(
    (error: unknown) => console.error("[promo-model] registry link failed", error),
  );
  const [analyses, predictions] = await Promise.all([
    db.promoAnalysis.count({ where: { promoId: input.promoId } }),
    platformTx((tx) => tx.promoPrediction.count({ where: { promoId: input.promoId } })),
  ]);
  if (!shouldAutoScore(promo, { analyses, predictions })) return { scoring: null };
  return { scoring: startScoring({ organizationId: input.organizationId, brandId: input.brandId, promoId: input.promoId, actorId: input.actorId, trigger: "review", chargeTo: input.chargeTo ?? null }) };
}
