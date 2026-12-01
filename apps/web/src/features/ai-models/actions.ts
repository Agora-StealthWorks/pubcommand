"use server";

/**
 * Console → AI Models (platform staff who can manage apps).
 * - Set a feature's model: checked against OpenRouter's model list (when OpenRouter is the provider); applies to
 *   every later call of that feature within a minute (at once in this server). Logged as `ai_models.model_set`
 *   on `ai_model_setting`. Reset removes it (`ai_models.model_reset`). Locked features cannot be changed.
 * - Test bench: send a recorded request again to one to three models, side by side. The runs are saved as test
 *   runs of that call (left out of the feature's numbers). Logged as `ai_models.test_run` on `ai_call`.
 * - Compare models (a feature's page): re-send its 1, 3 or 5 latest requests to up to three models at once, grouped
 *   as one comparison (`bench_id`). Logged as `ai_models.comparison_run` on `ai_call` (the newest request).
 * Both are logged before any model call starts and count toward 60 model calls per person per hour; one run may cost
 * at most about $5 (estimated from list prices and the feature's average request).
 */
import { randomUUID } from "node:crypto";
import { aiProvider, listOpenRouterModels, providerModel, replayAiCall, type AiCallRequest } from "@pubcommand/ai";
import { PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { appendPlatformAudit, getPrisma, platformTx } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { readSession, readStaff, staffReady } from "@/lib/auth";
import { estimateCost, loadCatalog } from "./catalog";
import { loadFeatureStats } from "./data";
import { featureInfo, isKnownFeature, isLocked, MAX_BENCH_MODELS, validModelId } from "./features";
import { reloadModelSettings } from "./telemetry";

/** Model calls one person may start per hour from the test bench and comparisons (one model on one request = one call). */
const CALLS_PER_HOUR = 60;
/** Largest estimated cost of one test or comparison, in dollars. */
const COST_CAP_USD = 5;
const fail = (path: string, message: string): never => redirect(`${path}${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(message)}`);
const text = (formData: FormData, key: string, max = 200) => String(formData.get(key) ?? "").trim().slice(0, max);
/** Only redirect back to a console page under /ai-models. */
const backTo = (formData: FormData) => {
  const path = text(formData, "back", 300);
  return path.startsWith("/ai-models") && !path.includes("//") ? path : "/ai-models";
};

/**
 * Reserves `calls` model calls for this person, logged before any call starts (so two tabs cannot both slip
 * through). Refuses when the last hour's reservations plus these pass CALLS_PER_HOUR.
 */
async function reserveCalls(userId: string, path: string, calls: number, entry: { action: string; targetId: string; metadata: Record<string, unknown> }): Promise<void> {
  const recent = await getPrisma().platformAuditLog.findMany({
    where: { actorId: userId, action: { in: ["ai_models.test_run", "ai_models.comparison_run"] }, createdAt: { gte: new Date(Date.now() - 3_600_000) } },
    select: { metadata: true },
  });
  const used = recent.reduce((sum, row) => sum + (Number((row.metadata as { calls?: unknown } | null)?.calls) || 1), 0);
  if (used + calls > CALLS_PER_HOUR) fail(path, `That would be ${calls} model calls; you have ${Math.max(0, CALLS_PER_HOUR - used)} of ${CALLS_PER_HOUR} left this hour. Pick fewer models or requests, or try later.`);
  await appendPlatformAudit({ actorId: userId, action: entry.action, targetType: "ai_call", targetId: entry.targetId, metadata: { ...entry.metadata, calls } as never });
}

/** Refuses a run whose estimated cost (list prices x this feature's average request) is over COST_CAP_USD. */
async function checkCost(feature: string, path: string, models: string[], requests: number): Promise<void> {
  const [catalog, stats] = await Promise.all([loadCatalog(), loadFeatureStats(30)]);
  const row = stats.rows.find((r) => r.feature.id === feature);
  if (!row?.withTokens) return;
  const avgIn = (row.inputTokens + row.cacheReadTokens) / row.withTokens;
  const avgOut = row.outputTokens / row.withTokens;
  const total = models.reduce((sum, model) => sum + (estimateCost(catalog.find((m) => m.id === model), avgIn, avgOut) ?? 0) * requests, 0);
  if (total > COST_CAP_USD) fail(path, `This run would cost about $${total.toFixed(2)}, over the $${COST_CAP_USD} limit for one test. Pick cheaper models or fewer requests.`);
}

async function aiModelsStaff(): Promise<{ userId: string }> {
  const auth = await readSession();
  if (!auth.user || !auth.session) redirect("/login");
  const staff = await readStaff(auth.user!.id);
  if (!staff || !staffReady(staff, auth.session) || !platformCan(staff.role, PLATFORM_PERMISSIONS.manageModules)) fail("/ai-models", "You do not have permission to change AI models.");
  return { userId: auth.user!.id };
}

/** Is this model one the provider has? Returns a reason when not, null when fine (or when the list cannot be read). */
async function modelProblem(model: string, feature?: string): Promise<string | null> {
  if (!validModelId(model)) return "That is not a model id. Use one like claude-sonnet-5-5 or google/gemini-4-hydrogen.";
  const claude = /^(anthropic\/)?claude-/i.test(model);
  if (feature && featureInfo(feature).claudeOnly && !claude) return `${featureInfo(feature).label} sends files or searches the web, which only Claude models can do. Pick a Claude model.`;
  if (aiProvider() !== "openrouter" && !/^claude-[a-z]+-\d+(-\d+)?$/.test(model)) return "While the AI provider is Anthropic, only Claude model names (like claude-sonnet-5-5) work.";
  if (aiProvider() !== "openrouter") return null;
  try {
    const ids = new Set((await listOpenRouterModels()).map((m) => m.id));
    return ids.has(providerModel(model)) ? null : `OpenRouter has no model called ${providerModel(model)}.`;
  } catch {
    // The list could not be read: Claude names are safe (and a failing model falls back to the default anyway).
    return claude ? null : "OpenRouter's model list could not be read just now, so this model cannot be checked. Try again in a minute.";
  }
}

export async function setFeatureModel(formData: FormData) {
  const staff = await aiModelsStaff();
  const back = backTo(formData);
  const feature = text(formData, "feature", 120);
  const model = text(formData, "model", 120);
  if (!feature || !isKnownFeature(feature)) fail(back, "Pick a feature from the list.");
  if (isLocked(feature)) fail(back, featureInfo(feature).locked ?? "This feature's model cannot be changed here.");
  const problem = await modelProblem(model, feature);
  if (problem) fail(back, problem);
  const previous = await platformTx(async (tx) => {
    const before = await tx.aiModelSetting.findUnique({ where: { feature }, select: { model: true } });
    await tx.aiModelSetting.upsert({ where: { feature }, create: { feature, model, updatedById: staff.userId }, update: { model, updatedById: staff.userId } });
    return before?.model ?? null;
  });
  await appendPlatformAudit({ actorId: staff.userId, action: "ai_models.model_set", targetType: "ai_model_setting", targetId: feature, metadata: { previous, model } });
  await reloadModelSettings().catch(() => undefined);
  redirect(`${back}${back.includes("?") ? "&" : "?"}notice=${encodeURIComponent(`${featureInfo(feature).label} now uses ${model}.`)}`);
}

export async function resetFeatureModel(formData: FormData) {
  const staff = await aiModelsStaff();
  const back = backTo(formData);
  const feature = text(formData, "feature", 120);
  const removed = await platformTx((tx) => tx.aiModelSetting.deleteMany({ where: { feature } }));
  if (removed.count) await appendPlatformAudit({ actorId: staff.userId, action: "ai_models.model_reset", targetType: "ai_model_setting", targetId: feature });
  await reloadModelSettings().catch(() => undefined);
  redirect(`${back}${back.includes("?") ? "&" : "?"}notice=${encodeURIComponent(`${featureInfo(feature).label} is back on the model its code picks.`)}`);
}



export async function runTestBench(formData: FormData) {
  const staff = await aiModelsStaff();
  const callId = text(formData, "callId", 40);
  const path = `/ai-models/calls/${callId}`;
  if (!/^[0-9a-f-]{36}$/i.test(callId)) fail("/ai-models", "Pick a request to test.");
  const models = [...new Set(formData.getAll("model").map((m) => String(m).trim()).filter(Boolean))].slice(0, MAX_BENCH_MODELS);
  if (!models.length) fail(path, "Pick at least one model.");
  const call = await platformTx((tx) => tx.aiCall.findUnique({ where: { id: callId }, select: { feature: true, request: true, testRun: true, replayable: true } }));
  if (!call?.request || !call.replayable) fail(path, "This request cannot be sent again (it had a file, was cut, or is older than 30 days).");
  if (call!.testRun) fail(path, "This is already a test run. Open the original request to test it.");
  for (const model of models) {
    const problem = await modelProblem(model, call!.feature);
    if (problem) fail(path, problem);
  }
  await checkCost(call!.feature, path, models, 1);
  const benchId = randomUUID();
  await reserveCalls(staff.userId, path, models.length, { action: "ai_models.test_run", targetId: callId, metadata: { feature: call!.feature, models, benchId } });
  const results = await Promise.all(models.map((model) => replayAiCall(call!.feature, call!.request as unknown as AiCallRequest, model, callId, benchId)));
  // Records are written in the background; give them a moment so the page shows them.
  await new Promise((resolve) => setTimeout(resolve, 300));
  const failed = results.filter((r) => r.status !== "ok");
  redirect(`${path}?notice=${encodeURIComponent(`Ran on ${results.length} model${results.length === 1 ? "" : "s"}${failed.length ? ` (${failed.length} failed)` : ""}.`)}#bench`);
}

const COMPARE_SIZES = [1, 3, 5];

export async function runComparison(formData: FormData) {
  const staff = await aiModelsStaff();
  const feature = text(formData, "feature", 120);
  const path = `/ai-models/${encodeURIComponent(feature)}`;
  if (!isKnownFeature(feature)) fail("/ai-models", "Pick a feature from the list.");
  const models = [...new Set(formData.getAll("model").map((m) => String(m).trim()).filter(Boolean))].slice(0, MAX_BENCH_MODELS);
  if (!models.length) fail(path, "Pick at least one model to compare.");
  for (const model of models) {
    const problem = await modelProblem(model, feature);
    if (problem) fail(path, problem);
  }
  const size = COMPARE_SIZES.includes(Number(text(formData, "requests", 2))) ? Number(text(formData, "requests", 2)) : 3;
  const calls = await platformTx((tx) =>
    tx.aiCall.findMany({ where: { feature, testRun: false, replayable: true }, orderBy: { createdAt: "desc" }, take: size, select: { id: true, request: true } }),
  );
  if (!calls.length) fail(path, "No recent request of this feature can be re-sent yet. Use the feature once (without a file attached), then compare.");
  await checkCost(feature, path, models, calls.length);
  const benchId = randomUUID();
  await reserveCalls(staff.userId, path, calls.length * models.length, { action: "ai_models.comparison_run", targetId: calls[0]!.id, metadata: { feature, benchId, models, requests: calls.length } });
  const results = await Promise.all(
    calls.flatMap((call) => models.map((model) => replayAiCall(feature, call.request as unknown as AiCallRequest, model, call.id, benchId))),
  );
  // Records are written in the background; give them a moment so the page shows them.
  await new Promise((resolve) => setTimeout(resolve, 500));
  const failed = results.filter((r) => r.status !== "ok").length;
  redirect(`${path}?notice=${encodeURIComponent(`Compared ${models.length} model${models.length === 1 ? "" : "s"} on ${calls.length} request${calls.length === 1 ? "" : "s"}${failed ? ` (${failed} answers failed)` : ""}.`)}#compare`);
}
