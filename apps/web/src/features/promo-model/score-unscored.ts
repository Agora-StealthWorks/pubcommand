/**
 * `promo-model.score-unscored`: score every live promo that has copy and has never been scored, through the same
 * pipeline as Score now (pipeline.ts scorePromoVersion: the same blind readers, firewall, MAX_CONCURRENT_SCORING gate,
 * advisory lock and production model version). Always a BACKTEST (these promos already mailed: no web search, never
 * counted in tracking) and never a re-score (trigger `backlog`: the pipeline stops before any reading when the copy
 * already has a prediction).
 *
 * Who is picked: a promo that is not deleted or merged, in an organization that is not deleted, whose version to score
 * (its current version, else its primary version, else promos.source_text when it has no version yet) has at least
 * MIN_TEXT_CHARS of text, and that has no prediction for that version (no prediction at all when it has no version).
 *
 * Batches and resuming: a manual run (Run now, or MCP run_job) arms a run and scores the first batch; every scheduled
 * slot (every 10 minutes) then scores the next batch of up to `batchSize` (default 10) while the run is armed, and is a
 * no-op otherwise. A run ends when nothing is left or its spend cap is reached. The run's progress (scored, failed with
 * reasons, skipped, remaining, cost so far) is a platform setting, so a restart loses nothing: a promo that failed or
 * was skipped is not retried in the same run (a new manual run retries it). A lease on that setting keeps two servers
 * from scoring at once.
 *
 * Spend: the cap per run is the platform setting `promo_model.score_unscored` ({ capUsd, batchSize }, default $150 and
 * 10). Each new reading's cost is the provider's reported cost, else its tokens at the reader model's list price
 * (READER_PRICE_PER_MTOK); readings that are reused cost nothing. A promo is only started when the spend so far, plus
 * the estimate for every promo still running, plus its own estimate, stays within the cap. The readings' tokens are
 * also logged in ai_usage_logs (feature `promo.model.<part>`) and ai_calls (feature `promo-model.reader`) by the
 * pipeline as for any scoring.
 *
 * The dry run writes nothing: how many promos would be scored, by organization, and the cost estimate (the average
 * actual cost of recent fresh scorings when there are at least three, else an estimate from the copy's size).
 */
import { appendPlatformAudit, platformTx, rawPrisma, type Prisma } from "@pubcommand/db";
import { PRODUCTION_MODEL_VERSION } from "./artifacts";
import { MAX_CONCURRENT_SCORING, MIN_TEXT_CHARS, scorePromoVersion, type ReadingUsage, type ScoreOutcome, type ScorePromoInput } from "./pipeline";

export const SCORE_UNSCORED_JOB = "promo-model.score-unscored";
/** Platform setting: { capUsd, batchSize }. */
export const SCORE_UNSCORED_SETTING = "promo_model.score_unscored";
/** Platform setting: the current or last run's progress (RunState). */
export const SCORE_UNSCORED_STATE = "promo_model.score_unscored_run";
export const DEFAULT_CAP_USD = 150;
export const MAX_CAP_USD = 1000;
export const DEFAULT_BATCH_SIZE = 10;
/** Promos scored at the same time by the backlog (below MAX_CONCURRENT_SCORING, which people's Score now shares). */
export const BACKLOG_WORKERS = Math.max(1, MAX_CONCURRENT_SCORING - 1);
export const MAX_BATCH_SIZE = 50;
/** A batch stops starting new promos after this long (the job's timeout is longer). */
const BATCH_BUDGET_MS = 25 * 60_000;
/** How long a batch holds the run (longer than the job's timeout, so a stuck server's lease runs out). */
const LEASE_MS = 45 * 60_000;
const MAX_FAILURES_KEPT = 200;

/** List prices (US dollars per million tokens) used when the provider does not report a cost. */
export const READER_PRICE_PER_MTOK: Record<string, { input: number; output: number }> = {
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-opus-5": { input: 5, output: 25 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
};
const FALLBACK_PRICE = READER_PRICE_PER_MTOK["claude-opus-5-5"]!;

/** One reading's cost: the provider's when reported, else tokens at list price (the model's, else Opus 5.5's). */
export function readingCostUsd(u: Pick<ReadingUsage, "model" | "inputTokens" | "outputTokens" | "costUsd">): number {
  if (typeof u.costUsd === "number" && Number.isFinite(u.costUsd) && u.costUsd >= 0) return u.costUsd;
  const key = Object.keys(READER_PRICE_PER_MTOK).find((m) => u.model === m || u.model.endsWith(`/${m}`) || u.model.replace(/\./g, "-").includes(m));
  const price = (key ? READER_PRICE_PER_MTOK[key] : null) ?? FALLBACK_PRICE;
  return (u.inputTokens * price.input + u.outputTokens * price.output) / 1_000_000;
}

// ---------------------------------------------------------------------------------------------------------
// Settings and run state

export type ScoreUnscoredSettings = { capUsd: number; batchSize: number };

export async function readSettings(): Promise<ScoreUnscoredSettings> {
  const row = await rawPrisma().platformSetting.findUnique({ where: { key: SCORE_UNSCORED_SETTING } }).catch(() => null);
  const v = (row?.value ?? {}) as { capUsd?: unknown; batchSize?: unknown };
  const cap = Number(v.capUsd);
  const batch = Math.round(Number(v.batchSize));
  return {
    capUsd: Number.isFinite(cap) && cap > 0 ? Math.min(cap, MAX_CAP_USD) : DEFAULT_CAP_USD,
    batchSize: Number.isFinite(batch) && batch > 0 ? Math.min(batch, MAX_BATCH_SIZE) : DEFAULT_BATCH_SIZE,
  };
}

export type RunStatus = "running" | "finished" | "stopped_cap";
export type RunState = {
  runId: string;
  status: RunStatus;
  startedAt: string;
  finishedAt: string | null;
  actorId: string | null;
  capUsd: number;
  batchSize: number;
  modelVersion: string;
  estimatePerPromoUsd: number;
  scored: number;
  failed: number;
  skipped: number;
  costUsd: number;
  batches: number;
  remaining: number;
  /** Promos that failed or were skipped in this run: not picked again until a new run. */
  excluded: string[];
  failures: { promoId: string; organization: string; reason: string }[];
  leaseUntil: string | null;
};

export async function readRunState(): Promise<RunState | null> {
  const row = await rawPrisma().platformSetting.findUnique({ where: { key: SCORE_UNSCORED_STATE } }).catch(() => null);
  return (row?.value as RunState | null) ?? null;
}

async function writeRunState(state: RunState): Promise<void> {
  const value = state as unknown as Prisma.InputJsonValue;
  await rawPrisma().platformSetting.upsert({ where: { key: SCORE_UNSCORED_STATE }, create: { key: SCORE_UNSCORED_STATE, value }, update: { value } });
}

/** Take the run's lease (null when another server holds it). */
async function takeLease(now: Date): Promise<boolean> {
  const until = new Date(now.getTime() + LEASE_MS).toISOString();
  const rows = await rawPrisma().$queryRaw<{ key: string }[]>`
    UPDATE platform_settings SET value = jsonb_set(value, '{leaseUntil}', to_jsonb(${until}::text)), updated_at = now()
    WHERE key = ${SCORE_UNSCORED_STATE}
      AND (value->>'leaseUntil' IS NULL OR (value->>'leaseUntil')::timestamptz < ${now})
    RETURNING key`;
  return rows.length > 0;
}

// ---------------------------------------------------------------------------------------------------------
// Who is picked

export type Candidate = { promoId: string; organizationId: string; brandId: string; organization: string; versionId: string | null; chars: number };

/**
 * Live, unmerged promos with copy and no prediction for the version that would be scored, oldest first.
 * `organizationIds` limits the search (tests); `exclude` leaves out promos already tried in this run.
 */
export async function findUnscored(options: { limit?: number; exclude?: readonly string[]; organizationIds?: readonly string[] | null } = {}): Promise<Candidate[]> {
  const exclude = [...(options.exclude ?? [])];
  const orgs = options.organizationIds ? [...options.organizationIds] : null;
  const limit = options.limit ?? 100_000;
  const rows = await platformTx((tx) =>
    tx.$queryRaw<{ promo_id: string; organization_id: string; brand_id: string; organization: string; version_id: string | null; chars: number }[]>`
      SELECT p.id AS promo_id, p.organization_id, p.brand_id, o.name AS organization, v.id AS version_id,
             length(btrim(coalesce(v.text, p.source_text)))::int AS chars
      FROM promos p
      JOIN organizations o ON o.id = p.organization_id AND o.deleted_at IS NULL
      LEFT JOIN LATERAL (
        SELECT pv.id, pv.text FROM promo_versions pv
        WHERE pv.promo_id = p.id AND (pv.id = p.current_version_id OR pv.is_primary)
        ORDER BY (pv.id = p.current_version_id) DESC, pv.created_at ASC
        LIMIT 1
      ) v ON true
      WHERE p.deleted_at IS NULL AND p.merged_into_id IS NULL AND p.lifecycle <> 'draft'
        AND length(btrim(coalesce(v.text, p.source_text))) >= ${MIN_TEXT_CHARS}
        AND NOT EXISTS (
          SELECT 1 FROM promo_predictions pp
          WHERE pp.promo_id = p.id AND (v.id IS NULL OR pp.version_id = v.id)
        )
        AND NOT (p.id = ANY(${exclude}::uuid[]))
        AND (${orgs}::uuid[] IS NULL OR p.organization_id = ANY(${orgs}::uuid[]))
      ORDER BY p.created_at ASC, p.id ASC
      LIMIT ${limit}`,
  );
  return rows.map((r) => ({ promoId: r.promo_id, organizationId: r.organization_id, brandId: r.brand_id, organization: r.organization, versionId: r.version_id, chars: Number(r.chars) }));
}

// ---------------------------------------------------------------------------------------------------------
// Cost estimate

/** Characters per token (as the reader playground's estimate: errs high for Claude). */
const CHARS_PER_TOKEN = 2.6;
/** Per request: system prompt, rubric and answer schema (tokens), and the opening reading's excerpt cap (characters). */
const REQUEST_OVERHEAD_TOKENS = 3_000;
const OPENING_MAX_CHARS = 8_000;
/** One head-to-head request: about six promos' excerpts. */
const H2H_INPUT_TOKENS = 15_000;
const OUTPUT_TOKENS = { r1: 1_500, r2: 1_200, opening: 300, h2h: 2_500 };

/** Estimated cost of scoring one promo of `chars` characters from its request sizes (two runs of each reading). */
export function sizeEstimateUsd(chars: number): number {
  const copy = Math.ceil(chars / CHARS_PER_TOKEN);
  const opening = Math.ceil(Math.min(chars, OPENING_MAX_CHARS) / CHARS_PER_TOKEN);
  const input = 2 * (2 * (copy + REQUEST_OVERHEAD_TOKENS) + opening + REQUEST_OVERHEAD_TOKENS + H2H_INPUT_TOKENS);
  const output = 2 * (OUTPUT_TOKENS.r1 + OUTPUT_TOKENS.r2 + OUTPUT_TOKENS.opening + OUTPUT_TOKENS.h2h);
  return (input * FALLBACK_PRICE.input + output * FALLBACK_PRICE.output) / 1_000_000;
}

/**
 * The average actual cost of recent fresh scorings: the newest predictions (up to 30) whose readings were all new, each
 * costed from its readings' tokens at list price. Null when fewer than three.
 */
export async function recentScoringCostUsd(): Promise<{ perPromoUsd: number; samples: number } | null> {
  const preds = await platformTx((tx) =>
    tx.$queryRaw<{ reading_ids: string[] }[]>`
      SELECT reading_ids FROM promo_predictions
      WHERE coalesce(parts->'reused'->>'r1', 'true') = 'false' AND coalesce(parts->'reused'->>'r2', 'true') = 'false'
        AND coalesce(parts->'reused'->>'opening', 'true') = 'false' AND cardinality(reading_ids) > 0
      ORDER BY scored_at DESC LIMIT 30`,
  );
  if (preds.length < 3) return null;
  const ids = [...new Set(preds.flatMap((p) => p.reading_ids))];
  const readings = await platformTx((tx) => tx.promoReading.findMany({ where: { id: { in: ids } }, select: { id: true, readerModel: true, inputTokens: true, outputTokens: true } }));
  const byId = new Map(readings.map((r) => [r.id, r]));
  const costs = preds.map((p) =>
    p.reading_ids.reduce((sum, id) => {
      const r = byId.get(id);
      return r ? sum + readingCostUsd({ model: r.readerModel, inputTokens: r.inputTokens, outputTokens: r.outputTokens, costUsd: null }) : sum;
    }, 0),
  );
  return { perPromoUsd: costs.reduce((a, b) => a + b, 0) / costs.length, samples: costs.length };
}

export type CostEstimate = { perPromoUsd: number; totalUsd: number; method: "recent_scorings" | "request_sizes"; recentSamples: number; requestSizeTotalUsd: number };

export async function estimateCost(candidates: readonly Candidate[]): Promise<CostEstimate> {
  const bySize = candidates.reduce((s, c) => s + sizeEstimateUsd(c.chars), 0);
  const recent = await recentScoringCostUsd();
  if (recent) return { perPromoUsd: recent.perPromoUsd, totalUsd: recent.perPromoUsd * candidates.length, method: "recent_scorings", recentSamples: recent.samples, requestSizeTotalUsd: bySize };
  const per = candidates.length ? bySize / candidates.length : sizeEstimateUsd(60_000);
  return { perPromoUsd: per, totalUsd: bySize, method: "request_sizes", recentSamples: 0, requestSizeTotalUsd: bySize };
}

// ---------------------------------------------------------------------------------------------------------
// The run

export type RunOptions = {
  dryRun?: boolean;
  trigger: "manual" | "schedule";
  actorId?: string | null;
  now?: Date;
  /** Tests: only these organizations. */
  organizationIds?: readonly string[] | null;
  /** Tests: the scorer (defaults to the pipeline). */
  score?: (input: ScorePromoInput) => Promise<ScoreOutcome>;
  /** Tests: the per-promo estimate used for the cap (instead of estimateCost). */
  estimateUsd?: number;
  /** Tests: the batch's time budget. */
  budgetMs?: number;
};

export type DryRunReport = {
  dryRun: true;
  wouldScore: number;
  byOrganization: Record<string, number>;
  estimate: CostEstimate;
  capUsd: number;
  batchSize: number;
  modelVersion: string;
  context: "backtest";
  /** How many the cap would allow at the estimate. */
  withinCap: number;
};

export type BatchReport =
  | { idle: string }
  | { busy: true }
  | (Omit<RunState, "excluded" | "failures" | "leaseUntil"> & { batch: { scored: number; failed: number; skipped: number; costUsd: number; stoppedBy: "done" | "cap" | "batch" | "time" }; failures: RunState["failures"] });

const round = (n: number) => Math.round(n * 10_000) / 10_000;

function newRun(settings: ScoreUnscoredSettings, estimate: number, remaining: number, actorId: string | null, now: Date): RunState {
  return {
    runId: crypto.randomUUID(), status: "running", startedAt: now.toISOString(), finishedAt: null, actorId,
    capUsd: settings.capUsd, batchSize: settings.batchSize, modelVersion: PRODUCTION_MODEL_VERSION, estimatePerPromoUsd: round(estimate),
    scored: 0, failed: 0, skipped: 0, costUsd: 0, batches: 0, remaining, excluded: [], failures: [], leaseUntil: null,
  };
}

export async function runScoreUnscored(options: RunOptions): Promise<DryRunReport | BatchReport> {
  const now = options.now ?? new Date();
  const settings = await readSettings();
  const scope = { organizationIds: options.organizationIds ?? null };

  if (options.dryRun) {
    const all = await findUnscored(scope);
    const byOrganization: Record<string, number> = {};
    for (const c of all) byOrganization[c.organization] = (byOrganization[c.organization] ?? 0) + 1;
    const estimate = await estimateCost(all);
    return {
      dryRun: true, wouldScore: all.length, byOrganization, estimate: { ...estimate, perPromoUsd: round(estimate.perPromoUsd), totalUsd: round(estimate.totalUsd), requestSizeTotalUsd: round(estimate.requestSizeTotalUsd) },
      capUsd: settings.capUsd, batchSize: settings.batchSize, modelVersion: PRODUCTION_MODEL_VERSION, context: "backtest",
      withinCap: estimate.perPromoUsd > 0 ? Math.min(all.length, Math.floor(settings.capUsd / estimate.perPromoUsd)) : all.length,
    };
  }

  let state = await readRunState();
  const armed = state?.status === "running";
  if (!armed) {
    // Only a manual run arms a new run; a scheduled slot with nothing armed does nothing (and costs nothing).
    if (options.trigger !== "manual") return { idle: "No run is armed. Run the job manually to start one." };
    const all = await findUnscored(scope);
    const estimate = await estimateCost(all);
    state = newRun(settings, options.estimateUsd ?? estimate.perPromoUsd, all.length, options.actorId ?? null, now);
    await writeRunState(state);
    await appendPlatformAudit({
      actorId: options.actorId ?? null, action: "promo_model.score_unscored.started", targetType: "job", targetId: SCORE_UNSCORED_JOB,
      metadata: { runId: state.runId, toScore: all.length, capUsd: state.capUsd, batchSize: state.batchSize, estimatePerPromoUsd: state.estimatePerPromoUsd, estimateMethod: estimate.method, modelVersion: state.modelVersion, context: "backtest" },
    });
  }
  if (!(await takeLease(now))) return { busy: true };
  return runBatch(state!, options, scope);
}

async function runBatch(start: RunState, options: RunOptions, scope: { organizationIds: readonly string[] | null }): Promise<BatchReport> {
  const state: RunState = { ...start, excluded: [...start.excluded], failures: [...start.failures] };
  const score = options.score ?? scorePromoVersion;
  const deadline = Date.now() + (options.budgetMs ?? BATCH_BUDGET_MS);
  const queue = await findUnscored({ ...scope, exclude: state.excluded, limit: state.batchSize });
  const batch = { scored: 0, failed: 0, skipped: 0, costUsd: 0, stoppedBy: "batch" as "done" | "cap" | "batch" | "time" };
  let inFlight = 0;
  let capHit = false;
  let timeUp = false;

  const save = () => writeRunState({ ...state, costUsd: round(state.costUsd) }).catch((error: unknown) => console.error("[score-unscored] could not save progress", error));

  const worker = async () => {
    for (;;) {
      if (capHit || timeUp) return;
      if (Date.now() > deadline) {
        timeUp = true;
        return;
      }
      // Start a promo only when what is spent, plus what the running ones may spend, plus this one, fits the cap.
      if (state.costUsd + (inFlight + 1) * state.estimatePerPromoUsd > state.capUsd) {
        capHit = true;
        return;
      }
      const next = queue.shift();
      if (!next) return;
      inFlight += 1;
      let spent = 0;
      let out: ScoreOutcome;
      try {
        out = await score({
          organizationId: next.organizationId, brandId: next.brandId, promoId: next.promoId, versionId: next.versionId, actorId: state.actorId,
          trigger: "backlog", forceContext: "backtest",
          onUsage: (u) => {
            const usd = readingCostUsd(u);
            spent += usd;
            state.costUsd += usd;
          },
        });
      } catch (error) {
        out = { status: "failed", reason: error instanceof Error ? error.message : "Scoring failed." };
      }
      inFlight -= 1;
      batch.costUsd += spent;
      if (out.status === "ok") {
        state.scored += 1;
        batch.scored += 1;
      } else {
        state.excluded.push(next.promoId);
        if (out.status === "failed") {
          state.failed += 1;
          batch.failed += 1;
          state.failures = [...state.failures, { promoId: next.promoId, organization: next.organization, reason: out.reason.slice(0, 300) }].slice(-MAX_FAILURES_KEPT);
        } else {
          state.skipped += 1;
          batch.skipped += 1;
        }
      }
      await save();
    }
  };
  // One promo at a time: the backlog never takes both scoring slots, so people's own Score now still has room and the
  // provider is not flooded (its rate limits are shared across the account).
  await Promise.all(Array.from({ length: BACKLOG_WORKERS }, () => worker()));

  state.batches += 1;
  state.remaining = (await findUnscored({ ...scope, exclude: state.excluded })).length;
  const now = new Date();
  if (!state.remaining) {
    state.status = "finished";
    batch.stoppedBy = "done";
  } else if (capHit) {
    state.status = "stopped_cap";
    batch.stoppedBy = "cap";
  } else if (timeUp) batch.stoppedBy = "time";
  if (state.status !== "running") state.finishedAt = now.toISOString();
  state.leaseUntil = null;
  state.costUsd = round(state.costUsd);
  await writeRunState(state);
  if (state.status !== "running") {
    await appendPlatformAudit({
      actorId: state.actorId, action: state.status === "finished" ? "promo_model.score_unscored.finished" : "promo_model.score_unscored.stopped_cap", targetType: "job", targetId: SCORE_UNSCORED_JOB,
      metadata: {
        runId: state.runId, scored: state.scored, failed: state.failed, skipped: state.skipped, remaining: state.remaining, costUsd: state.costUsd, capUsd: state.capUsd,
        batches: state.batches, modelVersion: state.modelVersion, context: "backtest", failures: state.failures.slice(0, 50).map((f) => ({ promoId: f.promoId, reason: f.reason.slice(0, 120) })),
      } as Prisma.InputJsonValue,
    });
  }
  const { excluded: _excluded, leaseUntil: _lease, failures, ...summary } = state;
  return { ...summary, batch: { ...batch, costUsd: round(batch.costUsd) }, failures: failures.slice(-20) };
}
