/**
 * Reader playground runs: a `promo_model_experiments` row per run (config: stage, picks, sample, estimate, cap;
 * metrics: status, actual cost and latency, the answers, the results), worked off by the job `promo-model.playground`.
 *
 * Each job tick claims one queued or running run (a lease in `metrics.leaseUntil`, so two servers never work the same
 * run), makes the readings it still needs through the SAME blind reader pipeline as production (`runReading` →
 * `buildBlindRequest` → answer checks; via OpenRouter), saves progress as it goes, and stops for the tick when its time
 * budget is used up. When every reading is in, it scores the run (score.ts) and stores the results.
 *
 * Readings never see results: requests are built from the cleaned copy, launch month and offer type only. Prompts are
 * never stored or logged; only the answers are kept, on the experiment row. Spending stops at the run's cap.
 */
import { platformTx, type Prisma } from "@pubcommand/db";
import { averageRuns, bookTraits } from "../../../../../../modules/promo-studio/model";
import { isModelVersion, loadModelArtifact, PRODUCTION_MODEL_VERSION } from "../artifacts";
import { rankAgreement, runReading, type H2hAnswers, type ReadingResult } from "../readers/run";
import type { Answers } from "../readers/rubrics";
import { fiveCutBacktest } from "./fit";
import { STORED } from "./models";
import { EXPERIMENT_KIND, MAX_ATTEMPTS, MAX_CONCURRENCY, MIN_GAP_MS, STAGE_DEFAULTS, type ExperimentConfig, type ExperimentMetrics, type ExperimentStatus, type ReadPart } from "./run-config";
import { loadPlaygroundSet, offerTypeOf, type PlaygroundSet, type PoolPromo } from "./sample";
import { answerAgreement, backtestRows, compareBacktests, loadStoredTraits, selfAgreement, trainingPullRanks, type FullResults, type ReadingSet, type ScoreablePromo, type ScreeningResults } from "./score";

export { EXPERIMENT_KIND, type ExperimentConfig, type ExperimentMetrics, type ExperimentStatus } from "./run-config";
const LEASE_MS = 14 * 60_000;

export const emptyMetrics = (): ExperimentMetrics => ({ status: "queued", costUsd: 0, calls: { done: 0, total: 0, failed: 0 }, latencies: [], answers: {}, rankings: {}, attempts: {} });

/** The production model version: the promoted row when its artifact exists, else the code's default. */
export async function productionModelVersion(): Promise<string> {
  const row = await platformTx((tx) => tx.promoModelVersion.findFirst({ where: { status: "production" }, orderBy: { promotedAt: "desc" }, select: { id: true } }));
  return row && isModelVersion(row.id) ? row.id : PRODUCTION_MODEL_VERSION;
}

/** A combination of reader picks, as one string (for counting how many have been tried). */
export const combinationKey = (models: ExperimentConfig["models"]) => [models.r1, models.r2, models.opening, models.h2h].join(" | ");

/** Write a queued run. Returns its id. `triedCount` = distinct reader combinations tried so far, this one included. */
export async function createExperiment(input: { hypothesis: string; config: Omit<ExperimentConfig, "kind">; actorId: string | null }): Promise<string> {
  return platformTx(async (tx) => {
    const earlier = await tx.promoModelExperiment.findMany({ where: { config: { path: ["kind"], equals: EXPERIMENT_KIND } }, select: { config: true } });
    const combos = new Set(earlier.map((e) => combinationKey((e.config as unknown as ExperimentConfig).models)));
    combos.add(combinationKey(input.config.models));
    const row = await tx.promoModelExperiment.create({
      data: {
        hypothesis: input.hypothesis,
        createdById: input.actorId,
        config: { kind: EXPERIMENT_KIND, ...input.config } as unknown as Prisma.InputJsonValue,
        metrics: emptyMetrics() as unknown as Prisma.InputJsonValue,
        n: 0,
        triedCount: combos.size,
      },
      select: { id: true },
    });
    return row.id;
  });
}

/** Claim the oldest queued or running run whose lease has lapsed. Returns its id, or null. */
export async function claimExperiment(now = new Date()): Promise<string | null> {
  const until = new Date(now.getTime() + LEASE_MS).toISOString();
  const rows = await platformTx((tx) =>
    tx.$queryRaw<{ id: string }[]>`
      UPDATE promo_model_experiments
      SET metrics = jsonb_set(metrics, '{leaseUntil}', to_jsonb(${until}::text))
      WHERE id = (
        SELECT id FROM promo_model_experiments
        WHERE config->>'kind' = ${EXPERIMENT_KIND}
          AND metrics->>'status' IN ('queued', 'running')
          AND coalesce(metrics->>'leaseUntil', '') < ${now.toISOString()}
        ORDER BY created_at
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id::text AS id`,
  );
  return rows[0]?.id ?? null;
}

type Call = { id: string; kind: "read"; key: string; part: ReadPart; run: number } | { id: string; kind: "judge"; group: number; run: number };

/** Every reading a run needs, in order (promo by promo, then the head-to-head groups). */
export function plannedCalls(config: ExperimentConfig): Call[] {
  const calls: Call[] = [];
  for (const key of config.sample.keys) {
    for (const part of ["r1", "r2", "opening"] as const) {
      if (config.models[part] === STORED) continue;
      for (let run = 1; run <= config.runsPerPromo; run += 1) calls.push({ id: `${key}|${part}|${run}`, kind: "read", key, part, run });
    }
  }
  if (config.models.h2h !== STORED) {
    for (const group of config.groups) for (let run = 1; run <= config.runsPerPromo; run += 1) calls.push({ id: `g${group}|h2h|${run}`, kind: "judge", group, run });
  }
  return calls;
}

const isDone = (m: ExperimentMetrics, c: Call) => (c.kind === "read" ? Boolean(m.answers[c.key]?.[c.part]?.[c.run - 1]) : Boolean(m.rankings[String(c.group)]?.[c.run - 1]));

/** One reading through the blind pipeline. Injectable for tests. */
export type Reader = (opts: Parameters<typeof runReading>[0]) => Promise<ReadingResult>;
const defaultReader: Reader = (opts) => runReading(opts);

const usageCost = (r: ReadingResult): number => {
  const usage = "usage" in r ? (r.usage as { costUsd?: number | null } | undefined) : undefined;
  return typeof usage?.costUsd === "number" ? usage.costUsd : 0;
};

async function saveMetrics(id: string, metrics: ExperimentMetrics, n?: number) {
  await platformTx((tx) => tx.promoModelExperiment.update({ where: { id }, data: { metrics: metrics as unknown as Prisma.InputJsonValue, ...(n !== undefined ? { n } : {}) } }));
}

export type TickOutcome = { experimentId: string | null; status?: ExperimentStatus; callsMade: number; costUsd?: number };

/** Work on one run until `deadline`: claim it, make the readings still needed (paced), save, and score when all are in. */
export async function runPlaygroundTick(options: { deadline: number; reader?: Reader; set?: PlaygroundSet; now?: Date; minGapMs?: number; trees?: number }): Promise<TickOutcome> {
  const id = await claimExperiment(options.now);
  if (!id) return { experimentId: null, callsMade: 0 };
  const row = await platformTx((tx) => tx.promoModelExperiment.findUnique({ where: { id } }));
  if (!row) return { experimentId: null, callsMade: 0 };
  const config = row.config as unknown as ExperimentConfig;
  const metrics = { ...emptyMetrics(), ...(row.metrics as unknown as Partial<ExperimentMetrics>) } as ExperimentMetrics;
  const set = options.set ?? (await loadPlaygroundSet());
  const reader = options.reader ?? defaultReader;
  const gap = options.minGapMs ?? MIN_GAP_MS;
  let made = 0;

  const finish = async (status: ExperimentStatus, error?: string): Promise<TickOutcome> => {
    metrics.status = status;
    if (error) metrics.error = error;
    metrics.finishedAt = new Date().toISOString();
    delete metrics.leaseUntil;
    await saveMetrics(id, metrics);
    return { experimentId: id, status, callsMade: made, costUsd: metrics.costUsd };
  };
  if (set.problem) return finish("failed", set.problem);

  const calls = plannedCalls(config);
  metrics.status = "running";
  metrics.startedAt ??= new Date().toISOString();
  metrics.calls.total = calls.length;
  const promoByKey = new Map(set.promos.map((p) => [p.key, p]));
  const groupById = new Map(set.groups.map((g) => [g.id, g]));
  const queue = calls.filter((c) => !isDone(metrics, c) && (metrics.attempts[c.id] ?? 0) < MAX_ATTEMPTS);

  let stoppedForCap = false, nextStart = 0, sinceSave = 0;
  const worker = async () => {
    while (queue.length && Date.now() < options.deadline) {
      if (metrics.costUsd >= config.capUsd) {
        stoppedForCap = true;
        return;
      }
      const call = queue.shift()!;
      const wait = Math.max(0, nextStart - Date.now());
      nextStart = Math.max(Date.now(), nextStart) + gap;
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
      metrics.attempts[call.id] = (metrics.attempts[call.id] ?? 0) + 1;
      const started = Date.now();
      let result: ReadingResult;
      if (call.kind === "read") {
        const promo = promoByKey.get(call.key);
        if (!promo) continue;
        const input = call.part === "r2" ? { copy: promo.clean, offerType: offerTypeOf(promo.bucket), ...(promo.launchMonth ? { launchMonth: promo.launchMonth } : {}) } : { copy: promo.clean };
        result = await reader({ part: call.part, input, model: config.models[call.part], run: call.run, current: false, via: "openrouter" } as Parameters<Reader>[0]);
        if (result.status === "ok") ((metrics.answers[call.key] ??= {})[call.part] ??= new Array(config.runsPerPromo).fill(null))[call.run - 1] = result.answers as Answers;
      } else {
        const group = groupById.get(call.group);
        if (!group) continue;
        result = await reader({ part: "h2h", input: { items: group.items, shuffleSeed: call.run }, model: config.models.h2h, run: call.run, via: "openrouter" });
        if (result.status === "ok") (metrics.rankings[String(call.group)] ??= new Array(config.runsPerPromo).fill(null))[call.run - 1] = (result.answers as H2hAnswers).ranking;
      }
      made += 1;
      metrics.costUsd += usageCost(result);
      if (result.status === "unavailable") {
        queue.length = 0;
        metrics.error = result.reason;
        return;
      }
      if (result.status === "ok") {
        metrics.calls.done += 1;
        metrics.latencies.push(Math.round((Date.now() - started) / 100) / 10);
      } else if ((metrics.attempts[call.id] ?? 0) >= MAX_ATTEMPTS) metrics.calls.failed += 1;
      else queue.push(call); // one more try, at the back of the queue
      if (++sinceSave >= 10) {
        sinceSave = 0;
        await saveMetrics(id, metrics);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENCY, Math.max(1, queue.length)) }, worker));

  if (metrics.error && metrics.calls.done === 0) return finish("failed");
  const remaining = calls.filter((c) => !isDone(metrics, c) && (metrics.attempts[c.id] ?? 0) < MAX_ATTEMPTS).length;
  if (remaining && !stoppedForCap && !metrics.error) {
    // Time is up for this tick: keep the progress; the next tick goes on.
    metrics.leaseUntil = new Date(Date.now() - 1).toISOString();
    await saveMetrics(id, metrics);
    return { experimentId: id, status: "running", callsMade: made, costUsd: metrics.costUsd };
  }

  const scored = await scoreExperiment(config, metrics, set, { trees: options.trees });
  metrics.excluded = config.sample.keys.length - scored.n;
  if (stoppedForCap) metrics.error = `Stopped at the $${config.capUsd} spending cap.`;
  const min = Math.min(STAGE_DEFAULTS[config.stage].min, config.sample.keys.length);
  let status: ExperimentStatus;
  if (scored.n < min) {
    status = "failed";
    metrics.error ??= `Only ${scored.n} promos could be scored (at least ${min} are needed).`;
  } else {
    status = stoppedForCap || metrics.error ? "stopped" : "done";
    metrics.results = scored.results;
  }
  metrics.status = status;
  metrics.finishedAt = new Date().toISOString();
  delete metrics.leaseUntil;
  await saveMetrics(id, metrics, scored.n);
  return { experimentId: id, status, callsMade: made, costUsd: metrics.costUsd };
}

/** The actual pull rank of each pool promo (RESULTS): the training corpus for testbed promos, frozen pulls for the rest. */
async function pullRanksFor(promos: readonly PoolPromo[]): Promise<Map<string, number>> {
  const training = await trainingPullRanks();
  const production = promos.filter((p) => p.source === "production");
  const pulls = production.length
    ? await platformTx((tx) => tx.promoPull.findMany({ where: { kind: "frozen30", codeKey: { in: production.map((p) => p.codeKey) } }, select: { codeKey: true, bucket: true, pullRank: true } }))
    : [];
  const out = new Map<string, number>();
  for (const p of promos) {
    if (p.source === "testbed") {
      const v = training.get(p.key);
      if (v !== undefined) out.set(p.key, v);
    } else {
      const pull = pulls.find((x) => x.codeKey === p.codeKey && (x.bucket === "back_end") === (p.bucket === "be")) ?? pulls.find((x) => x.codeKey === p.codeKey);
      if (pull) out.set(p.key, pull.pullRank);
    }
  }
  return out;
}

/** Score a run whose readings are in: screening (agreement only) or the full five-period test against the baseline. */
export async function scoreExperiment(config: ExperimentConfig, metrics: ExperimentMetrics, set: PlaygroundSet, options: { trees?: number } = {}): Promise<{ n: number; results: FullResults | ScreeningResults }> {
  const version = isModelVersion(config.modelVersion) ? config.modelVersion : PRODUCTION_MODEL_VERSION;
  const groupOf = new Map<string, (typeof set.groups)[number]>();
  for (const g of set.groups) for (const m of g.members) groupOf.set(m, g); // later groups win, as in common.py
  const keep: { promo: PoolPromo; experiment: ReadingSet; baseline: ReadingSet; runs: Record<ReadPart, Answers[]> }[] = [];
  for (const key of config.sample.keys) {
    const promo = set.promos.find((p) => p.key === key);
    if (!promo) continue;
    const group = groupOf.get(key);
    const stored = group ? [group.ranking] : [];
    const runsOf = (part: ReadPart) => (config.models[part] === STORED ? promo.base[part] : (metrics.answers[key]?.[part] ?? []).filter((a): a is Answers => Boolean(a)));
    const judged = config.models.h2h === STORED ? stored : group ? (metrics.rankings[String(group.id)] ?? []).filter((r): r is string[] => Boolean(r)) : [];
    const runs = { r1: runsOf("r1"), r2: runsOf("r2"), opening: runsOf("opening") };
    if (!runs.r1.length || !runs.r2.length || !runs.opening.length || (group && config.models.h2h !== STORED && !judged.length)) continue;
    keep.push({ promo, runs, experiment: { ...runs, h2h: judged }, baseline: { ...promo.base, h2h: stored } });
  }
  const self = selfAgreement({
    r1: config.models.r1 === STORED ? [] : keep.map((k) => k.runs.r1),
    r2: config.models.r2 === STORED ? [] : keep.map((k) => k.runs.r2),
    opening: config.models.opening === STORED ? [] : keep.map((k) => k.runs.opening),
    h2h: config.models.h2h === STORED ? [] : config.groups.map((g) => (metrics.rankings[String(g)] ?? []).filter((r): r is string[] => Boolean(r))),
  });

  if (config.stage === "screening") {
    // No sales correlation: agreement with the production readers' answers only.
    const agree = (part: ReadPart) =>
      config.models[part] === STORED ? null : answerAgreement(part, keep.map((k) => averageRuns(k.runs[part])), keep.map((k) => averageRuns(k.promo.base[part])));
    const judgedGroups = config.groups
      .map((g) => ({ group: set.groups.find((x) => x.id === g), ranking: (metrics.rankings[String(g)] ?? []).find((x): x is string[] => Boolean(x)) }))
      .filter((x) => x.group && x.ranking);
    return {
      n: keep.length,
      results: {
        stage: "screening", n: keep.length, modelVersion: version, selfAgreement: self,
        agreement: {
          r1: agree("r1"), r2: agree("r2"), opening: agree("opening"),
          h2h: config.models.h2h === STORED ? null : { rankAgreement: judgedGroups.length ? judgedGroups.reduce((s, x) => s + rankAgreement(x.ranking!, x.group!.ranking), 0) / judgedGroups.length : null },
        },
      },
    };
  }

  const [art, pullRanks] = await Promise.all([loadModelArtifact(version), pullRanksFor(keep.map((k) => k.promo))]);
  const storedTraits = set.testbedDir ? loadStoredTraits(set.testbedDir) : new Map<string, Record<string, number>>();
  const rows = keep.filter((k) => pullRanks.has(k.promo.key));
  const promos: ScoreablePromo[] = rows.map(({ promo }) => ({
    key: promo.key, product: promo.product, backEnd: promo.bucket === "be", month: promo.month, pullRank: pullRanks.get(promo.key)!,
    traits: storedTraits.get(promo.key) ?? bookTraits(promo.clean, promo.bucket),
  }));
  const experiment = fiveCutBacktest(backtestRows(promos, rows.map((r) => r.experiment), art), art.weights, { trees: options.trees });
  const baseline = fiveCutBacktest(backtestRows(promos, rows.map((r) => r.baseline), art), art.weights, { trees: options.trees });
  const compared = compareBacktests(experiment, baseline);
  return {
    n: rows.length,
    results: { stage: "full", n: rows.length, nFe: promos.filter((p) => !p.backEnd).length, nBe: promos.filter((p) => p.backEnd).length, experiment, baseline, ...compared, selfAgreement: self, modelVersion: version },
  };
}

export type ExperimentRow = { id: string; hypothesis: string; createdAt: Date; createdById: string | null; n: number; triedCount: number; config: ExperimentConfig; metrics: ExperimentMetrics };

/** The playground's runs, newest first. */
export async function listExperiments(limit = 100): Promise<ExperimentRow[]> {
  const rows = await platformTx((tx) => tx.promoModelExperiment.findMany({ where: { config: { path: ["kind"], equals: EXPERIMENT_KIND } }, orderBy: { createdAt: "desc" }, take: limit }));
  return rows.map((r) => ({
    id: r.id, hypothesis: r.hypothesis, createdAt: r.createdAt, createdById: r.createdById, n: r.n, triedCount: r.triedCount,
    config: r.config as unknown as ExperimentConfig,
    metrics: { ...emptyMetrics(), ...(r.metrics as unknown as Partial<ExperimentMetrics>) } as ExperimentMetrics,
  }));
}
