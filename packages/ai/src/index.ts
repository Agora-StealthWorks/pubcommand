import Anthropic from "@anthropic-ai/sdk";
import { aiClient, aiKeyName, aiProvider, aiUnavailableReason, currentLane, providerExtras, providerModel, trackCost, webSearchRequest } from "./provider";
import { currentFeature, logAiCall, runWithModelChoice, snapshotInput } from "./telemetry";
import { IN_FLIGHT_MESSAGE, IN_FLIGHT_RETRIES, isInFlightBudgetError, retryAfterMs } from "./in-flight";
export { IN_FLIGHT_MESSAGE, isInFlightBudgetError } from "./in-flight";

export { aiKeyName, aiProvider, currentLane, inBackgroundLane, providerModel, type AiLane, type AiProvider } from "./provider";

/** The model every PubCommand feature uses unless a caller names another. */
export const DEFAULT_MODEL = "claude-opus-5-5";

export type AiEffort = "low" | "medium" | "high" | "xhigh" | "max";

/** One piece of input: plain text, or a PDF the model reads directly (scanned promos). */
export type AiInput =
  | { type: "text"; text: string }
  | { type: "pdf"; base64: string; title?: string }
  | { type: "image"; base64: string; mediaType: "image/jpeg" | "image/png" | "image/webp" };

/** One input part as an API content block (text, a PDF document or an image). */
export function aiInputBlock(part: AiInput): Anthropic.Beta.BetaContentBlockParam {
  if (part.type === "text") return { type: "text" as const, text: part.text };
  if (part.type === "image") return { type: "image" as const, source: { type: "base64" as const, media_type: part.mediaType, data: part.base64 } };
  return { type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data: part.base64 }, ...(part.title ? { title: part.title } : {}) };
}

export type AiUsage = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  /** Dollars, when the provider reports it (OpenRouter); null or missing when it does not. */
  costUsd?: number | null;
};

export type AiStructuredRequest = {
  /** Stable instructions. Cached, so keep anything per-request out of it. */
  system: string;
  input: readonly AiInput[];
  /** JSON Schema for the answer. Objects need additionalProperties: false and required. */
  schema: Record<string, unknown>;
  effort?: AiEffort;
  maxTokens?: number;
  model?: string;
  /** Which feature is asking (for the console's AI Models page, where an admin can pick its model). */
  feature?: string;
  /** Let the model search the web: Anthropic's web search tool on Claude models, OpenRouter's web plugin on any other model (native X search on x-ai/ models). Facts it finds must be cited by the caller's prompt. */
  webSearch?: { maxUses?: number; allowedDomains?: string[] };
};

export type AiStructuredResult<T> =
  | { status: "ok"; data: T; usage: AiUsage }
  | { status: "unavailable"; reason: string }
  | { status: "failed"; reason: string; usage?: AiUsage };

export function aiConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return aiUnavailableReason(env) === null;
}

/**
 * Checks a value against the JSON Schema subset PubCommand uses (type, enum, required,
 * properties, additionalProperties: false, items, anyOf). Returns the first problem, or null.
 */
export function schemaProblem(value: unknown, schema: Record<string, unknown>, path = "answer"): string | null {
  if (Array.isArray(schema.anyOf)) {
    const ok = (schema.anyOf as Record<string, unknown>[]).some((option) => schemaProblem(value, option, path) === null);
    return ok ? null : `${path} does not match any allowed shape`;
  }
  const type = schema.type;
  if (type === "object") {
    if (!value || typeof value !== "object" || Array.isArray(value)) return `${path} should be an object`;
    const record = value as Record<string, unknown>;
    const properties = (schema.properties ?? {}) as Record<string, Record<string, unknown>>;
    for (const key of (schema.required ?? []) as string[]) if (!(key in record)) return `${path}.${key} is missing`;
    for (const [key, child] of Object.entries(record)) {
      const childSchema = properties[key];
      if (!childSchema) {
        if (schema.additionalProperties === false) return `${path}.${key} is not expected`;
        continue;
      }
      const problem = schemaProblem(child, childSchema, `${path}.${key}`);
      if (problem) return problem;
    }
    return null;
  }
  if (type === "array") {
    if (!Array.isArray(value)) return `${path} should be a list`;
    const items = schema.items as Record<string, unknown> | undefined;
    if (items) for (const [i, item] of value.entries()) {
      const problem = schemaProblem(item, items, `${path}[${i}]`);
      if (problem) return problem;
    }
    return null;
  }
  if (type === "string" && typeof value !== "string") return `${path} should be text`;
  if (type === "integer" && !(typeof value === "number" && Number.isInteger(value))) return `${path} should be a whole number`;
  if (type === "number" && typeof value !== "number") return `${path} should be a number`;
  if (type === "boolean" && typeof value !== "boolean") return `${path} should be true or false`;
  if (type === "null" && value !== null) return `${path} should be empty`;
  if (Array.isArray(schema.enum) && !(schema.enum as unknown[]).includes(value)) return `${path} has an unexpected value`;
  return null;
}

/** The JSON object in a reply that may wrap it in a code fence or a sentence. */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const body = (fenced ? fenced[1]! : text).trim();
  try {
    return JSON.parse(body);
  } catch {
    const start = body.indexOf("{");
    const end = body.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(body.slice(start, end + 1));
    throw new Error("no JSON object");
  }
}

/** True when the API refused a schema as too large or complex for constrained decoding. */
function schemaTooLarge(error: unknown): boolean {
  return error instanceof Anthropic.BadRequestError && /grammar is too large|schema is too complex|too many (strict|schema)/i.test(error.message);
}

/** Schemas the API refused to compile, by their JSON text: skip straight to the fallback next time. */
const unconstrainedSchemas = new Set<string>();

function anthropic(): Anthropic {
  return aiClient();
}

function toContent(input: readonly AiInput[]): Anthropic.Beta.BetaContentBlockParam[] {
  return input.map(aiInputBlock);
}

/**
 * Ask Claude for a JSON answer that matches `schema`. Never throws: callers get
 * "unavailable" with no API key, and "failed" with a readable reason otherwise.
 */
export async function runStructured<T>(request: AiStructuredRequest): Promise<AiStructuredResult<T>> {
  const unavailable = aiUnavailableReason();
  if (unavailable) return { status: "unavailable", reason: unavailable };
  const feature = currentFeature(request.feature);
  return runWithModelChoice(
    feature,
    request.model,
    DEFAULT_MODEL,
    (model) => structuredWithFallback<T>({ ...request, model }),
    (choice, started, result) =>
      logAiCall({
        feature,
        choice,
        started,
        provider: aiProvider(),
        lane: currentLane(),
        request: {
          kind: "structured",
          system: request.system,
          input: snapshotInput(request.input),
          schema: request.schema,
          ...(request.effort ? { effort: request.effort } : {}),
          ...(request.maxTokens ? { maxTokens: request.maxTokens } : {}),
          ...(request.webSearch ? { webSearch: request.webSearch } : {}),
        },
        status: result.status === "ok" ? "ok" : "failed",
        ...(result.status === "ok" ? {} : { error: result.reason }),
        ...(result.status !== "unavailable" && result.usage ? { usage: result.usage } : {}),
        output: result.status === "ok" ? JSON.stringify(result.data) : null,
      }),
  );
}

async function structuredWithFallback<T>(request: AiStructuredRequest): Promise<AiStructuredResult<T>> {
  for (let attempt = 0; ; attempt++) {
    const result = await structuredOnce<T>(request);
    const busy = result.status === "failed" && (result as { inFlight?: InstanceType<typeof Anthropic.APIError> }).inFlight;
    if (!busy) return result;
    if (currentLane() !== "background" || attempt >= IN_FLIGHT_RETRIES) return { status: "failed", reason: IN_FLIGHT_MESSAGE };
    await new Promise((resolve) => setTimeout(resolve, retryAfterMs(busy)));
  }
}

async function structuredOnce<T>(request: AiStructuredRequest): Promise<AiStructuredResult<T>> {
  const key = JSON.stringify(request.schema);
  try {
    if (!unconstrainedSchemas.has(key)) {
      try {
        return await structuredCall<T>(request, true);
      } catch (error) {
        if (!schemaTooLarge(error)) throw error;
        // The API cannot compile this schema for constrained decoding. Ask for the same JSON in the
        // instructions instead and check the answer here.
        unconstrainedSchemas.add(key);
      }
    }
    return await structuredCall<T>(request, false);
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) {
      return { status: "failed", reason: `The AI key was rejected. Check ${aiKeyName()} in Railway.` };
    }
    if (error instanceof Anthropic.RateLimitError) {
      return { status: "failed", reason: "The AI is busy (rate limited). Try again in a minute." };
    }
    if (error instanceof Anthropic.BadRequestError) {
      return { status: "failed", reason: `The AI rejected the request: ${error.message}` };
    }
    if (isInFlightBudgetError(error)) {
      return { status: "failed", reason: IN_FLIGHT_MESSAGE, inFlight: error } as AiStructuredResult<T>;
    }
    if (error instanceof Anthropic.APIError) {
      return { status: "failed", reason: `AI error ${error.status ?? ""}: ${error.message}`.trim() };
    }
    return { status: "failed", reason: error instanceof Error ? error.message : "Unknown AI error." };
  }
}

/** One structured request. `constrained` uses the API's JSON schema mode; otherwise the schema rides in the instructions. Throws API errors. */
async function structuredCall<T>(request: AiStructuredRequest, constrained: boolean): Promise<AiStructuredResult<T>> {
  const model = providerModel(request.model ?? DEFAULT_MODEL);
  const search = request.webSearch ? webSearchRequest(model, request.webSearch) : null;
  const tools: Anthropic.Beta.BetaToolUnion[] = search && "tools" in search ? search.tools : [];
  // OpenRouter's web plugin rides in the request body next to the Anthropic fields (OpenRouter reads it; the SDK sends it as is).
  const plugins = search && "plugins" in search ? { plugins: search.plugins } : {};
  const system: Anthropic.Beta.BetaTextBlockParam[] = [{ type: "text", text: request.system, cache_control: { type: "ephemeral" } }];
  if (!constrained) {
    system.push({
      type: "text",
      text: `Reply with one JSON object and nothing else (no code fence, no commentary). It must match this JSON Schema exactly: every required key present, no extra keys, enum fields use one of the listed values.\n${JSON.stringify(request.schema)}`,
      cache_control: { type: "ephemeral" },
    });
  }
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: toContent(request.input) }];
  let message: Anthropic.Beta.BetaMessage | null = null;
  let costUsd: number | undefined;
  // Server tools can pause a long turn; continue it a few times.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const stream = anthropic().beta.messages.stream({
      model,
      max_tokens: request.maxTokens ?? 32000,
      ...providerExtras(),
      system,
      output_config: {
        effort: request.effort ?? "high",
        ...(constrained ? { format: { type: "json_schema" as const, schema: request.schema } } : {}),
      },
      ...(tools.length ? { tools } : {}),
      ...(plugins as Record<string, never>),
      messages,
    });
    const cost = trackCost(stream);
    message = await stream.finalMessage();
    const callCost = cost();
    if (callCost !== undefined) costUsd = (costUsd ?? 0) + callCost;
    if (message.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: message.content });
  }
  if (!message) return { status: "failed", reason: "The AI returned nothing." };
  const usage: AiUsage = {
    model: message.model,
    inputTokens: message.usage.input_tokens,
    outputTokens: message.usage.output_tokens,
    cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
    ...(costUsd !== undefined ? { costUsd } : {}),
  };
  if (message.stop_reason === "refusal") {
    return { status: "failed", reason: "The AI declined to analyze this document.", usage };
  }
  if (message.stop_reason === "max_tokens") {
    return { status: "failed", reason: "The analysis ran out of room before it finished. Try again.", usage };
  }
  const blocks = message.content.flatMap((block) => (block.type === "text" ? [block.text] : []));
  const text = blocks.join("");
  let data: unknown;
  // With web search some providers (OpenRouter) keep the model's words before a search as their own
  // text block; the JSON answer is then the last block. Anything not parsed strictly is checked below.
  let checked = constrained;
  try {
    data = constrained ? JSON.parse(text) : extractJson(text);
  } catch {
    try {
      data = extractJson(blocks[blocks.length - 1] ?? "");
      checked = false;
    } catch {
      return { status: "failed", reason: "The AI answer was not valid JSON.", usage };
    }
  }
  if (!checked) {
    const problem = schemaProblem(data, request.schema);
    if (problem) return { status: "failed", reason: `The AI answer was incomplete (${problem}). Try again.`, usage };
  }
  return { status: "ok", data: data as T, usage };
}

export type AiTextResult =
  | { status: "ok"; text: string; usage: AiUsage }
  | { status: "unavailable"; reason: string }
  | { status: "failed"; reason: string };

/** Ask Claude for plain prose (drafts, rewrites). Never throws. */
export async function runText(request: { system: string; prompt: string; effort?: AiEffort; maxTokens?: number; model?: string; feature?: string }): Promise<AiTextResult> {
  const unavailable = aiUnavailableReason();
  if (unavailable) return { status: "unavailable", reason: unavailable };
  const feature = currentFeature(request.feature);
  return runWithModelChoice(
    feature,
    request.model,
    DEFAULT_MODEL,
    (model) => textCall({ ...request, model }),
    (choice, started, result) =>
      logAiCall({
        feature,
        choice,
        started,
        provider: aiProvider(),
        lane: currentLane(),
        request: { kind: "text", system: request.system, prompt: request.prompt, ...(request.effort ? { effort: request.effort } : {}), ...(request.maxTokens ? { maxTokens: request.maxTokens } : {}) },
        status: result.status === "ok" ? "ok" : "failed",
        ...(result.status === "ok" ? { usage: result.usage, output: result.text } : { error: result.reason }),
      }),
  );
}

async function textCall(request: { system: string; prompt: string; effort?: AiEffort; maxTokens?: number; model: string }): Promise<AiTextResult> {
  try {
    const stream = anthropic().beta.messages.stream({
      model: providerModel(request.model),
      max_tokens: request.maxTokens ?? 16000,
      ...providerExtras(),
      system: [{ type: "text", text: request.system, cache_control: { type: "ephemeral" } }],
      output_config: { effort: request.effort ?? "medium" },
      messages: [{ role: "user", content: request.prompt }],
    });
    const cost = trackCost(stream);
    const message = await stream.finalMessage();
    const costUsd = cost();
    if (message.stop_reason === "refusal") return { status: "failed", reason: "The AI declined this request." };
    const text = message.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("").trim();
    return {
      status: "ok",
      text,
      usage: {
        model: message.model,
        inputTokens: message.usage.input_tokens,
        outputTokens: message.usage.output_tokens,
        cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
        ...(costUsd !== undefined ? { costUsd } : {}),
      },
    };
  } catch (error) {
    return { status: "failed", reason: error instanceof Error ? error.message : "Unknown AI error." };
  }
}

export { streamText, type AiStreamRequest, type AiStreamResult } from "./stream";
export { runChat, historyMessages, type ChatTool, type ChatTurn, type ChatActivity, type ChatRequest, type ChatResult } from "./chat";
export { strictSafeSchema } from "./strict-schema";
export { replayAiCall, type AiReplayResult } from "./replay";
export {
  replayable,
  setAiCallRecorder,
  setAiModelChooser,
  withAiFeature,
  withAiTestRun,
  type AiCallInput,
  type AiCallRecord,
  type AiCallRequest,
} from "./telemetry";
export { askJev, jevConfigured, JEV_DEFAULT_BASE_URL, JEV_DEFAULT_MODEL, type JevAnswer, type JevQuestion, type JevResult } from "./jev";
export {
  listOpenRouterModels,
  openRouterConfigured,
  openRouterKeyName,
  parseOpenRouterModel,
  OPENROUTER_ATTEMPT_TIMEOUT_MS,
  runStructuredOpenRouter,
  OPENROUTER_BASE_URL,
  type OpenRouterKeyName,
  type OpenRouterKeyPurpose,
  type OpenRouterModel,
  type OpenRouterUsage,
} from "./openrouter";
