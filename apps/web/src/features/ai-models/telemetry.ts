import { setAiCallRecorder, setAiModelChooser, type AiCallRecord } from "@pubcommand/ai";
import { platformTx, Prisma } from "@pubcommand/db";
import { isLocked } from "./features";

/**
 * Connects @pubcommand/ai to the database (started on boot, instrumentation.ts):
 * - every AI call is saved to `ai_calls` (Console → AI Models);
 * - the admins' per-feature models (`ai_model_settings`) are read into memory, refreshed every minute and
 *   right after a change in this process, and handed to the AI package for each call.
 */

const REFRESH_MS = 60_000;
let models = new Map<string, string>();
let loadedAt = 0;
let loading: Promise<void> | null = null;

/** Reloads the admins' models now (after a change on the AI Models page). */
export async function reloadModelSettings(): Promise<void> {
  const rows = await platformTx((tx) => tx.aiModelSetting.findMany({ select: { feature: true, model: true } }));
  models = new Map(rows.filter((row) => !isLocked(row.feature)).map((row) => [row.feature, row.model]));
  loadedAt = Date.now();
}

function refreshSoon(): void {
  if (loading || Date.now() - loadedAt < REFRESH_MS) return;
  loading = reloadModelSettings()
    .catch((error: unknown) => console.warn("[ai-models] could not load model settings", error))
    .finally(() => {
      loading = null;
    });
}

/** The admin's model for a feature (from memory; a stale cache refreshes in the background). */
export function chosenModel(feature: string): string | undefined {
  refreshSoon();
  return isLocked(feature) ? undefined : models.get(feature);
}

export async function saveAiCall(record: AiCallRecord): Promise<string> {
  const row = await platformTx((tx) =>
    tx.aiCall.create({
      data: {
        feature: record.feature.slice(0, 120),
        kind: record.kind,
        provider: record.provider,
        lane: record.lane,
        requestedModel: record.requestedModel.slice(0, 200),
        model: record.model.slice(0, 200),
        overridden: record.overridden,
        status: record.status,
        error: record.error ?? null,
        latencyMs: Math.max(0, Math.round(record.latencyMs)),
        inputTokens: record.inputTokens,
        outputTokens: record.outputTokens,
        cacheReadTokens: record.cacheReadTokens,
        costUsd: record.costUsd === null ? null : new Prisma.Decimal(record.costUsd),
        request: record.request as unknown as Prisma.InputJsonValue,
        output: record.output,
        testRun: record.testRun,
        replayOfId: record.replayOf && /^[0-9a-f-]{36}$/i.test(record.replayOf) ? record.replayOf : null,
      },
      select: { id: true },
    }),
  );
  return row.id;
}

let started = false;
export function startAiTelemetry(): void {
  if (started) return;
  started = true;
  setAiModelChooser(chosenModel);
  setAiCallRecorder(async (record) => {
    await saveAiCall(record);
  });
  void reloadModelSettings().catch((error: unknown) => console.warn("[ai-models] could not load model settings", error));
}
