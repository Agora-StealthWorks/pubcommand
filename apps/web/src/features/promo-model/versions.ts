import { createHash } from "node:crypto";
import { appendPlatformAudit, platformTx, type Prisma } from "@pubcommand/db";
import type { PromoModelArtifact } from "../../../../../modules/promo-studio/model";
import { loadModelArtifact, PRODUCTION_MODEL_VERSION, trainingGroupRows, type ModelVersion } from "./artifacts";
import type { TrackedVersion, VersionBaseline } from "./tracking";

/**
 * Promo Model versions in promo_model_versions, and the experiments that changed them (promo_model_experiments).
 * docs/PROMO-MODEL.md, "Versions".
 *
 * On every boot ensureModelVersions() (instrumentation.ts) registers the shipped versions that have no row, makes
 * PRODUCTION_MODEL_VERSION the production row (the one before it becomes `retired`), and records each adopted
 * experiment once. Idempotent: a second boot changes nothing. Frozen predictions are never touched; each keeps the
 * modelVersion it was made with.
 */

/** A version's five-period test, as stored in promo_model_versions.metrics (means over the five cuts, Spearman). */
export type VersionMetrics = {
  final: number;
  copy?: number;
  copyV3?: number;
  productAverage?: number;
  /** The final score's mean on front-end promos only, and back-end only. */
  frontEnd?: number;
  backEnd?: number;
  cuts: number;
  n: number;
  validation?: unknown;
};

/**
 * v1's five-period test (MODEL_SPEC section 1; tools/promo-model/reproduce.py --version v1, forest seed 0). The v1
 * artifact predates the `validation` block and stays unchanged, so its numbers live here.
 */
export const V1_METRICS: VersionMetrics = { final: 0.618, copy: 0.539, copyV3: 0.566, productAverage: 0.479, frontEnd: 0.558, backEnd: 0.435, cuts: 5, n: 158 };

/** The metrics row of a version whose artifact carries a `validation` block. */
export function metricsFromArtifact(art: PromoModelArtifact): VersionMetrics {
  const v = art.validation;
  if (!v) throw new Error(`Promo model ${art.version} has no validation block.`);
  const r3 = (x: number) => Math.round(x * 1000) / 1000;
  return {
    final: r3(v.mean.final), copy: r3(v.mean.copy), copyV3: r3(v.mean.copyV3), productAverage: r3(v.mean.productAverage),
    frontEnd: r3(v.frontEnd.final), backEnd: r3(v.backEnd.final), cuts: v.cuts.length, n: (art as { nTrain?: number }).nTrain ?? 158,
    validation: v as unknown,
  };
}

/** The baseline the tracking page compares a version's live results with (null when the row has none). */
export function baselineOf(metrics: unknown): VersionBaseline | null {
  if (!metrics || typeof metrics !== "object") return null;
  const m = metrics as Record<string, unknown>;
  if (typeof m.final !== "number") return null;
  const num = (v: unknown) => (typeof v === "number" ? v : null);
  return { final: m.final, frontEnd: num(m.frontEnd), backEnd: num(m.backEnd) };
}

/** The config stored with a version: the artifact's settings, never its weights. */
function configOf(art: PromoModelArtifact): Prisma.InputJsonValue {
  const a = art as PromoModelArtifact & Record<string, unknown>;
  return {
    model: a.model, version: a.version, createdAt: a.createdAt, nTrain: a.nTrain, nTrainByBucket: a.nTrainByBucket, target: a.target, weights: a.weights,
    copyOnlyBelowProductCount: a.copyOnlyBelowProductCount,
    ...(a.readings ? { readings: a.readings } : {}),
    ...(a.droppedTraits ? { droppedTraits: a.droppedTraits, droppedTraitsReason: a.droppedTraitsReason ?? null, traitCount: a.parts.d.features.length } : {}),
  } as Prisma.InputJsonValue;
}

export const artifactHash = (art: unknown) => createHash("sha256").update(JSON.stringify(art)).digest("hex");

/** The last training launch month, as a date (the training promos' launch months; no results are read). */
export async function trainedThroughDate(launchMonths?: readonly string[]): Promise<Date | null> {
  const months = launchMonths ?? (await trainingGroupRows()).map((row) => row.launchMonth);
  const last = months.filter((m) => /^\d{4}-\d{2}$/.test(m)).sort().at(-1);
  return last ? new Date(`${last}-01T00:00:00Z`) : null;
}

/**
 * Create the row of a version when it has none: `production` when no version is production yet, else `candidate`.
 * Returns whether it was created. Used by the backfill job (v1) and at boot.
 */
export async function registerModelVersion(tx: Prisma.TransactionClient, version: ModelVersion, options: { metrics: VersionMetrics; trainedThrough: Date | null }): Promise<boolean> {
  const existing = await tx.promoModelVersion.findUnique({ where: { id: version }, select: { id: true } });
  if (existing) return false;
  const art = await loadModelArtifact(version);
  const hasProduction = await tx.promoModelVersion.findFirst({ where: { status: "production" }, select: { id: true } });
  await tx.promoModelVersion.create({
    data: {
      id: version,
      status: hasProduction ? "candidate" : "production",
      config: configOf(art),
      metrics: options.metrics as unknown as Prisma.InputJsonValue,
      artifactHash: artifactHash(art),
      trainedThrough: options.trainedThrough,
      promotedAt: hasProduction ? null : new Date(),
    },
  });
  return true;
}

/** An adopted model change, recorded once in promo_model_experiments (append-only; a hypothesis is required). */
export type ExperimentRecord = { key: string; hypothesis: string; config: Record<string, unknown>; metrics: (art: PromoModelArtifact) => Record<string, unknown>; n: number; triedCount: number; artifactVersion: ModelVersion };

export const FORMATTING_TRAITS_EXPERIMENT: ExperimentRecord = {
  key: "v1.2-drop-formatting-traits",
  artifactVersion: "v1.2",
  hypothesis:
    "Promos are mostly videos, read as transcripts, so 16 of the counted book traits (capitals, bullets, ellipses, subheads, " +
    "parentheses, exclamations, commas per sentence, one-line and paragraph length, bullet fascinations, the three sentence-length " +
    "traits, transitions, questions and questions answered) measure how the transcript was typed, not what the promo says. " +
    "Refitting v1 without them should predict as well on the five-period test, so the model stops rewarding a transcriber's habits.",
  config: {
    change: "drop counted traits from part 4d and refit with the same procedure (tools/promo-model/export_v1.py --version v1.2)",
    baseVersion: "v1",
    version: "v1.2",
    procedure: "Same readings, same fits and settings, same weights; only part 4d's features change. Five-period test: tools/promo-model/reproduce.py.",
    approvedBy: "Stephen",
    approvedOn: "2026-12-01",
    scope: "new scoring only; predictions made with v1 stay frozen",
  },
  metrics: (art) => {
    const v = art.validation!;
    const pick = (m: Record<string, number>) => ({ final: m.final, copy: m.copy, productAverage: m.productAverage, traits: m.d });
    return {
      decision: "adopted",
      adopted: true,
      droppedTraits: art.droppedTraits ?? [],
      test: "five-period test, means over the cuts (Spearman with pull_rank), forest seed 0 as shipped",
      cuts: v.cuts,
      v1: { ...pick(v.baseline.mean), frontEnd: v.baseline.frontEnd.final, backEnd: v.baseline.backEnd.final },
      "v1.2": { ...pick(v.mean), frontEnd: v.frontEnd.final, backEnd: v.backEnd.final },
      seeds: v.seeds,
      conclusion: "No loss: the final score's difference from v1 is within forest-seed noise; the traits part alone improves.",
    };
  },
  n: 158,
  // Stephen's two checks (dropping the first 10, then all 16) and this refit.
  triedCount: 3,
};

export const EXPERIMENTS: readonly ExperimentRecord[] = [FORMATTING_TRAITS_EXPERIMENT];

export type EnsureVersionsResult = { created: string[]; promoted: { from: string | null; to: string } | null; experiments: { key: string; id: string }[] };

/** Register the shipped versions, promote PRODUCTION_MODEL_VERSION and record adopted experiments (boot; idempotent). */
export async function ensureModelVersions(): Promise<EnsureVersionsResult> {
  const trainedThrough = await trainedThroughDate();
  const v12 = await loadModelArtifact("v1.2");
  const result = await platformTx(async (tx) => {
    // One server at a time (several may boot together).
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('promo-model-versions'))`;
    const out: EnsureVersionsResult = { created: [], promoted: null, experiments: [] };
    if (await registerModelVersion(tx, "v1", { metrics: V1_METRICS, trainedThrough })) out.created.push("v1");
    if (await registerModelVersion(tx, "v1.2", { metrics: metricsFromArtifact(v12), trainedThrough })) out.created.push("v1.2");
    // A v1 row registered before the front-end / back-end numbers were stored gets them (the same five-period test).
    const v1 = await tx.promoModelVersion.findUnique({ where: { id: "v1" }, select: { metrics: true } });
    if (v1 && baselineOf(v1.metrics)?.frontEnd == null) {
      await tx.promoModelVersion.update({ where: { id: "v1" }, data: { metrics: { ...V1_METRICS, ...(v1.metrics as Record<string, unknown>) } as Prisma.InputJsonValue } });
    }

    const target = await tx.promoModelVersion.findUniqueOrThrow({ where: { id: PRODUCTION_MODEL_VERSION }, select: { status: true } });
    if (target.status !== "production") {
      const current = await tx.promoModelVersion.findFirst({ where: { status: "production" }, select: { id: true } });
      if (current) await tx.promoModelVersion.update({ where: { id: current.id }, data: { status: "retired" } });
      await tx.promoModelVersion.update({ where: { id: PRODUCTION_MODEL_VERSION }, data: { status: "production", promotedAt: new Date() } });
      out.promoted = { from: current?.id ?? null, to: PRODUCTION_MODEL_VERSION };
    }

    for (const experiment of EXPERIMENTS) {
      const [seen] = await tx.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM promo_model_experiments WHERE config->>'key' = ${experiment.key}`;
      if (Number(seen?.n ?? 0) > 0) continue;
      const art = await loadModelArtifact(experiment.artifactVersion);
      const row = await tx.promoModelExperiment.create({
        data: {
          config: { key: experiment.key, ...experiment.config } as Prisma.InputJsonValue,
          hypothesis: experiment.hypothesis,
          metrics: experiment.metrics(art) as Prisma.InputJsonValue,
          n: experiment.n,
          triedCount: experiment.triedCount,
          holdoutChecked: false,
        },
        select: { id: true },
      });
      out.experiments.push({ key: experiment.key, id: row.id });
    }
    return out;
  });

  for (const id of result.created) {
    await appendPlatformAudit({ actorId: null, action: "promo_model.version_registered", targetType: "promo_model_version", targetId: id, metadata: { source: "boot" } });
  }
  if (result.promoted) {
    await appendPlatformAudit({ actorId: null, action: "promo_model.version_promoted", targetType: "promo_model_version", targetId: result.promoted.to, metadata: { from: result.promoted.from, to: result.promoted.to, source: "boot" } });
  }
  for (const { key, id } of result.experiments) {
    await appendPlatformAudit({ actorId: null, action: "promo_model.experiment_recorded", targetType: "promo_model_experiment", targetId: id, metadata: { key, decision: "adopted", source: "boot" } });
  }
  return result;
}

/** The registered versions with their baselines, production first, then the newest. v1 falls back to V1_METRICS. */
export async function loadTrackedVersions(tx: Prisma.TransactionClient): Promise<TrackedVersion[]> {
  const rows = await tx.promoModelVersion.findMany({ select: { id: true, status: true, metrics: true }, orderBy: { createdAt: "desc" } });
  return rows
    .sort((a, b) => Number(b.status === "production") - Number(a.status === "production"))
    .map((row) => ({ id: row.id, status: row.status, baseline: baselineOf(row.id === "v1" ? { ...V1_METRICS, ...(row.metrics as Record<string, unknown>) } : row.metrics) }));
}
