/**
 * Everything the promo record page shows about the Promo Model, in the shape of view-types.ts.
 * Read-only. Organization data through tenantDb, the model tables through platformTx (always filtered by promo).
 */
import { aiConfigured } from "@pubcommand/ai";
import { NOT_DRAFT_PROMO, platformTx, tenantDb } from "@pubcommand/db";
import { averageRuns, bookTraits, type Answer } from "../../../../../modules/promo-studio/model";
import { analysisDigest, isStoredV2 } from "../../../../../modules/promo-studio/stored";
import { currentAnalysisRow } from "../promos/current";
import { COUNTED_TRAITS, loadTopThird } from "./artifacts";
import { copyOnlyRange } from "./copy-range";
import { buildFactors, productTopThird } from "./factor-labels";
import { llmUses } from "./provenance";
import { isRerun } from "./pull";
import MAIL_MONTHS from "../../../../../modules/promo-studio/model/artifacts/mail-months.json";
import { normalizeCode } from "../../../../../modules/promo-studio/performance";
import { mailDateOf } from "./directory-core";
import { loadReportingMailDates } from "./reporting-results";
import { bucketOf, cleanForModel, modelBucket, monthKey } from "./pipeline";
import type { BucketSource } from "./registry-core";
import { loadPromoRegistry } from "./registry-links";
import { typeLabel, ungradedReason } from "../publication-types/core";
import { loadPublicationTypes } from "../publication-types/store";
import { scoringState } from "./pipeline";
import { breakdownFromSections, headlineFromSections, readBreakdown } from "./review-parse";
import type { CopyFactor, PredictionPart, PromoBand, PromoBucket, PromoModelView, PromoPredictionView, PromoVersionView } from "./view-types";

type PredictionRow = {
  id: string;
  versionId: string | null;
  scoredAt: Date;
  modelVersion: string;
  band: string;
  percentile: number;
  bucket: string;
  parts: unknown;
  late: boolean;
  pullRank: number | null;
  pullMeasuredAt: Date | null;
  readingIds: string[];
  codeKey?: string | null;
  /** Reading part → reader model id (promo_predictions.reader_models). */
  readerModels?: unknown;
};

const band = (b: string): PromoBand => (b === "low" || b === "high" ? b : "middle");
/** The band a pull rank falls in: thirds of the bucket. */
export const bandOfRank = (rank: number): PromoBand => (rank < 1 / 3 ? "low" : rank < 2 / 3 ? "middle" : "high");
const pct = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : null);

type Parts = {
  mode?: "full" | "copy_only";
  copy?: { percentile?: number };
  productAverage?: { percentile?: number; productCount?: number };
  headToHead?: { percentile?: number; position?: number; groupSize?: number; tooCloseToCall?: boolean | null } | null;
  hasMailMonth?: boolean;
  /** "pre_mail" for a genuine prediction before mailing; anything else (or missing, on older rows) is a backtest. */
  context?: string;
};

/** A stored prediction as the page shows it, with plain-language part details. */
export function predictionView(row: PredictionRow, product: string | null, versionLabel: string | null, extraModels: Record<string, string | null> = {}, rerun = false): PromoPredictionView {
  const parts = (row.parts && typeof row.parts === "object" ? row.parts : {}) as Parts;
  const mode = parts.mode === "copy_only" ? "copy_only" : "full";
  const count = parts.productAverage?.productCount ?? 0;
  const h = parts.headToHead ?? null;
  const out: PredictionPart[] = [
    {
      key: "copy",
      label: "Copy",
      percentile: pct(parts.copy?.percentile),
      detail: `Blind readings of the copy (full, second and opening readings) plus ${COUNTED_TRAITS[row.modelVersion] !== undefined ? `${COUNTED_TRAITS[row.modelVersion]} counted traits (${row.modelVersion})` : `counted traits (${row.modelVersion})`}.${parts.hasMailMonth === false ? " No mail month, so timing was left neutral." : ""}`,
    },
    {
      key: "product_average",
      label: "Product average",
      percentile: mode === "full" ? pct(parts.productAverage?.percentile) : null,
      detail: mode === "full" ? `How ${product || "this product"}'s ${count} earlier measured promos pulled.` : `Not used: ${product ? `${product} has` : "this promo has"} fewer than 3 earlier measured promos, so the prediction is copy only.`,
    },
    {
      key: "head_to_head",
      label: "Head-to-head",
      percentile: h && mode === "full" ? pct(h.percentile) : null,
      detail: h && h.groupSize
        ? `The judge ranked it ${Math.round((h.position ?? 0) + 1)} of ${h.groupSize} against ${product || "the product"}'s earlier promos${h.tooCloseToCall ? " (a close call)" : ""}, combined with the product average.`
        : "Not enough earlier promos of this product to compare.",
    },
  ];
  return {
    id: row.id,
    scoredAt: row.scoredAt.toISOString(),
    modelVersion: row.modelVersion,
    band: band(row.band),
    percentile: row.percentile,
    bucket: row.bucket === "back_end" ? "back_end" : "front_end",
    mode,
    parts: out,
    late: row.late,
    backtest: parts.context !== "pre_mail",
    versionLabel,
    range: mode === "copy_only" ? copyOnlyRange(row.percentile, row.bucket === "back_end" ? "back_end" : "front_end", row.modelVersion) : null,
    llms: llmUses({ ...readerModelsOf(row.readerModels), ...extraModels }),
    result: row.pullRank !== null && row.pullMeasuredAt ? { pullRank: row.pullRank, measuredAt: row.pullMeasuredAt.toISOString(), landedInBand: bandOfRank(row.pullRank) === band(row.band), rerun } : null,
  };
}

/** promo_predictions.reader_models as part → model id (string values only). */
function readerModelsOf(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object") return {};
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string" && e[1].length > 0));
}

/** "full" or "copy_only", as stored in the prediction's parts. */
const predictionMode = (row: PredictionRow): "full" | "copy_only" => ((row.parts as Parts | null)?.mode === "copy_only" ? "copy_only" : "full");

const VERSION_STATUS = new Set(["draft", "live", "retired"]);

export async function loadPromoModelView(organizationId: string, brandId: string, promoId: string, versionId?: string | null): Promise<PromoModelView | null> {
  const db = tenantDb(organizationId);
  const promo = await db.promo.findFirst({ where: { ...NOT_DRAFT_PROMO, id: promoId, brandId, deletedAt: null } });
  if (!promo) return null;
  const [codes, versions, analysis] = await Promise.all([
    db.promoCode.findMany({ where: { promoId }, orderBy: { createdAt: "asc" }, select: { kind: true, code: true } }),
    db.promoVersion.findMany({ where: { promoId }, orderBy: { createdAt: "desc" } }),
    currentAnalysisRow(db, promoId),
  ]);
  const predictions: PredictionRow[] = await platformTx((tx) =>
    tx.promoPrediction.findMany({
      where: { promoId },
      orderBy: { scoredAt: "desc" },
      select: { id: true, versionId: true, scoredAt: true, modelVersion: true, band: true, percentile: true, bucket: true, parts: true, late: true, pullRank: true, pullMeasuredAt: true, readingIds: true, readerModels: true, codeKey: true },
    }),
  );

  const allCodes = [...codes];
  for (const c of (promo.promoCode ?? "").split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean)) {
    if (!allCodes.some((x) => x.code.toUpperCase() === c.toUpperCase())) allCodes.push({ kind: "creative", code: c });
  }
  const creativeCode = allCodes.find((c) => c.kind === "creative")?.code ?? null;
  const product = creativeCode ? creativeCode.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3) || null : null;
  const bucket = bucketOf(promo);
  const registry = await loadPromoRegistry(promoId).catch(() => null);
  // Its publication's type is its own group (Pro) or not graded: read from the publication at read time.
  const types = await loadPublicationTypes();
  const typeKey = registry?.publication?.funnel ?? null;
  if (registry?.publication && typeKey) registry.publication.typeLabel = typeLabel(types, typeKey);
  const ungradedText = !bucket ? ungradedReason(types, typeKey) : null;
  const ungraded = ungradedText ? { label: typeLabel(types, typeKey), reason: ungradedText } : null;
  // The Mail date: Reporting's earliest mail date across the promo's codes (and its re-mailings), else the planned month.
  const codeKeys = [...new Set(allCodes.filter((c) => c.kind === "creative" || c.kind === "alias").map((c) => normalizeCode(c.code)).filter(Boolean))];
  const reportingMail = await loadReportingMailDates(codeKeys);
  const mailDate = mailDateOf({
    reportingMonths: codeKeys.flatMap((k) => reportingMail.get(k) ?? []),
    promoMonth: promo.mailMonth,
    testbedMonth: codeKeys.map((k) => (MAIL_MONTHS as { months: Record<string, string> }).months[k]).find(Boolean) ?? null,
    runStartDate: promo.runStartDate,
  });

  // Headline and breakdown from the written review.
  const v2 = analysis && isStoredV2(analysis.result) ? analysis.result : null;
  let headline: PromoModelView["headline"] = { eyebrow: null, headline: null, subhead: null };
  if (v2) headline = headlineFromSections(v2.sections);
  else if (analysis) {
    const d = analysisDigest(analysis.result);
    headline = { eyebrow: d?.headline.eyebrow || null, headline: d?.headline.headline || null, subhead: d?.headline.subhead || null };
  }
  const breakdown = readBreakdown(promo.breakdown) ?? (v2 ? breakdownFromSections(v2.sections) : null);

  // The version being viewed: the one asked for, else the current, else the primary, else the newest.
  const viewed =
    (versionId ? versions.find((v) => v.id === versionId) : undefined) ??
    versions.find((v) => v.id === promo.currentVersionId) ??
    versions.find((v) => v.isPrimary) ??
    versions[0] ??
    null;
  const latestFor = (vid: string) => predictions.find((p) => p.versionId === vid) ?? null;
  const current = (promo.currentPredictionId ? predictions.find((p) => p.id === promo.currentPredictionId) : null) ?? predictions[0] ?? null;
  const shown = viewed && versionId ? latestFor(viewed.id) : current;
  const shownVersion = shown?.versionId ? versions.find((v) => v.id === shown.versionId) : null;
  // A re-run (first sale more than 60 days after the mail month): the stored flag on the code's pull, else computed
  // from its first sale and the mail month (Reporting's, else the testbed mail-months fallback).
  let rerun = false;
  if (shown?.pullRank != null && shown.codeKey) {
    const codeKey = shown.codeKey;
    const pulls = await platformTx((tx) => tx.promoPull.findMany({ where: { codeKey, bucket: shown.bucket }, select: { kind: true, isRerun: true, firstSale: true, mailMonth: true } }));
    const pull = pulls.find((x) => x.kind === "frozen30") ?? pulls[0] ?? null;
    if (pull) {
      // Frozen 30-day rows are never rewritten, so an early one may lack the mail month: the current row (refilled
      // every night from Reporting's mail dates) supplies it, else the testbed list.
      const fallback = (MAIL_MONTHS as { months: Record<string, string> }).months[codeKey] ?? null;
      const dated = pulls.find((x) => x.kind === "current" && x.mailMonth)?.mailMonth ?? pull.mailMonth;
      const mailMonth = dated ? dated.toISOString().slice(0, 10) : fallback;
      rerun = pull.isRerun || pulls.some((x) => x.kind === "current" && x.isRerun) || isRerun(pull.firstSale.toISOString().slice(0, 10), mailMonth);
    }
  }
  // The vision transcription is a reading of its own (part "transcript"), not in the prediction's reading ids.
  const shownVersionId = shown?.versionId ?? null;
  const transcript = shownVersionId
    ? await platformTx((tx) => tx.promoReading.findFirst({ where: { promoId, versionId: shownVersionId, part: "transcript" }, orderBy: { createdAt: "desc" }, select: { readerModel: true } }))
    : null;

  // Copy factors of the viewed version: its prediction's readings, else its own latest readings.
  let factors: CopyFactor[] = [];
  let gapBaseline: PromoModelView["gapBaseline"] = null;
  if (viewed) {
    const pred = latestFor(viewed.id);
    const readings = await platformTx((tx) =>
      tx.promoReading.findMany({
        where: pred?.readingIds.length ? { id: { in: pred.readingIds } } : { promoId, versionId: viewed.id, part: { in: ["r1", "r2", "opening"] } },
        orderBy: { createdAt: "desc" },
        select: { part: true, run: true, answers: true },
      }),
    );
    const byPart: Partial<Record<"r1" | "r2" | "opening", Record<string, Answer>>> = {};
    for (const part of ["r1", "r2", "opening"] as const) {
      const runs = new Map<number, Record<string, Answer>>();
      for (const r of readings) if (r.part === part && !runs.has(r.run)) runs.set(r.run, r.answers as Record<string, Answer>);
      if (runs.size) byPart[part] = averageRuns([...runs.values()]);
    }
    const mb = bucket ? modelBucket(bucket) : null;
    const baseline = productTopThird(await loadTopThird(), product, mb, pred ? predictionMode(pred) : null);
    if (baseline && product) gapBaseline = { product, n: baseline.n };
    const clean = viewed.text.trim() ? cleanForModel(viewed.text, { promoCode: promo.promoCode, fileName: promo.filename, title: promo.title, codes: allCodes.map((c) => c.code) }) : "";
    const hasReadings = Object.keys(byPart).length > 0;
    if (hasReadings || pred) {
      factors = buildFactors({
        answers: byPart,
        traits: mb && clean ? bookTraits(clean, mb) : null,
        bucket,
        // Gaps only against the product's own top third, and only when it has enough earlier promos (else none).
        topThird: baseline?.levels ?? {},
      });
    }
  }

  const versionViews: PromoVersionView[] = versions.map((v) => ({
    id: v.id,
    label: v.label,
    status: (VERSION_STATUS.has(v.status) ? v.status : "draft") as PromoVersionView["status"],
    source: v.source,
    wordCount: v.wordCount || null,
    pageCount: v.pageCount,
    isPrimary: v.isPrimary,
    mailMonth: monthKey(v.mailMonth),
    createdAt: v.createdAt.toISOString(),
    predictionBand: latestFor(v.id) ? band(latestFor(v.id)!.band) : null,
  }));

  return {
    promoId,
    headline,
    bucket: bucket as PromoBucket | null,
    typeSource: bucket ? ((promo.bucketSource as BucketSource | null) ?? (promo.bucket ? "staff" : "promo_type")) : null,
    ungraded,
    registry,
    product,
    creativeCode,
    mailMonth: monthKey(promo.mailMonth),
    mailDate,
    codes: allCodes.map((c) => ({ kind: c.kind, code: c.code })),
    breakdown,
    prediction: shown ? predictionView(shown, product, shownVersion?.label ?? null, transcript ? { transcribe: transcript.readerModel } : {}, rerun) : null,
    gapBaseline,
    factors,
    versions: versionViews,
    scoring: scoringState(promoId) ?? (shown ? { state: "done" } : { state: "none" }),
    canScore: aiConfigured(),
  };
}
