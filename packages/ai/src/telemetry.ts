import { AsyncLocalStorage } from "node:async_hooks";
import { aiProvider, type AiProvider } from "./provider";

/**
 * Call telemetry and per-feature model choice for the console's AI Models page.
 *
 * - Each call names its feature (`feature` on the request, or `withAiFeature` around it). Unnamed calls are "other".
 * - The web app registers a recorder (`setAiCallRecorder`): after every call it gets the feature, model, speed,
 *   tokens, cost, status and a replayable copy of the request (`AiCallRequest`). Recording never slows or breaks a call.
 * - The web app registers a model chooser (`setAiModelChooser`): an admin's model for a feature replaces the
 *   model the code asks for. Test-bench runs (`withAiTestRun`) always use the model they name.
 */

/** Everything needed to send a recorded request again (files are left out: they are too big to keep). `clipped`: cut to fit, not re-sendable. */
export type AiCallRequest = { clipped?: true } & (
  | {
      kind: "structured";
      system: string;
      input: AiCallInput[];
      schema: Record<string, unknown>;
      effort?: string;
      maxTokens?: number;
      webSearch?: { maxUses?: number; allowedDomains?: string[] };
    }
  | { kind: "text"; system: string; prompt: string; effort?: string; maxTokens?: number }
  | { kind: "stream"; system: string; context?: string; input: AiCallInput[]; effort?: string; maxTokens?: number }
  /** A chat turn. Tools are not replayed: a re-run answers from the conversation alone. */
  | { kind: "chat"; system: string; history: { role: "user" | "assistant"; content: string }[]; input: AiCallInput[]; effort?: string; maxTokens?: number; tools: string[]; speed?: "fast" }
);

/** Text as sent; a PDF or image as a placeholder (its size), which makes the request not replayable. */
export type AiCallInput = { type: "text"; text: string } | { type: "file"; kind: "pdf" | "image"; bytes: number };

export type AiCallRecord = {
  feature: string;
  kind: AiCallRequest["kind"];
  provider: AiProvider;
  lane: "interactive" | "background";
  /** What the code asked for (before an admin's choice). */
  requestedModel: string;
  /** The model the provider reports it used (or the model sent, when the call failed). */
  model: string;
  /** The model came from the console's AI Models page. */
  overridden: boolean;
  status: "ok" | "failed" | "truncated" | "unavailable";
  error?: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  costUsd: number | null;
  request: AiCallRequest;
  /** The answer (text, or the JSON as text), cut to OUTPUT_MAX characters. */
  output: string | null;
  testRun: boolean;
  /** The recorded call a test-bench run re-sent. */
  replayOf?: string;
  /** The comparison (one click of "Run comparison") a test-bench run belongs to. */
  benchId?: string;
};

/** Longest answer kept with a record. */
export const OUTPUT_MAX = 20_000;
/** Longest text part kept with a record; longer parts are cut (and the record is marked not replayable). */
export const INPUT_TEXT_MAX = 200_000;

type Scope = { feature?: string; testRun?: boolean; replayOf?: string; benchId?: string };
type Recorder = (record: AiCallRecord) => void | Promise<void>;
type Chooser = (feature: string) => string | undefined;

/**
 * Kept on globalThis, not in module variables: Next.js bundles instrumentation.ts (which registers the recorder on
 * boot) separately from the pages and server actions, so each bundle gets its own copy of this module. Module
 * variables set at boot would be invisible to the pages' AI calls.
 */
const STATE = Symbol.for("pubcommand.ai.telemetry");
type State = { scope: AsyncLocalStorage<Scope>; recorder: Recorder | null; chooser: Chooser | null };
const state: State = ((globalThis as unknown as Record<symbol, State>)[STATE] ??= { scope: new AsyncLocalStorage<Scope>(), recorder: null, chooser: null });
const scope = state.scope;

/** The web app's call recorder (one per process). Pass null to stop recording. */
export function setAiCallRecorder(fn: Recorder | null): void {
  state.recorder = fn;
}

/** The web app's per-feature model chooser: returns an admin's model for the feature, or undefined. Must be fast (cached). */
export function setAiModelChooser(fn: Chooser | null): void {
  state.chooser = fn;
}

/** Runs `fn` with every AI call inside it counted under `feature` (unless the call names its own). */
export function withAiFeature<T>(feature: string, fn: () => Promise<T>): Promise<T> {
  return scope.run({ ...scope.getStore(), feature }, fn);
}

/** Runs `fn` as a test-bench run: calls use exactly the model they name and are marked as tests (of call `replayOf`). */
export function withAiTestRun<T>(feature: string, fn: () => Promise<T>, replayOf?: string, benchId?: string): Promise<T> {
  return scope.run({ feature, testRun: true, ...(replayOf ? { replayOf } : {}), ...(benchId ? { benchId } : {}) }, fn);
}

export function currentFeature(named?: string): string {
  return named?.trim() || scope.getStore()?.feature || "other";
}

/** The model to send: an admin's choice for the feature, else the code's model, else the default. */
export function chooseModel(feature: string, requested: string | undefined, fallback: string): { model: string; requestedModel: string; overridden: boolean } {
  const requestedModel = requested ?? fallback;
  if (scope.getStore()?.testRun) return { model: requestedModel, requestedModel, overridden: false };
  let chosen: string | undefined;
  try {
    chosen = state.chooser?.(feature)?.trim() || undefined;
  } catch {
    chosen = undefined;
  }
  // A non-Claude model (vendor/model) only works through OpenRouter: ignore it on another provider.
  if (chosen?.includes("/") && aiProvider() !== "openrouter") chosen = undefined;
  return chosen && chosen !== requestedModel ? { model: chosen, requestedModel, overridden: true } : { model: requestedModel, requestedModel, overridden: false };
}

export type ModelChoice = { model: string; requestedModel: string; overridden: boolean };

/**
 * Runs one AI call with the feature's model and records it. When an admin's model fails and nothing was shown yet
 * (`retryable`), the call runs once more on the code's own model, so one bad model choice never takes a feature down.
 */
export async function runWithModelChoice<R extends { status: string }>(
  feature: string,
  requested: string | undefined,
  fallback: string,
  run: (model: string) => Promise<R>,
  log: (choice: ModelChoice, started: number, result: R) => void,
  retryable: (result: R) => boolean = () => true,
): Promise<R> {
  const record = (choice: ModelChoice, started: number, result: R) => {
    try {
      log(choice, started, result);
    } catch (error) {
      console.warn("[ai] could not record a call", error);
    }
  };
  const choice = chooseModel(feature, requested, fallback);
  let started = Date.now();
  let result = await run(choice.model);
  record(choice, started, result);
  if (choice.overridden && result.status === "failed" && retryable(result)) {
    const own: ModelChoice = { model: choice.requestedModel, requestedModel: choice.requestedModel, overridden: false };
    started = Date.now();
    result = await run(own.model);
    record(own, started, result);
  }
  return result;
}

export function isTestRun(): boolean {
  return scope.getStore()?.testRun === true;
}

/** Hands a record to the recorder without waiting; errors are logged, never thrown. */
export function recordAiCall(record: AiCallRecord): void {
  const recorder = state.recorder;
  if (!recorder) return;
  try {
    void Promise.resolve(recorder(record)).catch((error: unknown) => console.warn("[ai] could not record a call", error));
  } catch (error) {
    console.warn("[ai] could not record a call", error);
  }
}

export function recorderSet(): boolean {
  return state.recorder !== null;
}

/** Input parts as kept with a record: text (cut at INPUT_TEXT_MAX), files as placeholders. */
export function snapshotInput(input: readonly ({ type: "text"; text: string } | { type: "pdf"; base64: string } | { type: "image"; base64: string })[]): AiCallInput[] {
  return input.map((part) =>
    part.type === "text"
      ? { type: "text" as const, text: part.text.length > INPUT_TEXT_MAX ? part.text.slice(0, INPUT_TEXT_MAX) : part.text }
      : { type: "file" as const, kind: part.type, bytes: Math.floor((part.base64.length * 3) / 4) },
  );
}

/** Largest request copy kept with a record (JSON characters). Bigger ones are cut down and marked `clipped`. */
export const REQUEST_MAX = 256_000;
const CLIP_PART = 20_000;
const CLIP_TURNS = 10;

const clip = (text: string) => (text.length > CLIP_PART ? `${text.slice(0, CLIP_PART)}\n…(cut)` : text);

/** Keeps a stored request copy under REQUEST_MAX: long texts are cut, only the last turns of a chat are kept. A cut copy cannot be re-sent. */
export function capRequest(request: AiCallRequest): AiCallRequest {
  if (JSON.stringify(request).length <= REQUEST_MAX) return request;
  const input = (parts: AiCallInput[]) => parts.map((part) => (part.type === "text" ? { type: "text" as const, text: clip(part.text) } : part));
  const base = { system: clip(request.system), clipped: true as const };
  switch (request.kind) {
    case "text":
      return { ...request, ...base, prompt: clip(request.prompt) };
    case "stream":
      return { ...request, ...base, ...(request.context ? { context: clip(request.context) } : {}), input: input(request.input) };
    case "structured":
      return { ...request, ...base, input: input(request.input) };
    case "chat":
      return { ...request, ...base, history: request.history.slice(-CLIP_TURNS).map((turn) => ({ ...turn, content: clip(turn.content) })), input: input(request.input) };
  }
}

/** Can this recorded request be sent again as it was? (Not when it had files or a part was cut.) */
export function replayable(request: AiCallRequest): boolean {
  if (request.clipped) return false;
  if (request.kind === "text") return request.prompt.length < INPUT_TEXT_MAX;
  return request.input.every((part) => part.type === "text" && part.text.length < INPUT_TEXT_MAX);
}

export function clipOutput(text: string | null | undefined): string | null {
  if (text === null || text === undefined) return null;
  return text.length > OUTPUT_MAX ? `${text.slice(0, OUTPUT_MAX)}\n…(cut)` : text;
}

/** Builds and records one call's record (the gateway calls this once per request). */
export function logAiCall(args: {
  feature: string;
  choice: { model: string; requestedModel: string; overridden: boolean };
  started: number;
  request: AiCallRequest;
  provider: AiProvider;
  lane: "interactive" | "background";
  status: AiCallRecord["status"];
  error?: string;
  usage?: { model: string; inputTokens: number; outputTokens: number; cacheReadTokens: number; costUsd?: number | null };
  output?: string | null;
}): void {
  if (!state.recorder) return;
  recordAiCall({
    feature: args.feature,
    kind: args.request.kind,
    provider: args.provider,
    lane: args.lane,
    requestedModel: args.choice.requestedModel,
    model: args.usage?.model || args.choice.model,
    overridden: args.choice.overridden,
    status: args.status,
    ...(args.error ? { error: args.error.slice(0, 1000) } : {}),
    latencyMs: Date.now() - args.started,
    inputTokens: args.usage?.inputTokens ?? 0,
    outputTokens: args.usage?.outputTokens ?? 0,
    cacheReadTokens: args.usage?.cacheReadTokens ?? 0,
    costUsd: args.usage?.costUsd ?? null,
    request: capRequest(args.request),
    output: clipOutput(args.output),
    testRun: isTestRun(),
    ...(scope.getStore()?.replayOf ? { replayOf: scope.getStore()!.replayOf } : {}),
    ...(scope.getStore()?.benchId ? { benchId: scope.getStore()!.benchId } : {}),
  });
}
