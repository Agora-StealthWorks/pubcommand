import { replayable, setAiCallRecorder, setAiModelChooser, type AiCallRecord, type AiCallRequest } from "@pubcommand/ai";
import { platformTx, Prisma } from "@pubcommand/db";
import { isLocked, keepsNoCopy } from "./features";

/**
 * Connects @pubcommand/ai to the database (started on boot, instrumentation.ts):
 * - every AI call is saved to `ai_calls` (Console → AI Models);
 * - the admins' per-feature models (`ai_model_settings`) are read into memory, refreshed every minute and
 *   right after a change in this process, and handed to the AI package for each call.
 */

const REFRESH_MS = 60_000;
// Shared on globalThis: Next.js bundles instrumentation.ts (which registers the chooser) apart from the server
// actions (which reload it after a change), so module variables would not be shared between them.
const KEY = Symbol.for("pubcommand.ai-models.settings");
type Cache = { models: Map<string, string>; loadedAt: number; loading: Promise<void> | null; started: boolean };
const cache: Cache = ((globalThis as unknown as Record<symbol, Cache>)[KEY] ??= { models: new Map(), loadedAt: 0, loading: null, started: false });

/** Reloads the admins' models now (after a change on the AI Models page). */
export async function reloadModelSettings(): Promise<void> {
  const rows = await platformTx((tx) => tx.aiModelSetting.findMany({ select: { feature: true, model: true } }));
  cache.models = new Map(rows.filter((row) => !isLocked(row.feature)).map((row) => [row.feature, row.model]));
  cache.loadedAt = Date.now();
}

function refreshSoon(): void {
  if (cache.loading || Date.now() - cache.loadedAt < REFRESH_MS) return;
  cache.loading = reloadModelSettings()
    .catch((error: unknown) => {
      // Wait a full interval before trying again (no retry storm while the database is down).
      cache.loadedAt = Date.now();
      console.warn("[ai-models] could not load model settings", error);
    })
    .finally(() => {
      cache.loading = null;
    });
}

/** The admin's model for a feature (from memory; a stale cache refreshes in the background). */
export function chosenModel(feature: string): string | undefined {
  refreshSoon();
  return isLocked(feature) ? undefined : cache.models.get(feature);
}

/** Postgres refuses NUL characters in text and JSON (they turn up in text read from PDFs and emails). */
export function withoutNul<T>(value: T): T {
  if (typeof value === "string") return value.replace(/\u0000/g, "") as T;
  if (Array.isArray(value)) return value.map(withoutNul) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, withoutNul(inner)])) as T;
  return value;
}

/** The start of a request's text, for lists. */
export function requestPreview(request: AiCallRequest): string {
  const text = request.kind === "text" ? request.prompt : request.input.map((part) => (part.type === "text" ? part.text : `[${part.kind}]`)).join(" ");
  return text.replace(/\s+/g, " ").trim().slice(0, 160);
}

export async function saveAiCall(raw: AiCallRecord): Promise<string> {
  const record = withoutNul(raw);
  // Features whose requests hold contact details keep only the numbers.
  const keep = !keepsNoCopy(record.feature);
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
        request: keep ? (record.request as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
        output: keep ? record.output : null,
        preview: keep ? requestPreview(record.request) : null,
        replayable: keep && replayable(record.request),
        testRun: record.testRun,
        replayOfId: record.replayOf && /^[0-9a-f-]{36}$/i.test(record.replayOf) ? record.replayOf : null,
        benchId: record.benchId && /^[0-9a-f-]{36}$/i.test(record.benchId) ? record.benchId : null,
      },
      select: { id: true },
    }),
  );
  return row.id;
}

export function startAiTelemetry(): void {
  if (cache.started) return;
  cache.started = true;
  setAiModelChooser(chosenModel);
  setAiCallRecorder(async (record) => {
    await saveAiCall(record);
  });
  void reloadModelSettings().catch((error: unknown) => console.warn("[ai-models] could not load model settings", error));
}
