/**
 * Reader playground runs: a `promo_model_experiments` row per run (config: stage, picks, sample, estimate, cap, the
 * picked models' prices; metrics: status, actual cost and latency, the answers, the results), worked off by the job
 * `promo-model.playground`.
 *
 * Each job tick claims one queued or running run (a lease: `metrics.leaseUntil` and a random `leaseHolder`, so two
 * servers never work the same run), makes the readings it still needs through the SAME blind reader pipeline as
 * production (`runReading` → `buildBlindRequest` → answer checks; via OpenRouter, background key), and saves after
 * every reading. When every reading is in, it scores the run (score.ts) and stores the results.
 *
 * Never paying twice:
 * - one OpenRouter attempt waits at most 3 minutes, with at most 2 retries, and never runs past the tick's hard deadline;
 * - every save renews the lease; a tick stops starting readings about 4 minutes before its lease or its deadline;
 * - a save locks the row, checks the tick still holds the lease and MERGES what changed since the last save (cost,
 *   answers, counts) into what is stored; a tick that lost its lease stops without saving;
 * - a reading whose answer was saved is never asked again.
 *
 * Spending: before each reading its estimated cost (request size × the model's list price, as cost.ts estimates) is
 * reserved against the cap, counting readings in flight; when the next reading would go over, the run stops as
 * "capped". A reply that reports no cost is priced from its token counts and the prices saved at run start. Spend is
 * added to the monthly ledger (budget.ts) in the same transaction as the save.
 *
 * A tick that throws (reading, saving or scoring) still saves its progress; after 3 such ticks the run is failed with a
 * plain reason. Readings never see results: requests are built from the cleaned copy, launch month and offer type only.
 * Prompts are never stored or logged; only the answers are kept, on the experiment row.
 */
import { randomUUID } from "node:crypto";
import { listOpenRouterModels } from "@pubcommand/ai";
import { platformTx, type Prisma } from "@pubcommand/db";
import { averageRuns, bookTraits } from "../../../../../../modules/promo-studio/model";
import { isModelVersion, loadModelArtifact, PRODUCTION_MODEL_VERSION } from "../artifacts";
import { rankAgreement, runReading, type H2hAnswers, type ReadingResult } from "../readers/run";
import type { Answers } from "../readers/rubrics";
import { addSpend, monthToDateIn } from "./budget";
import { formatUsd, OUTPUT_TOKENS, tokensFor, type Pricing } from "./cost";
import { fiveCutBacktest } from "./fit";
import { STORED } from "./models";
import { pricingOf } from "./prepare";
import { EXPERIMENT_KIND, MAX_ATTEMPTS, MAX_CONCURRENCY, MAX_FAILED_TICKS, MIN_GAP_MS, STAGE_DEFAULTS, type ExperimentConfig, type ExperimentMetrics, type ExperimentStatus, type ReadPart } from "./run-config";
import { loadPlaygroundSet, offerTypeOf, type PlaygroundSet, type PoolPromo } from "./sample";
import { h2hPosition } from "../h2h-group";
import {
  answerAgreement, backtestRows, compareBacktests, loadStoredTraits, realResultsMatch, selfAgreement, trainingPullRanks,
  type FullResults, type ReadingSet, type RealResultsMatch, type RealResultsPromo, type ScoreablePromo, type ScreeningResults,
} from "./score";

export { EXPERIMENT_KIND, type ExperimentConfig, type ExperimentMetrics, type ExperimentStatus } from "./run-config";
/** A claim or a save holds the run this long. Longer than the job's 14-minute timeout, so a live tick keeps it. */
export const LEASE_MS = 15 * 60_000;
/** No new reading starts this close to the lease's end or the tick's hard deadline (a reading can take ~10 minutes). */
export const CALL_MARGIN_MS = 4 * 60_000;

export const emptyMetrics = (): ExperimentMetrics => ({ status: "queued", costUsd: 0, calls: { done: 0, total: 0, failed: 0 }, latencies: [], answers: {}, rankings: {}, attempts: {} });

/** The production model version: the promoted row when its artifact exists, else the code's default. */
export async function productionModelVersion(): Promise<string> {
  const row = await platformTx((tx) => tx.promoModelVersion.findFirst({ where: { status: "production" }, orderBy: { promotedAt: "desc" }, select: { id: true } }));
  return row && isModelVersion(row.id) ? row.id : PRODUCTION_MODEL_VERSION;
}

/** A combination of reader picks, as one string (for counting how many have been tried). */
export const combinationKey = (models: ExperimentConfig["models"]) => [models.r1, models.r2, models.opening, models.h2h].join(" | ");

/** The run would take the month over the playground budget (checked under a lock with the insert). */
export class PlaygroundBudgetError extends Error {}

const BUDGET_LOCK = "promo-model.playground-budget";

/**
 * Write a queued run. Returns its id. `triedCount` = distinct reader combinations tried so far, this one included.
 * With `monthlyBudgetUsd`, the month's spend is checked and the row inserted in ONE transaction under an advisory lock,
 * so two quick submits cannot both pass the check; over the budget it throws PlaygroundBudgetError.
 */
export async function createExperiment(input: { hypothesis: string; config: Omit<ExperimentConfig, "kind">; actorId: string | null; monthlyBudgetUsd?: number; isPlatformAdmin?: boolean }): Promise<string> {
  return platformTx(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${BUDGET_LOCK}))`;
    if (input.monthlyBudgetUsd !== undefined) {
      const spent = await monthToDateIn(tx);
      const after = spent + input.config.estimateUsd;
      if (after > input.monthlyBudgetUsd) {
        throw new PlaygroundBudgetError(
          `This run (${formatUsd(input.config.estimateUsd)}) would take this month's playground spend to ${formatUsd(after)}, over the ${formatUsd(input.monthlyBudgetUsd)} monthly budget. Wait for next month or ${input.isPlatformAdmin ? "raise the monthly budget" : "ask a platform admin to raise the monthly budget"}.`,
        );
      }
    }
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

export type Claim = { id: string; holder: string; leaseUntil: number };

/** Claim the oldest queued or running run whose lease has lapsed, under a fresh holder id. Null when there is none. */
export async function claimExperiment(now = new Date()): Promise<Claim | null> {
  const holder = randomUUID();
  const until = now.getTime() + LEASE_MS;
  const rows = await platformTx((tx) =>
    tx.$queryRaw<{ id: string }[]>`
      UPDATE promo_model_experiments
      SET metrics = metrics || jsonb_build_object('leaseUntil', ${new Date(until).toISOString()}::text, 'leaseHolder', ${holder}::text)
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
  return rows[0] ? { id: rows[0].id, holder, leaseUntil: until } : null;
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

/**
 * What a reply cost: OpenRouter's reported cost, else its token counts × the model's list prices (0 when neither is
 * known, e.g. a network error before any reply).
 */
export function replyCost(result: ReadingResult, price: { prompt: number; completion: number } | undefined): number {
  const usage = "usage" in result ? (result.usage as { costUsd?: number | null; inputTokens?: number; outputTokens?: number } | undefined) : undefined;
  if (!usage) return 0;
  if (typeof usage.costUsd === "number" && Number.isFinite(usage.costUsd)) return usage.costUsd;
  if (!price) return 0;
  return (usage.inputTokens ?? 0) * price.prompt + (usage.outputTokens ?? 0) * price.completion;
}

/** What changed since the last save: merged into the stored metrics, never written over them. */
type Delta = {
  costUsd: number;
  done: number;
  failed: number;
  failedTicks: number;
  latencies: number[];
  answers: { key: string; part: ReadPart; run: number; answers: Answers }[];
  rankings: { group: string; run: number; ranking: string[] }[];
  attempts: Record<string, number>;
};
const emptyDelta = (): Delta => ({ costUsd: 0, done: 0, failed: 0, failedTicks: 0, latencies: [], answers: [], rankings: [], attempts: {} });

/** Stored metrics + a delta (pure): counts and cost add up; answer slots already filled are kept. */
export function mergeDelta(stored: ExperimentMetrics, delta: Delta, runsPerPromo: number): ExperimentMetrics {
  const m: ExperimentMetrics = JSON.parse(JSON.stringify(stored));
  m.costUsd = (m.costUsd ?? 0) + delta.costUsd;
  m.calls = { ...m.calls, done: (m.calls?.done ?? 0) + delta.done, failed: (m.calls?.failed ?? 0) + delta.failed };
  m.latencies = [...(m.latencies ?? []), ...delta.latencies];
  if (delta.failedTicks) m.failedTicks = (m.failedTicks ?? 0) + delta.failedTicks;
  for (const [id, n] of Object.entries(delta.attempts)) m.attempts[id] = (m.attempts[id] ?? 0) + n;
  for (const a of delta.answers) {
    const slots = ((m.answers[a.key] ??= {})[a.part] ??= new Array(runsPerPromo).fill(null));
    slots[a.run - 1] ??= a.answers;
  }
  for (const r of delta.rankings) {
    const slots = (m.rankings[r.group] ??= new Array(runsPerPromo).fill(null));
    slots[r.run - 1] ??= r.ranking;
  }
  return m;
}

type Lease = "renew" | "release" | "keep";
type Patch = Partial<Pick<ExperimentMetrics, "status" | "error" | "startedAt" | "finishedAt" | "results" | "excluded">> & { total?: number };

class LeaseLost extends Error {}

/**
 * Save a tick's progress: in one transaction, lock the row, check this tick still holds the lease (else LeaseLost and
 * nothing is written), merge the delta into what is stored, apply the patch, renew or release the lease, and add the
 * new spend to the month's ledger. Returns the stored metrics after the save.
 */
async function saveProgress(claim: Claim, config: ExperimentConfig, delta: Delta, patch: Patch | ((m: ExperimentMetrics) => Patch), lease: Lease, n?: number): Promise<ExperimentMetrics> {
  return platformTx(async (tx) => {
    const rows = await tx.$queryRaw<{ metrics: unknown }[]>`SELECT metrics FROM promo_model_experiments WHERE id = ${claim.id}::uuid FOR UPDATE`;
    if (!rows[0]) throw new LeaseLost("The run was deleted.");
    const stored = { ...emptyMetrics(), ...(rows[0].metrics as Partial<ExperimentMetrics>) } as ExperimentMetrics;
    if (stored.leaseHolder !== claim.holder) throw new LeaseLost("Another tick holds the run.");
    const merged = mergeDelta(stored, delta, config.runsPerPromo);
    const p = typeof patch === "function" ? patch(merged) : patch;
    const { total, ...fields } = p;
    Object.assign(merged, fields);
    if (total !== undefined) merged.calls.total = total;
    if (lease === "renew") {
      claim.leaseUntil = Date.now() + LEASE_MS;
      merged.leaseUntil = new Date(claim.leaseUntil).toISOString();
    } else if (lease === "release") {
      delete merged.leaseUntil;
      delete merged.leaseHolder;
    }
    await tx.promoModelExperiment.update({ where: { id: claim.id }, data: { metrics: merged as unknown as Prisma.InputJsonValue, ...(n !== undefined ? { n } : {}) } });
    await addSpend(tx, delta.costUsd);
    return merged;
  });
}

export type TickOutcome = { experimentId: string | null; status?: ExperimentStatus; callsMade: number; costUsd?: number; lostLease?: boolean };

export type TickOptions = {
  /** No reading starts after this (epoch ms). */
  deadline: number;
  /** No OpenRouter attempt runs past this (default: deadline + CALL_MARGIN_MS). */
  hardDeadline?: number;
  reader?: Reader;
  set?: PlaygroundSet;
  now?: Date;
  minGapMs?: number;
  trees?: number;
  /** Prices when the run has none saved (tests); else the run's saved prices, else OpenRouter's list. */
  pricing?: Pricing;
  /** Scoring (injectable for tests). */
  score?: typeof scoreExperiment;
};

/**
 * Work on one run: claim it, make the readings still needed (paced, each one saved), and score when all are in. Never
 * throws for the run's own problems: a failing tick saves what it did and counts as a failed tick.
 */
export async function runPlaygroundTick(options: TickOptions): Promise<TickOutcome> {
  const claim = await claimExperiment(options.now);
  if (!claim) return { experimentId: null, callsMade: 0 };
  const row = await platformTx((tx) => tx.promoModelExperiment.findUnique({ where: { id: claim.id } }));
  if (!row) return { experimentId: null, callsMade: 0 };
  const config = row.config as unknown as ExperimentConfig;
  const metrics = { ...emptyMetrics(), ...(row.metrics as unknown as Partial<ExperimentMetrics>) } as ExperimentMetrics;
  const state = { made: 0, delta: emptyDelta(), lost: false, settled: false };

  /** Save with the pending delta (swapped out first, so readings that finish meanwhile go into the next save). */
  const save = async (patch: Patch | ((m: ExperimentMetrics) => Patch), lease: Lease, n?: number) => {
    if (state.lost) return null;
    const delta = state.delta;
    state.delta = emptyDelta();
    try {
      return await saveProgress(claim, config, delta, patch, lease, n);
    } catch (error) {
      if (error instanceof LeaseLost) {
        state.lost = true;
        return null;
      }
      // Not saved: keep the delta for the next save.
      state.delta = mergeDeltas(delta, state.delta);
      throw error;
    }
  };

  try {
    const outcome = await workOnRun(claim, config, metrics, state, save, options);
    state.settled = true;
    return outcome;
  } catch (error) {
    const reason = (error instanceof Error ? error.message : String(error)).replace(/\s+/g, " ").slice(0, 200);
    console.error("[promo-model] playground tick failed", claim.id, reason);
    state.delta.failedTicks += 1;
    const saved = await save(
      (m) =>
        (m.failedTicks ?? 0) >= MAX_FAILED_TICKS
          ? { status: "failed", error: `The run stopped: it hit an error ${MAX_FAILED_TICKS} times while reading or scoring. Its saved answers are kept. Last error: ${reason}`, finishedAt: new Date().toISOString() }
          : {},
      "release",
    ).catch((saveError: unknown) => {
      console.error("[promo-model] playground tick could not save", claim.id, saveError);
      return null;
    });
    state.settled = true;
    return { experimentId: claim.id, status: saved?.status ?? "running", callsMade: state.made, costUsd: saved?.costUsd ?? metrics.costUsd, ...(state.lost ? { lostLease: true } : {}) };
  } finally {
    // Never leave spend unsaved (an error thrown while the error path itself ran).
    if (!state.settled && !state.lost) await save({}, "release").catch(() => undefined);
  }
}

function mergeDeltas(a: Delta, b: Delta): Delta {
  const attempts = { ...a.attempts };
  for (const [id, n] of Object.entries(b.attempts)) attempts[id] = (attempts[id] ?? 0) + n;
  return {
    costUsd: a.costUsd + b.costUsd, done: a.done + b.done, failed: a.failed + b.failed, failedTicks: a.failedTicks + b.failedTicks,
    latencies: [...a.latencies, ...b.latencies], answers: [...a.answers, ...b.answers], rankings: [...a.rankings, ...b.rankings], attempts,
  };
}

type TickState = { made: number; delta: Delta; lost: boolean; settled: boolean };
type Save = (patch: Patch | ((m: ExperimentMetrics) => Patch), lease: Lease, n?: number) => Promise<ExperimentMetrics | null>;

async function workOnRun(claim: Claim, config: ExperimentConfig, metrics: ExperimentMetrics, state: TickState, save: Save, options: TickOptions): Promise<TickOutcome> {
  const id = claim.id;
  const set = options.set ?? (await loadPlaygroundSet());
  const reader = options.reader ?? defaultReader;
  const gap = options.minGapMs ?? MIN_GAP_MS;
  const hardDeadline = options.hardDeadline ?? options.deadline + CALL_MARGIN_MS;
  const out = (status: ExperimentStatus | undefined, cost?: number): TickOutcome => ({
    experimentId: id, status, callsMade: state.made, costUsd: cost ?? metrics.costUsd, ...(state.lost ? { lostLease: true } : {}),
  });

  const finish = async (status: ExperimentStatus, error?: string) => {
    const saved = await save({ status, ...(error ? { error } : {}), finishedAt: new Date().toISOString() }, "release");
    return out(saved?.status ?? (state.lost ? undefined : status), saved?.costUsd);
  };
  if (set.problem) return finish("failed", set.problem);

  const prices: Pricing = config.prices ?? options.pricing ?? (await listOpenRouterModels().then(pricingOf, () => ({}) as Pricing));
  const calls = plannedCalls(config);
  metrics.status = "running";
  metrics.startedAt ??= new Date().toISOString();
  metrics.calls.total = calls.length;
  if (!(await save({ status: "running", startedAt: metrics.startedAt, total: calls.length }, "renew"))) return out(undefined);

  const promoByKey = new Map(set.promos.map((p) => [p.key, p]));
  const groupById = new Map(set.groups.map((g) => [g.id, g]));
  const sizeByKey = new Map(set.sizes.map((s) => [s.key, s.chars]));
  const groupChars = new Map(set.groupSizes.map((g) => [g.id, g.chars]));
  const queue = calls.filter((c) => !isDone(metrics, c) && (metrics.attempts[c.id] ?? 0) < MAX_ATTEMPTS);

  /** A reading's estimated cost, as the run's estimate counts it (cost.ts). */
  const estimateOf = (call: Call): number => {
    const part = call.kind === "read" ? call.part : "h2h";
    const price = prices[config.models[part]];
    const chars = call.kind === "read" ? sizeByKey.get(call.key)?.[call.part] : groupChars.get(call.group);
    if (!price || chars === undefined) return 0;
    return tokensFor(chars) * price.prompt + OUTPUT_TOKENS[part] * price.completion;
  };

  let stoppedForCap = false, stop = false, reserved = 0, nextStart = 0;
  const stopStartingAt = () => Math.min(options.deadline, claim.leaseUntil - CALL_MARGIN_MS, hardDeadline - CALL_MARGIN_MS);
  const worker = async () => {
    while (queue.length && !stop && !state.lost) {
      if (Date.now() >= stopStartingAt()) return;
      const call = queue.shift()!;
      const wait = Math.max(0, nextStart - Date.now());
      nextStart = Math.max(Date.now(), nextStart) + gap;
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
      // Checked right before the reading starts (no await in between): the cap counts readings in flight.
      const estimate = estimateOf(call);
      if (stop || state.lost || Date.now() >= stopStartingAt()) {
        queue.unshift(call);
        return;
      }
      if (metrics.costUsd >= config.capUsd || metrics.costUsd + reserved + estimate > config.capUsd) {
        stoppedForCap = true;
        stop = true;
        queue.unshift(call);
        return;
      }
      reserved += estimate;
      metrics.attempts[call.id] = (metrics.attempts[call.id] ?? 0) + 1;
      state.delta.attempts[call.id] = (state.delta.attempts[call.id] ?? 0) + 1;
      const started = Date.now();
      const via = { via: "openrouter" as const, openRouter: { purpose: "background" as const, deadline: hardDeadline } };
      let result: ReadingResult;
      try {
        if (call.kind === "read") {
          const promo = promoByKey.get(call.key);
          if (!promo) continue;
          const input = call.part === "r2" ? { copy: promo.clean, offerType: offerTypeOf(promo.bucket), ...(promo.launchMonth ? { launchMonth: promo.launchMonth } : {}) } : { copy: promo.clean };
          result = await reader({ part: call.part, input, model: config.models[call.part], run: call.run, current: false, ...via } as Parameters<Reader>[0]);
          if (result.status === "ok") {
            const answers = result.answers as Answers;
            ((metrics.answers[call.key] ??= {})[call.part] ??= new Array(config.runsPerPromo).fill(null))[call.run - 1] = answers;
            state.delta.answers.push({ key: call.key, part: call.part, run: call.run, answers });
          }
        } else {
          const group = groupById.get(call.group);
          if (!group) continue;
          result = await reader({ part: "h2h", input: { items: group.items, shuffleSeed: call.run }, model: config.models.h2h, run: call.run, ...via });
          if (result.status === "ok") {
            const ranking = (result.answers as H2hAnswers).ranking;
            (metrics.rankings[String(call.group)] ??= new Array(config.runsPerPromo).fill(null))[call.run - 1] = ranking;
            state.delta.rankings.push({ group: String(call.group), run: call.run, ranking });
          }
        }
      } finally {
        reserved -= estimate;
      }
      state.made += 1;
      const cost = replyCost(result, prices[config.models[call.kind === "read" ? call.part : "h2h"]]);
      metrics.costUsd += cost;
      state.delta.costUsd += cost;
      if (result.status === "unavailable") {
        queue.length = 0;
        metrics.error = result.reason;
      } else if (result.status === "ok") {
        metrics.calls.done += 1;
        state.delta.done += 1;
        const latency = Math.round((Date.now() - started) / 100) / 10;
        metrics.latencies.push(latency);
        state.delta.latencies.push(latency);
      } else if ((metrics.attempts[call.id] ?? 0) >= MAX_ATTEMPTS) {
        metrics.calls.failed += 1;
        state.delta.failed += 1;
      } else queue.push(call); // one more try, at the back of the queue
      // Every reading is saved at once (and the lease renewed): a later tick never asks it again.
      await save(metrics.error ? { error: metrics.error } : {}, "renew");
    }
  };
  // Every worker ends before the tick goes on (a failing one stops the others from starting more readings).
  const settled = await Promise.allSettled(
    Array.from({ length: Math.min(MAX_CONCURRENCY, Math.max(1, queue.length)) }, () =>
      worker().catch((error: unknown) => {
        stop = true;
        throw error;
      }),
    ),
  );
  const failure = settled.find((r): r is PromiseRejectedResult => r.status === "rejected");
  if (failure) throw failure.reason;
  if (state.lost) return out(undefined);

  if (metrics.error && metrics.calls.done === 0) return finish("failed");
  const remaining = calls.filter((c) => !isDone(metrics, c) && (metrics.attempts[c.id] ?? 0) < MAX_ATTEMPTS).length;
  if (remaining && !stoppedForCap && !metrics.error) {
    // Time is up for this tick: the progress is saved; release the lease so the next tick goes on.
    const saved = await save({}, "release");
    return out(saved ? "running" : undefined, saved?.costUsd);
  }

  const scored = await (options.score ?? scoreExperiment)(config, metrics, set, { trees: options.trees });
  const min = Math.min(STAGE_DEFAULTS[config.stage].min, config.sample.keys.length);
  let status: ExperimentStatus;
  let error = metrics.error;
  if (stoppedForCap) {
    status = "capped";
    error = `Stopped at the ${formatUsd(config.capUsd)} spending cap: the next reading would have gone over it.${scored.n < min ? ` Only ${scored.n} promos could be scored (at least ${min} are needed), so there are no results.` : ""}`;
  } else if (scored.n < min) {
    status = "failed";
    error ??= `Only ${scored.n} promos could be scored (at least ${min} are needed).`;
  } else status = error ? "stopped" : "done";
  const patch: Patch = { status, finishedAt: new Date().toISOString(), excluded: config.sample.keys.length - scored.n, ...(error ? { error } : {}), ...(scored.n >= min ? { results: scored.results } : {}) };
  const saved = await save(patch, "release", scored.n);
  return out(saved?.status ?? (state.lost ? undefined : status), saved?.costUsd);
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

type Kept = { promo: PoolPromo; experiment: ReadingSet; baseline: ReadingSet; runs: Record<ReadPart, Answers[]> };

/**
 * The measured same-list pull rank of each promo from promo_pulls (kind `current`, source `reporting` or `testbed`;
 * the matching bucket first, Reporting before the testbed). RESULTS: read only after the readings, never sent to a reader.
 */
export async function currentPullRanks(promos: readonly Pick<PoolPromo, "key" | "codeKey" | "bucket">[]): Promise<Map<string, number>> {
  if (!promos.length) return new Map();
  const rows = await platformTx((tx) =>
    tx.promoPull.findMany({ where: { kind: "current", source: { in: ["reporting", "testbed"] }, codeKey: { in: [...new Set(promos.map((p) => p.codeKey))] } }, select: { codeKey: true, bucket: true, source: true, pullRank: true } }),
  );
  const order = (r: (typeof rows)[number], p: Pick<PoolPromo, "bucket">) => ((r.bucket === "back_end") === (p.bucket === "be") ? 0 : 2) + (r.source === "reporting" ? 0 : 1);
  const out = new Map<string, number>();
  for (const p of promos) {
    const best = rows.filter((r) => r.codeKey === p.codeKey && Number.isFinite(r.pullRank)).sort((a, b) => order(a, p) - order(b, p))[0];
    if (best) out.set(p.key, best.pullRank);
  }
  return out;
}

/**
 * "Matches real results" for a screening run, from its stored answers (no new readings): the sample's promos with a
 * measured same-list pull, scored with the run's model version's FIXED weights from the run's answers and from the
 * production reader's stored answers. Null when the run has no scoreable promo.
 */
export async function realResultsFor(config: ExperimentConfig, metrics: ExperimentMetrics, set: PlaygroundSet, pulls?: Map<string, number>): Promise<RealResultsMatch | null> {
  const keep = keptPromos(config, metrics, set);
  if (!keep.length) return null;
  const ranks = pulls ?? (await currentPullRanks(keep.map((k) => k.promo)));
  const art = await loadModelArtifact(isModelVersion(config.modelVersion) ? config.modelVersion : PRODUCTION_MODEL_VERSION);
  const storedTraits = set.testbedDir ? loadStoredTraits(set.testbedDir) : new Map<string, Record<string, number>>();
  const promos: RealResultsPromo[] = keep
    .filter((k) => ranks.has(k.promo.key))
    .map(({ promo, experiment, baseline }) => ({
      key: promo.key, product: promo.product, bucket: promo.bucket, hasMailMonth: Boolean(promo.launchMonth),
      traits: storedTraits.get(promo.key) ?? bookTraits(promo.clean, promo.bucket),
      pullRank: ranks.get(promo.key)!,
      experiment: { r1: averageRuns(experiment.r1), r2: averageRuns(experiment.r2), opening: averageRuns(experiment.opening), h2h: h2hPosition(experiment.h2h, promo.key) },
      yardstick: { r1: averageRuns(baseline.r1), r2: averageRuns(baseline.r2), opening: averageRuns(baseline.opening), h2h: h2hPosition(baseline.h2h, promo.key) },
    }));
  return realResultsMatch(promos, art);
}

/**
 * The page's screening rows with "Matches real results" filled in for finished runs scored before it existed, from
 * their stored answers (one pull query for all of them; nothing is saved, no reading is made). Rows that have it, or
 * have no results, are returned as they are.
 */
export async function withRealResults(rows: readonly ExperimentRow[], set: PlaygroundSet | null): Promise<ExperimentRow[]> {
  const missing = rows.filter((r) => r.metrics.results?.stage === "screening" && (r.metrics.results as ScreeningResults).realResults === undefined);
  if (!set || set.problem || !missing.length) return [...rows];
  const keys = new Set(missing.flatMap((r) => r.config.sample.keys));
  const pulls = await currentPullRanks(set.promos.filter((p) => keys.has(p.key)));
  const filled = new Map<string, RealResultsMatch | null>();
  for (const r of missing) filled.set(r.id, await realResultsFor(r.config, r.metrics, set, pulls).catch(() => null));
  return rows.map((r) => (filled.has(r.id) ? { ...r, metrics: { ...r.metrics, results: { ...(r.metrics.results as ScreeningResults), realResults: filled.get(r.id)! } } } : r));
}

/** The sample's promos that have every reading the run needs: the run's answers and the production readers' (baseline). */
function keptPromos(config: ExperimentConfig, metrics: ExperimentMetrics, set: PlaygroundSet): Kept[] {
  const groupOf = new Map<string, (typeof set.groups)[number]>();
  for (const g of set.groups) for (const m of g.members) groupOf.set(m, g); // later groups win, as in common.py
  const keep: Kept[] = [];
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
  return keep;
}

/** Score a run whose readings are in: screening (agreement, plus the rough real-results check) or the full five-period test against the baseline. */
export async function scoreExperiment(config: ExperimentConfig, metrics: ExperimentMetrics, set: PlaygroundSet, options: { trees?: number } = {}): Promise<{ n: number; results: FullResults | ScreeningResults }> {
  const version = isModelVersion(config.modelVersion) ? config.modelVersion : PRODUCTION_MODEL_VERSION;
  const keep = keptPromos(config, metrics, set);
  const self = selfAgreement({
    r1: config.models.r1 === STORED ? [] : keep.map((k) => k.runs.r1),
    r2: config.models.r2 === STORED ? [] : keep.map((k) => k.runs.r2),
    opening: config.models.opening === STORED ? [] : keep.map((k) => k.runs.opening),
    h2h: config.models.h2h === STORED ? [] : config.groups.map((g) => (metrics.rankings[String(g)] ?? []).filter((r): r is string[] => Boolean(r))),
  });

  if (config.stage === "screening") {
    // Agreement with the production readers' answers, and (after the readings, server-side) the rough real-results check.
    const realResults = await realResultsFor(config, metrics, set).catch((error: unknown) => {
      console.error("[promo-model] playground real-results check failed", error instanceof Error ? error.message : error);
      return null;
    });
    const agree = (part: ReadPart) =>
      config.models[part] === STORED ? null : answerAgreement(part, keep.map((k) => averageRuns(k.runs[part])), keep.map((k) => averageRuns(k.promo.base[part])));
    const judgedGroups = config.groups
      .map((g) => ({ group: set.groups.find((x) => x.id === g), ranking: (metrics.rankings[String(g)] ?? []).find((x): x is string[] => Boolean(x)) }))
      .filter((x) => x.group && x.ranking);
    return {
      n: keep.length,
      results: {
        stage: "screening", n: keep.length, modelVersion: version, selfAgreement: self, realResults,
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
