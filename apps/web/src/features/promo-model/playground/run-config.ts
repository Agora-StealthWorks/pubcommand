/** Reader playground: the experiment row's shape and the run's pacing constants (no server code, safe for the page). */
import type { Answers } from "../readers/rubrics";
import type { PlaygroundModels, PlaygroundPart } from "./models";
import type { PlaygroundResults } from "./score";

export const EXPERIMENT_KIND = "reader_playground";
/** OpenRouter request starts: at most this many at once, at least this far apart (about 17 a minute). */
export const MAX_CONCURRENCY = 4;
export const MIN_GAP_MS = 3500;
/** A reading that fails this many times is given up; its promo is left out of the results. */
export const MAX_ATTEMPTS = 2;

/**
 * Two stages. Screening: about 20 promos, one run, agreement with the production readers' answers, plus a rough
 * "Matches real results" with fixed weights (20 promos are too few to trust it). Full test: the whole pool, two runs, the five-period time split: the only
 * number that counts.
 */
export type Stage = "screening" | "full";
export const STAGE_DEFAULTS: Record<Stage, { runs: number; n: number | "all"; min: number }> = {
  screening: { runs: 1, n: 20, min: 10 },
  full: { runs: 2, n: "all", min: 60 },
};

/** capped: stopped because the next reading would have gone over the run's spending cap. */
export type ExperimentStatus = "queued" | "running" | "done" | "failed" | "stopped" | "capped";

/** A run fails for good after this many ticks end in an error (its saved answers are kept). */
export const MAX_FAILED_TICKS = 3;

export type ExperimentConfig = {
  kind: typeof EXPERIMENT_KIND;
  stage: Stage;
  models: PlaygroundModels;
  sample: { n: number; seed: number; keys: string[]; pool: number };
  /** Head-to-head groups the sample needs (testbed group ids). */
  groups: number[];
  runsPerPromo: number;
  estimateUsd: number;
  capUsd: number;
  /** The production model version the promos are scored with (its weights and inputs; refitted per period). */
  modelVersion: string;
  /**
   * The picked models' OpenRouter list prices (US dollars per token) when the run was confirmed. Used to reserve each
   * reading's estimated cost against the cap, and to price a reply that reports no cost.
   */
  prices?: Record<string, { prompt: number; completion: number }>;
};

export type ReadPart = Exclude<PlaygroundPart, "h2h">;

export type ExperimentMetrics = {
  status: ExperimentStatus;
  /** Actual spend, summed from OpenRouter's reported cost per reply. */
  costUsd: number;
  calls: { done: number; total: number; failed: number };
  /** Seconds per successful reading (OpenRouter round trip), for the median latency. */
  latencies: number[];
  /** The tick working on the run: until when, and which tick (a random id per claim). */
  leaseUntil?: string;
  leaseHolder?: string;
  /** Ticks that ended in an error; MAX_FAILED_TICKS fails the run. */
  failedTicks?: number;
  startedAt?: string;
  finishedAt?: string;
  error?: string;
  /** The run's answers: pool key → part → one slot per run (null until read). */
  answers: Record<string, Partial<Record<ReadPart, (Answers | null)[]>>>;
  /** The judge's rankings: group id → one slot per run (pool keys, best first). */
  rankings: Record<string, (string[] | null)[]>;
  attempts: Record<string, number>;
  results?: PlaygroundResults;
  /** Promos left out because a reading failed. */
  excluded?: number;
};
