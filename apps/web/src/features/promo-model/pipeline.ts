/**
 * Promo Model v1 scoring pipeline (plan §3, §5.4): one version of a promo's copy → blind readings → a FROZEN
 * prediction.
 *
 * 1. The version's text (a primary `promo_versions` row is made from `promos.source_text` on first use; scanned
 *    PDFs and page images are transcribed by the `transcribe` reading and saved as a `vision_transcript` version).
 * 2. cleanCopy + metadata tokens stripped (promo code, creative codes, file name, title) → copy hash.
 * 3. Readings r1, r2, opening: reused when stored for the same copy hash, part, rubric version and reader model;
 *    otherwise run twice and saved to `promo_readings` (immutable). r2 gets the launch month (mail month) and the
 *    offer type, and web search only for a promo scored before it mails.
 * 4. Head-to-head against the product's earlier promos (h2h-group.ts), judged twice with shuffled orders.
 * 5. bookTraits + scorePromo (pure code over the v1 artifact) → a `promo_predictions` row, written once.
 *
 * FIREWALL: readers and the judge get only what buildBlindRequest accepts (cleaned copy, launch month, offer type,
 * excerpts). Results (pulls, sales, the corpus's pullRank) are read only to decide `late`, the product average
 * and the result shown later; none of them goes into a request.
 */
import { DEFAULT_MODEL } from "@pubcommand/ai";
import { readS3Config } from "@pubcommand/core";
import { appendOrgAudit, platformTx, tenantDb, type Prisma } from "@pubcommand/db";
import { s3Get } from "@/lib/s3";
import { logAiUsage } from "../ai/usage";
import { averageRuns, bookTraits, cleanCopy, metadataTokens, percentile, scorePromo, stripTokens, type Answer, type OpeningReading } from "../../../../../modules/promo-studio/model";
import { normalizeCode, promoCodeKeys } from "../../../../../modules/promo-studio/performance";
import type { SectionKey } from "../../../../../modules/promo-studio/sections";
import { loadModelArtifact, trainingGroupRows } from "./artifacts";
import { buildH2hGroup, h2hPosition, type OwnPromo } from "./h2h-group";
import { breakdownFromSections, readBreakdown } from "./review-parse";
import type { OfferType } from "./readers/excerpts";
import type { BlindInput, TranscribeInput } from "./readers/firewall";
import { RUBRIC_VERSION, R2_WEB_SUFFIX, type Answers, type ReaderPart } from "./readers/rubrics";
import { copyHash, inputHash, runTwice, runReading, type H2hAnswers, type ReadingResult, type SavedReading } from "./readers/run";
import type { PromoBucket, ScoringState } from "./view-types";

/** The reader model readings are run with and reused for. */
export const READER_MODEL = DEFAULT_MODEL;
/** Below this many characters a promo's text is treated as missing (a scanned PDF or an image). */
const MIN_TEXT_CHARS = 200;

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

/** Front-end or back-end: the promo's own bucket, else its Analyzer type (Front-end vs Backend / Mega-Bundle). */
export function bucketOf(promo: { bucket: string | null; promoType: string | null }): PromoBucket | null {
  if (promo.bucket === "front_end" || promo.bucket === "back_end") return promo.bucket;
  const t = (promo.promoType ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (t.startsWith("frontend")) return "front_end";
  if (t.startsWith("backend") || t.includes("mega")) return "back_end";
  return null;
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

/** The key r2 readings are stored and reused under: the copy hash plus what else the reader saw. */
export function r2Key(hash: string, launchMonth: string | null, offerType: OfferType): string {
  return `${hash}|${launchMonth ?? "no-month"}|${offerType}`;
}

// ---------------------------------------------------------------------------------------------------------
// Progress (the record page reads it through scoringState)

const store = globalThis as unknown as { __promoModelScoring?: Map<string, ScoringState> };
const states = (store.__promoModelScoring ??= new Map<string, ScoringState>());
const running = new Set<string>();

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
    return { firstSale, mailMonth: monthKey(rows[0]?.mail ?? pull?.mailMonth ?? null) };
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

type Ctx = { organizationId: string; promoId: string; actorId: string | null; versionId: string | null; codeKey: string | null; readingIds: string[] };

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
    await logAiUsage({ organizationId: ctx.organizationId, moduleId: "promo-studio", feature: `promo.model.${r.part}`, actorId: ctx.actorId, usage: { model: r.readerModel, inputTokens: r.inputTokens, outputTokens: r.outputTokens } });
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
async function versionToScore(db: Db, ctx: Ctx, promo: PromoRow, versionId: string | null | undefined, startedAt: string): Promise<VersionRow | { error: string }> {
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
    setStep(promo.id, "Transcribing the pages", startedAt);
    const input = await transcribeInput(db, promo.id, version && !version.isPrimary ? version.id : null);
    if (!input) return { error: "There is no copy to read: upload the promo's text, PDF or page images." };
    const result = await runReading({ part: "transcribe", input, model: READER_MODEL, run: 1, save: saver({ ...ctx, versionId: version?.id ?? null }) });
    if (result.status !== "ok") return { error: result.reason };
    text = String((result.answers as Answers).text ?? "");
    pageCount = Number((result.answers as Answers).pages ?? 0) || null;
    source = "vision_transcript";
    if (text.trim().length < MIN_TEXT_CHARS) return { error: "The transcription found too little copy to read." };
  }
  const data = { text, source, copyHash: copyHash(text), wordCount: wordCount(text), pageCount };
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
  const others = await db.promo.findMany({ where: { id: { not: promo.id }, deletedAt: null, currentPredictionId: { not: null } }, select: { id: true, title: true, filename: true, promoCode: true, currentPredictionId: true } });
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

/** Results measured since v1 was fitted, for the product average (code only; never sent to a reader). */
async function extraPastPromos(product: string, bucket: PromoBucket, exclude: string | null): Promise<{ product: string; pullRank: number }[]> {
  if (!product) return [];
  const trained = new Set((await trainingGroupRows()).map((r) => normalizeCode(r.key)));
  const pulls = await platformTx((tx) => tx.promoPull.findMany({ where: { kind: "frozen30", source: "reporting", bucket, codeKey: { startsWith: product } }, select: { codeKey: true, pullRank: true } }));
  return pulls.filter((p) => p.codeKey !== exclude && !trained.has(p.codeKey)).map((p) => ({ product, pullRank: p.pullRank }));
}

// ---------------------------------------------------------------------------------------------------------
// The pipeline

export type ScorePromoInput = {
  organizationId: string;
  brandId: string;
  promoId: string;
  versionId?: string | null;
  actorId: string | null;
  /** Scored now, before it mails (not a backfill): lets the second reading search the web for timeliness. */
  current: boolean;
  /** "YYYY-MM": the planned mail month when the promo has none yet. */
  plannedMailMonth?: string | null;
  /** Skip when this copy already has a prediction (the automatic run after a review). */
  skipIfScored?: boolean;
};

export type ScoreOutcome = { status: "ok"; predictionId: string } | { status: "skipped" | "failed"; reason: string };

export async function scorePromoVersion(input: ScorePromoInput): Promise<ScoreOutcome> {
  if (running.has(input.promoId)) return { status: "skipped", reason: "This promo is already being scored." };
  running.add(input.promoId);
  const startedAt = new Date().toISOString();
  setStep(input.promoId, "Reading the copy", startedAt);
  try {
    const out = await score(input, startedAt);
    if (out.status === "failed") states.set(input.promoId, { state: "failed", reason: out.reason });
    else states.set(input.promoId, { state: "done" });
    return out;
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Scoring failed.";
    states.set(input.promoId, { state: "failed", reason });
    return { status: "failed", reason };
  } finally {
    running.delete(input.promoId);
  }
}

/** Start scoring in the background (after()/fire and forget). False when a run for this promo is already going. */
export function startScoring(input: ScorePromoInput): boolean {
  if (running.has(input.promoId)) return false;
  void scorePromoVersion(input).catch(() => undefined);
  return true;
}

export const isScoring = (promoId: string) => running.has(promoId);

async function score(input: ScorePromoInput, startedAt: string): Promise<ScoreOutcome> {
  const db = tenantDb(input.organizationId);
  const promo = await db.promo.findFirst({ where: { id: input.promoId, brandId: input.brandId, deletedAt: null } });
  if (!promo) return { status: "failed", reason: "That promo no longer exists." };
  const bucket = bucketOf(promo);
  if (!bucket) return { status: "failed", reason: "Set front-end or back-end (or the promo type) first." };
  const code = await creativeCodeOf(db, promo);
  const ctx: Ctx = { organizationId: input.organizationId, promoId: promo.id, actorId: input.actorId, versionId: input.versionId ?? null, codeKey: code.codeKey, readingIds: [] };

  const version = await versionToScore(db, ctx, promo, input.versionId, startedAt);
  if ("error" in version) return { status: "failed", reason: version.error };
  ctx.versionId = version.id;
  const clean = cleanForModel(version.text, { promoCode: promo.promoCode, fileName: promo.filename, title: promo.title, codes: code.all });
  if (clean.length < MIN_TEXT_CHARS) return { status: "failed", reason: "After cleaning there is too little copy to read." };
  const hash = copyHash(clean);
  if (input.skipIfScored) {
    const existing = await platformTx((tx) => tx.promoPrediction.findFirst({ where: { promoId: promo.id, copyHash: hash }, select: { id: true } }));
    if (existing) return { status: "skipped", reason: "This copy already has a prediction." };
  }

  const now = new Date();
  const facts = await salesFacts(code.codeKey);
  const late = isLate(facts.firstSale, now);
  const mailMonth = monthKey(version.mailMonth) ?? monthKey(promo.mailMonth) ?? (monthDate(input.plannedMailMonth) ? input.plannedMailMonth!.slice(0, 7) : null) ?? facts.mailMonth;
  // Web search only for a promo scored before it mails (plan §3.2): never for a late or past promo.
  const web = input.current && !late && (!mailMonth || mailMonth >= monthKey(now)!);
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
    hasMailMonth: Boolean(mailMonth), webSearch: R2.rubricVersion.endsWith(R2_WEB_SUFFIX),
    reused: { r1: R1.reused, r2: R2.reused, opening: OP.reused, h2h: h2hRuns?.reused ?? null },
  };
  const prediction = await platformTx((tx) =>
    tx.promoPrediction.create({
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
    }),
  );
  await db.promo.updateMany({ where: { id: promo.id }, data: { currentPredictionId: prediction.id, bucket } });
  await appendOrgAudit(input.organizationId, {
    actorId: input.actorId, action: "promo_prediction.created", targetType: "promo_prediction", targetId: prediction.id,
    metadata: { promoId: promo.id, versionId: version.id, band: result.band, mode: result.mode, late },
  });
  return { status: "ok", predictionId: prediction.id };
}

/**
 * After a written review finishes: write the promo breakdown from it (unless staff edited the breakdown) and start
 * the blind prediction in the background. The review's text never reaches the readers.
 */
export async function afterReview(input: { organizationId: string; brandId: string; promoId: string; sections: Partial<Record<SectionKey, string>>; actorId: string | null }): Promise<void> {
  const db = tenantDb(input.organizationId);
  const promo = await db.promo.findFirst({ where: { id: input.promoId, deletedAt: null }, select: { breakdown: true } });
  if (!promo) return;
  const next = breakdownFromSections(input.sections);
  if (next && !readBreakdown(promo.breakdown)?.editedByStaff) {
    await db.promo.updateMany({ where: { id: input.promoId }, data: { breakdown: next as unknown as Prisma.InputJsonValue } });
  }
  startScoring({ organizationId: input.organizationId, brandId: input.brandId, promoId: input.promoId, actorId: input.actorId, current: true, skipIfScored: true });
}
