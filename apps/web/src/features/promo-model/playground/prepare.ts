/**
 * Reader playground: check a Run request and turn it into an experiment config. Pure (given the pool, OpenRouter's
 * model list and the month's spend), so the page's estimate and the server's check are the same arithmetic.
 *
 * Form fields: `stage` (screening | full), `model_r1`, `model_r2`, `model_opening`, `model_h2h` (an OpenRouter id or
 * `stored`), `n` (a number, or empty for the whole pool), `seed`, `runs` (1-3), `hypothesis` (optional), `cap`
 * (platform admins only), `confirmedUsd` (the cost the person confirmed).
 */
import type { OpenRouterModel } from "@pubcommand/ai";
import { capFor, estimateCost, formatUsd, groupsFor, type CostEstimate, type GroupSize, type Pricing, type PromoSize } from "./cost";
import { checkModels, describeModels, parseModels, type PlaygroundModels } from "./models";
import { MIN_GAP_MS, STAGE_DEFAULTS, type ExperimentConfig, type Stage } from "./run-config";
import { pickSample } from "./stats";

export const pricingOf = (models: readonly OpenRouterModel[]): Pricing => Object.fromEntries(models.map((m) => [m.id, { prompt: m.promptPrice, completion: m.completionPrice }]));

/** The sampled promos and the head-to-head groups they need (the whole pool when n ≥ its size). */
export function sampleFor(set: { sizes: readonly PromoSize[]; groupSizes: readonly GroupSize[] }, n: number, seed: number): { promos: PromoSize[]; groups: GroupSize[] } {
  const promos = n >= set.sizes.length ? [...set.sizes] : pickSample(set.sizes, n, seed);
  return { promos, groups: groupsFor(promos.map((p) => p.key), set.groupSizes) };
}

/** Roughly how long a run takes at the playground's pace (requests start at most every 3.5 seconds). */
export function runMinutes(estimate: CostEstimate): number {
  const requests = Object.values(estimate.byPart).reduce((s, p) => s + p.requests, 0);
  return Math.max(1, Math.ceil((requests * MIN_GAP_MS) / 60_000));
}

export type PreparedRun = { hypothesis: string; config: Omit<ExperimentConfig, "kind" | "modelVersion">; estimate: CostEstimate; minutes: number; warning: string | null };

const int = (value: string | null, fallback: number) => {
  const n = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(n) ? n : fallback;
};

/** The size a run uses: the stage's default (20 for screening, the whole pool for the full test) unless one is typed. */
export function sampleSize(stage: Stage, typed: string | null, pool: number): number {
  const d = STAGE_DEFAULTS[stage].n;
  return Math.min(pool, int(typed, d === "all" ? pool : d));
}

/** A warning for a full test on fewer promos than the pool. */
export function sizeWarning(stage: Stage, n: number, pool: number): string | null {
  if (stage !== "full" || n >= pool) return null;
  return `Only ${n} of ${pool} promos: each of the five periods tests fewer promos, so the result is noisier. Use the whole pool for a decision.`;
}

export function prepareRun(input: {
  get: (key: string) => string | null;
  set: { sizes: readonly PromoSize[]; groupSizes: readonly GroupSize[]; problem: string | null };
  available: readonly OpenRouterModel[];
  isPlatformAdmin: boolean;
  monthToDateUsd: number;
  monthlyBudgetUsd: number;
}): PreparedRun | { error: string } {
  const { get, set } = input;
  if (set.problem || !set.sizes.length) return { error: set.problem ?? "There are no promos with copy and a result to read." };
  const stage: Stage = get("stage") === "screening" ? "screening" : "full";
  const parsed = parseModels(get);
  if ("error" in parsed) return parsed;
  const models: PlaygroundModels = parsed.models;
  const pool = set.sizes.length;
  const n = sampleSize(stage, get("n"), pool);
  const min = Math.min(STAGE_DEFAULTS[stage].min, pool);
  if (n < min) return { error: stage === "full" ? `A full test needs at least ${min} promos (the five-period split runs out of test promos below that).` : `Screening needs at least ${min} promos.` };
  const seed = int(get("seed"), 1);
  if (seed < 1 || seed > 99999) return { error: "The sample set number must be between 1 and 99999." };
  const runs = int(get("runs"), STAGE_DEFAULTS[stage].runs);
  if (runs < 1 || runs > 3) return { error: "Runs per promo must be 1, 2 or 3." };

  const sample = sampleFor(set, n, seed);
  const estimate = estimateCost({ promos: sample.promos, groups: sample.groups, models, runs, pricing: pricingOf(input.available) });
  const problems = checkModels(models, input.available, estimate.largestTokens);
  if (problems.length) return { error: problems.join(" ") };
  if (estimate.missingPrice.length) return { error: `OpenRouter lists no price for ${estimate.missingPrice.join(", ")}.` };

  const capText = get("cap");
  const capUsd = capFor(capText ? Number(capText) : null, input.isPlatformAdmin);
  const ask = input.isPlatformAdmin ? "raise it" : "ask a platform admin to raise it";
  if (estimate.usd > capUsd) return { error: `This run is estimated at ${formatUsd(estimate.usd)}, over the ${formatUsd(capUsd)} cap per run. Use fewer runs or cheaper models, or ${ask}.` };
  if (input.monthToDateUsd + estimate.usd > input.monthlyBudgetUsd) {
    return { error: `This run (${formatUsd(estimate.usd)}) would take this month's playground spend to ${formatUsd(input.monthToDateUsd + estimate.usd)}, over the ${formatUsd(input.monthlyBudgetUsd)} monthly budget. Wait for next month or ${input.isPlatformAdmin ? "raise the monthly budget" : "ask a platform admin to raise the monthly budget"}.` };
  }
  const confirmed = Number(get("confirmedUsd"));
  if (!Number.isFinite(confirmed) || confirmed + 0.005 < estimate.usd) return { error: `Please confirm the cost again: it is now ${formatUsd(estimate.usd)}.` };

  const typed = (get("hypothesis") ?? "").trim().slice(0, 500);
  const what = stage === "screening" ? "Do these readers answer like the production readers?" : "Do these readers predict sales better than the production readers (five-period test)?";
  const hypothesis = typed || `${what} ${describeModels(models)}; ${n} promos × ${runs} run${runs === 1 ? "" : "s"}.`;
  return {
    hypothesis,
    config: {
      stage,
      models,
      sample: { n, seed, keys: sample.promos.map((p) => p.key), pool },
      groups: sample.groups.map((g) => g.id),
      runsPerPromo: runs,
      estimateUsd: Number(estimate.usd.toFixed(4)),
      capUsd,
    },
    estimate,
    minutes: runMinutes(estimate),
    warning: sizeWarning(stage, n, pool),
  };
}
