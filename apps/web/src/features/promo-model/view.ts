/**
 * Everything the promo record page shows about the Promo Model, in the shape of view-types.ts.
 * Read-only. Organization data through tenantDb, the model tables through platformTx (always filtered by promo).
 */
import { aiConfigured } from "@pubcommand/ai";
import { platformTx, tenantDb } from "@pubcommand/db";
import { averageRuns, bookTraits, type Answer } from "../../../../../modules/promo-studio/model";
import { analysisDigest, isStoredV2 } from "../../../../../modules/promo-studio/stored";
import { currentAnalysisRow } from "../promos/current";
import { COUNTED_TRAITS, loadTopThird, topThirdLevels } from "./artifacts";
import { buildFactors } from "./factor-labels";
import { bucketOf, cleanForModel, modelBucket, monthKey } from "./pipeline";
import type { BucketSource } from "./registry-core";
import { loadPromoRegistry } from "./registry-links";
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
export function predictionView(row: PredictionRow, product: string | null, versionLabel: string | null): PromoPredictionView {
  const parts = (row.parts && typeof row.parts === "object" ? row.parts : {}) as Parts;
  const mode = parts.mode === "copy_only" ? "copy_only" : "full";
  const count = parts.productAverage?.productCount ?? 0;
  const h = parts.headToHead ?? null;
  const out: PredictionPart[] = [
    {
      key: "copy",
      label: "Copy",
      percentile: pct(parts.copy?.percentile),
      detail: `Blind readings of the copy (full, second and opening readings) plus ${COUNTED_TRAITS[row.modelVersion] ?? 74} counted traits.${parts.hasMailMonth === false ? " No mail month, so timing was left neutral." : ""}`,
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
        ? `The judge ranked it ${Math.round((h.position ?? 0) + 1)} of ${h.groupSize} against ${product || "the product"}'s earlier promos${h.tooCloseToCall ? " (the two runs disagreed on the top pick)" : ""}. The percentile combines this ranking with the product average.`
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
    result: row.pullRank !== null && row.pullMeasuredAt ? { pullRank: row.pullRank, measuredAt: row.pullMeasuredAt.toISOString(), landedInBand: bandOfRank(row.pullRank) === band(row.band) } : null,
  };
}

const VERSION_STATUS = new Set(["draft", "live", "retired"]);

export async function loadPromoModelView(organizationId: string, brandId: string, promoId: string, versionId?: string | null): Promise<PromoModelView | null> {
  const db = tenantDb(organizationId);
  const promo = await db.promo.findFirst({ where: { id: promoId, brandId, deletedAt: null } });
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
      select: { id: true, versionId: true, scoredAt: true, modelVersion: true, band: true, percentile: true, bucket: true, parts: true, late: true, pullRank: true, pullMeasuredAt: true, readingIds: true },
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

  // Copy factors of the viewed version: its prediction's readings, else its own latest readings.
  let factors: CopyFactor[] = [];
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
    const clean = viewed.text.trim() ? cleanForModel(viewed.text, { promoCode: promo.promoCode, fileName: promo.filename, title: promo.title, codes: allCodes.map((c) => c.code) }) : "";
    const hasReadings = Object.keys(byPart).length > 0;
    if (hasReadings || pred) {
      factors = buildFactors({
        answers: byPart,
        traits: mb && clean ? bookTraits(clean, mb) : null,
        bucket,
        topThird: mb ? topThirdLevels(await loadTopThird(), product, mb) : {},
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
    registry,
    product,
    creativeCode,
    mailMonth: monthKey(promo.mailMonth),
    codes: allCodes.map((c) => ({ kind: c.kind, code: c.code })),
    breakdown,
    prediction: shown ? predictionView(shown, product, shownVersion?.label ?? null) : null,
    factors,
    versions: versionViews,
    scoring: scoringState(promoId) ?? (shown ? { state: "done" } : { state: "none" }),
    canScore: aiConfigured(),
  };
}
