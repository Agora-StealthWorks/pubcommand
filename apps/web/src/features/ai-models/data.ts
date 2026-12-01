import type { AiCallRequest } from "@pubcommand/ai";
import { platformTx } from "@pubcommand/db";
import { AI_FEATURES, featureInfo, type AiFeatureInfo } from "./features";

/** Console → AI Models: numbers per feature (test-bench runs left out), recent calls and test-bench results. */

export type FeatureStats = {
  feature: AiFeatureInfo;
  calls: number;
  failed: number;
  medianMs: number | null;
  p95Ms: number | null;
  costUsd: number;
  /** Calls with a provider-reported cost (OpenRouter). */
  costed: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  /** Calls that reported tokens (failed calls often have none): the base for average request sizes. */
  withTokens: number;
  /** The model the latest call used. */
  lastModel: string | null;
  lastAt: Date | null;
  /** The admin's model, when set. */
  adminModel: string | null;
};

type StatRow = {
  feature: string;
  calls: bigint;
  failed: bigint;
  median_ms: number | null;
  p95_ms: number | null;
  cost: string | null;
  costed: bigint;
  input_tokens: bigint | null;
  output_tokens: bigint | null;
  cache_read_tokens: bigint | null;
  with_tokens: bigint;
  last_model: string | null;
  last_at: Date | null;
};

export async function loadFeatureStats(days: number): Promise<{ rows: FeatureStats[]; since: Date }> {
  const since = new Date(Date.now() - days * 86_400_000);
  const [stats, settings] = await platformTx(async (tx) => [
    await tx.$queryRaw<StatRow[]>`
      SELECT feature,
             count(*) AS calls,
             count(*) FILTER (WHERE status <> 'ok') AS failed,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms) AS median_ms,
             percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms) AS p95_ms,
             sum(cost_usd)::text AS cost,
             count(cost_usd) AS costed,
             sum(input_tokens) AS input_tokens,
             sum(output_tokens) AS output_tokens,
             sum(cache_read_tokens) AS cache_read_tokens,
             count(*) FILTER (WHERE input_tokens + output_tokens > 0) AS with_tokens,
             (array_agg(model ORDER BY created_at DESC))[1] AS last_model,
             max(created_at) AS last_at
        FROM ai_calls
       WHERE created_at >= ${since} AND test_run = false
       GROUP BY feature`,
    await tx.aiModelSetting.findMany({ select: { feature: true, model: true } }),
  ]);
  const admin = new Map(settings.map((s) => [s.feature, s.model]));
  const byFeature = new Map(stats.map((row) => [row.feature, row]));
  const ids = [...new Set([...AI_FEATURES.map((f) => f.id), ...stats.map((row) => row.feature), ...admin.keys()])];
  const rows = ids.map((id): FeatureStats => {
    const row = byFeature.get(id);
    return {
      feature: featureInfo(id),
      calls: Number(row?.calls ?? 0),
      failed: Number(row?.failed ?? 0),
      medianMs: row?.median_ms ?? null,
      p95Ms: row?.p95_ms ?? null,
      costUsd: row?.cost ? Number(row.cost) : 0,
      costed: Number(row?.costed ?? 0),
      inputTokens: Number(row?.input_tokens ?? 0),
      outputTokens: Number(row?.output_tokens ?? 0),
      cacheReadTokens: Number(row?.cache_read_tokens ?? 0),
      withTokens: Number(row?.with_tokens ?? 0),
      lastModel: row?.last_model ?? null,
      lastAt: row?.last_at ?? null,
      adminModel: admin.get(id) ?? null,
    };
  });
  rows.sort((a, b) => b.calls - a.calls || a.feature.label.localeCompare(b.feature.label));
  return { rows, since };
}

export type CallRow = {
  id: string;
  createdAt: Date;
  feature: string;
  kind: string;
  lane: string;
  model: string;
  requestedModel: string;
  overridden: boolean;
  status: string;
  error: string | null;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  costUsd: number | null;
  testRun: boolean;
  /** The request is still kept and can be sent again. */
  canReplay: boolean;
  preview: string;
};

const SELECT = {
  id: true,
  createdAt: true,
  feature: true,
  kind: true,
  lane: true,
  model: true,
  requestedModel: true,
  overridden: true,
  status: true,
  error: true,
  latencyMs: true,
  inputTokens: true,
  outputTokens: true,
  cacheReadTokens: true,
  costUsd: true,
  testRun: true,
  replayable: true,
  preview: true,
} as const;

type Raw = { costUsd: { toString(): string } | null; replayable: boolean; preview: string | null } & Omit<CallRow, "costUsd" | "canReplay" | "preview">;

function toRow(raw: Raw): CallRow {
  const { costUsd, replayable, preview, ...rest } = raw;
  return { ...rest, costUsd: costUsd === null ? null : Number(costUsd.toString()), canReplay: replayable, preview: preview ?? "" };
}

export async function loadRecentCalls(opts: { feature?: string; status?: "failed"; limit?: number }): Promise<CallRow[]> {
  const rows = await platformTx((tx) =>
    tx.aiCall.findMany({
      where: { testRun: false, ...(opts.feature ? { feature: opts.feature } : {}), ...(opts.status === "failed" ? { status: { not: "ok" } } : {}) },
      orderBy: { createdAt: "desc" },
      take: opts.limit ?? 50,
      select: SELECT,
    }),
  );
  return rows.map(toRow);
}

export type CallDetail = CallRow & { request: AiCallRequest | null; output: string | null; tests: (CallRow & { output: string | null })[] };

export async function loadCall(id: string): Promise<CallDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [call, tests] = await platformTx(async (tx) => [
    await tx.aiCall.findUnique({ where: { id }, select: { ...SELECT, output: true, request: true } }),
    await tx.aiCall.findMany({ where: { replayOfId: id }, orderBy: { createdAt: "desc" }, take: 30, select: { ...SELECT, output: true } }),
  ]);
  if (!call) return null;
  const { request, ...rest } = call;
  return {
    ...toRow(rest),
    request: (request ?? null) as AiCallRequest | null,
    output: call.output,
    tests: tests.map((t) => ({ ...toRow(t), output: t.output })),
  };
}

/** Daily totals for the last `days` days (test runs left out). */
export async function loadDaily(days: number, feature?: string): Promise<{ day: string; calls: number; failed: number; costUsd: number; medianMs: number | null }[]> {
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await platformTx((tx) =>
    feature
      ? tx.$queryRaw<{ day: Date; calls: bigint; failed: bigint; cost: string | null; median_ms: number | null }[]>`
          SELECT date_trunc('day', created_at) AS day, count(*) AS calls, count(*) FILTER (WHERE status <> 'ok') AS failed,
                 sum(cost_usd)::text AS cost, percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms) AS median_ms
            FROM ai_calls WHERE created_at >= ${since} AND test_run = false AND feature = ${feature}
           GROUP BY 1 ORDER BY 1`
      : tx.$queryRaw<{ day: Date; calls: bigint; failed: bigint; cost: string | null; median_ms: number | null }[]>`
          SELECT date_trunc('day', created_at) AS day, count(*) AS calls, count(*) FILTER (WHERE status <> 'ok') AS failed,
                 sum(cost_usd)::text AS cost, percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms) AS median_ms
            FROM ai_calls WHERE created_at >= ${since} AND test_run = false
           GROUP BY 1 ORDER BY 1`,
  );
  return rows.map((row) => ({ day: row.day.toISOString().slice(0, 10), calls: Number(row.calls), failed: Number(row.failed), costUsd: row.cost ? Number(row.cost) : 0, medianMs: row.median_ms }));
}

export type Comparison = {
  benchId: string;
  at: Date;
  /** The requests that were re-sent (oldest first), with the original answer. */
  requests: { id: string; preview: string; model: string; latencyMs: number; costUsd: number | null; status: string; output: string | null }[];
  /** One entry per model tried: its runs keyed by the request they re-sent. */
  models: { model: string; runs: Map<string, { status: string; error: string | null; latencyMs: number; costUsd: number | null; output: string | null }> }[];
};

/** The latest comparisons of a feature (test-bench runs grouped by bench id), newest first. */
export async function loadComparisons(feature: string, limit = 3): Promise<Comparison[]> {
  // The latest bench ids first (no answers loaded), then only their runs.
  const benches = await platformTx((tx) =>
    tx.aiCall.groupBy({ by: ["benchId"], where: { feature, testRun: true, benchId: { not: null } }, _max: { createdAt: true }, orderBy: { _max: { createdAt: "desc" } }, take: limit }),
  );
  const order = benches.flatMap((b) => (b.benchId ? [b.benchId] : []));
  if (!order.length) return [];
  const runs = await platformTx((tx) =>
    tx.aiCall.findMany({
      where: { benchId: { in: order } },
      orderBy: { createdAt: "asc" },
      // Grouped by the model that was picked (requestedModel): the provider may report another id, and a failed run reports none.
      select: { benchId: true, replayOfId: true, requestedModel: true, status: true, error: true, latencyMs: true, costUsd: true, output: true, createdAt: true },
    }),
  );
  const byBench = new Map<string, typeof runs>(order.map((id) => [id, []]));
  for (const run of runs) byBench.get(run.benchId!)?.push(run);
  const originalIds = [...new Set(runs.flatMap((run) => (run.replayOfId ? [run.replayOfId] : [])))];
  const originals = originalIds.length
    ? await platformTx((tx) =>
        tx.aiCall.findMany({ where: { id: { in: originalIds } }, select: { id: true, preview: true, model: true, latencyMs: true, costUsd: true, status: true, output: true, createdAt: true } }),
      )
    : [];
  const original = new Map(originals.map((o) => [o.id, o]));
  const num = (d: { toString(): string } | null) => (d === null ? null : Number(d.toString()));
  return order.map((benchId) => {
    const group = byBench.get(benchId)!;
    const requestIds = [...new Set(group.flatMap((run) => (run.replayOfId ? [run.replayOfId] : [])))];
    const models = new Map<string, Comparison["models"][number]>();
    for (const run of group) {
      const key = run.requestedModel;
      if (!models.has(key)) models.set(key, { model: key, runs: new Map() });
      if (run.replayOfId) models.get(key)!.runs.set(run.replayOfId, { status: run.status, error: run.error, latencyMs: run.latencyMs, costUsd: num(run.costUsd), output: run.output });
    }
    return {
      benchId,
      at: group[group.length - 1]?.createdAt ?? new Date(0),
      requests: requestIds
        .map((id) => original.get(id))
        .filter((o): o is NonNullable<typeof o> => Boolean(o))
        .sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime())
        .map((o) => ({ id: o.id, preview: o.preview ?? "", model: o.model, latencyMs: o.latencyMs, costUsd: num(o.costUsd), status: o.status, output: o.output })),
      models: [...models.values()],
    };
  });
}

/** How many recent requests of a feature can be re-sent (for the Compare panel). */
export async function replayableCount(feature: string): Promise<number> {
  return platformTx((tx) => tx.aiCall.count({ where: { feature, testRun: false, replayable: true } }));
}
