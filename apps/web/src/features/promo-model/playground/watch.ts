/**
 * New-model watch (job `promo-model.model-watch`, weekly): reads OpenRouter's model list and remembers which models it
 * has seen (platform setting `promo_model.model_watch`). Models new since the last check from Anthropic, Google, OpenAI
 * and DeepSeek, or from any maker with a large context, that take a strict JSON schema, are listed on the Playground as
 * "New models to try", with prices. It never starts a paid test and never changes production's readers.
 */
import { listOpenRouterModels, type OpenRouterModel } from "@pubcommand/ai";
import { appendPlatformAudit, rawPrisma, type Prisma } from "@pubcommand/db";
import { LARGE_CONTEXT, WATCHED_FAMILIES } from "./models";

export const WATCH_SETTING = "promo_model.model_watch";
/** New models stay on the list this long. */
const KEEP_DAYS = 90;

export type WatchedModel = { id: string; name: string; promptPrice: number; completionPrice: number; contextLength: number; firstSeen: string };
export type WatchState = { checkedAt: string | null; knownIds: string[]; newModels: WatchedModel[] };

/** Whether a model is worth listing: a watched family, or any maker with a large context; and it answers to a schema. */
export function worthWatching(m: OpenRouterModel): boolean {
  if (!m.structured || m.id.endsWith(":batch") || m.id.startsWith("~")) return false;
  return WATCHED_FAMILIES.some((f) => m.id.startsWith(f)) || m.contextLength >= LARGE_CONTEXT;
}

/** The next watch state: models not seen before (and worth listing) join the list; the first check only records. */
export function nextWatchState(previous: WatchState, models: readonly OpenRouterModel[], now = new Date()): { state: WatchState; found: WatchedModel[] } {
  const known = new Set(previous.knownIds);
  const first = previous.checkedAt === null;
  const found: WatchedModel[] = first
    ? []
    : models
        .filter((m) => !known.has(m.id) && worthWatching(m))
        .map((m) => ({ id: m.id, name: m.name, promptPrice: m.promptPrice, completionPrice: m.completionPrice, contextLength: m.contextLength, firstSeen: now.toISOString() }));
  const cutoff = now.getTime() - KEEP_DAYS * 86_400_000;
  return {
    found,
    state: {
      checkedAt: now.toISOString(),
      knownIds: [...new Set([...previous.knownIds, ...models.map((m) => m.id)])].sort(),
      newModels: [...found, ...previous.newModels.filter((m) => Date.parse(m.firstSeen) >= cutoff)],
    },
  };
}

export async function readWatchState(): Promise<WatchState> {
  const row = await rawPrisma().platformSetting.findUnique({ where: { key: WATCH_SETTING } }).catch(() => null);
  const v = (row?.value ?? {}) as Partial<WatchState>;
  return { checkedAt: v.checkedAt ?? null, knownIds: v.knownIds ?? [], newModels: v.newModels ?? [] };
}

export async function runModelWatch(now = new Date(), options: { fetchImpl?: typeof fetch } = {}): Promise<{ found: number; total: number }> {
  // A background job: when a key is sent, it is the background key (the list itself needs none).
  const models = await listOpenRouterModels({ fresh: true, sendKey: true, purpose: "background", ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}) });
  const { state, found } = nextWatchState(await readWatchState(), models, now);
  const value = state as unknown as Prisma.InputJsonValue;
  await rawPrisma().platformSetting.upsert({ where: { key: WATCH_SETTING }, create: { key: WATCH_SETTING, value }, update: { value } });
  if (found.length) {
    await appendPlatformAudit({ action: "promo_model.new_models_found", targetType: "platform_setting", targetId: WATCH_SETTING, metadata: { models: found.map((m) => m.id) } });
  }
  return { found: found.length, total: models.length };
}
