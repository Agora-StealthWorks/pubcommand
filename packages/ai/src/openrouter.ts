/**
 * OpenRouter (openrouter.ai): one API in front of many model makers (Anthropic, Google, OpenAI…). Used by the console's
 * Promo Model → Playground and by any feature an admin moved to a non-Anthropic model (Console → AI Models);
 * Claude models are called on Anthropic directly (`runStructured`).
 *
 * Three keys (Railway variables; DEPLOY.md), picked by `openRouterKeyName(purpose)`:
 * - `OPENROUTER_API_KEY` (main): work a person starts and waits for.
 * - `OPENROUTER_API_BG_KEY`: background jobs (the Playground's readings, the new-model watch).
 * - `OPENROUTER_API_DEV_KEY`: anywhere NODE_ENV is not "production" (local dev, tests), preferred there.
 * In production: the purpose's key, else the main key. Elsewhere: the dev key, else the purpose's key, else the main
 * key. A key is sent only in the Authorization header; its value is never returned to callers, shown or logged.
 *
 * - `listOpenRouterModels()`: the public model list with prices (no key needed), cached for an hour.
 * - `runStructuredOpenRouter()`: the same request shape and result as `runStructured`, plus the reported cost.
 *   Text input only (no PDFs or images). `webSearch` uses OpenRouter's web plugin (`openRouterWebPlugin`). Each attempt waits at most 3 minutes, and it retries rate
 *   limits and server errors at most twice, so one call ends within about 10 minutes.
 */
import { openRouterWebPlugin } from "./provider";
import { schemaProblem, extractJson, type AiStructuredRequest, type AiStructuredResult, type AiUsage } from "./index";

export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

export type OpenRouterModel = {
  id: string;
  name: string;
  /** US dollars per token. */
  promptPrice: number;
  completionPrice: number;
  contextLength: number;
  /** The model takes a strict JSON schema (`structured_outputs`). */
  structured: boolean;
  /** What it reads ("text", "image", "file", "audio", "video") and whether it answers in text. */
  inputs?: string[];
  textOut?: boolean;
  /** Unix seconds when OpenRouter added it (newest first in pickers). */
  created?: number;
};

export type OpenRouterKeyPurpose = "main" | "background";
export type OpenRouterKeyName = "OPENROUTER_API_KEY" | "OPENROUTER_API_BG_KEY" | "OPENROUTER_API_DEV_KEY";

const KEY_LABELS: Record<OpenRouterKeyName, string> = {
  OPENROUTER_API_KEY: "main key",
  OPENROUTER_API_BG_KEY: "background key",
  OPENROUTER_API_DEV_KEY: "development key",
};

/** The variables a purpose may use, in order of preference (names only). */
function keyNames(purpose: OpenRouterKeyPurpose, env: NodeJS.ProcessEnv): OpenRouterKeyName[] {
  const own: OpenRouterKeyName[] = purpose === "background" ? ["OPENROUTER_API_BG_KEY", "OPENROUTER_API_KEY"] : ["OPENROUTER_API_KEY"];
  return env.NODE_ENV === "production" ? own : ["OPENROUTER_API_DEV_KEY", ...own];
}

/** The name of the variable whose key a purpose uses here, or null when none is set. Never the value. */
export function openRouterKeyName(purpose: OpenRouterKeyPurpose = "main", env: NodeJS.ProcessEnv = process.env): OpenRouterKeyName | null {
  return keyNames(purpose, env).find((name) => Boolean(env[name]?.trim())) ?? null;
}

/** The key for a purpose. Private to this file: it goes only into the Authorization header, never logged or returned. */
function openRouterKey(purpose: OpenRouterKeyPurpose, env: NodeJS.ProcessEnv): string | null {
  const name = openRouterKeyName(purpose, env);
  return name ? env[name]!.trim() : null;
}

/** Which key a purpose uses (its variable name and a plain label), or null when OpenRouter is not set up. Names only. */
export function openRouterConfigured(purpose: OpenRouterKeyPurpose = "main", env: NodeJS.ProcessEnv = process.env): { name: OpenRouterKeyName; label: string } | null {
  const name = openRouterKeyName(purpose, env);
  return name ? { name, label: KEY_LABELS[name] } : null;
}

type Options = { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void>; purpose?: OpenRouterKeyPurpose;
  /** Epoch ms after which no attempt or retry starts; an attempt never runs past it. */
  deadline?: number;
};

const LIST_TTL_MS = 60 * 60_000;
let listCache: { at: number; models: OpenRouterModel[] } | null = null;

const price = (value: unknown) => {
  const n = typeof value === "string" || typeof value === "number" ? Number(value) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

/** One row of OpenRouter's /models reply in our shape, or null when it has no id. */
export function parseOpenRouterModel(raw: unknown): OpenRouterModel | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as {
    id?: unknown;
    name?: unknown;
    pricing?: { prompt?: unknown; completion?: unknown };
    context_length?: unknown;
    supported_parameters?: unknown;
    created?: unknown;
    architecture?: { input_modalities?: unknown; output_modalities?: unknown };
  };
  if (typeof m.id !== "string" || !m.id) return null;
  const params = Array.isArray(m.supported_parameters) ? (m.supported_parameters as unknown[]) : [];
  return {
    id: m.id,
    name: typeof m.name === "string" ? m.name : m.id,
    promptPrice: price(m.pricing?.prompt),
    completionPrice: price(m.pricing?.completion),
    contextLength: Number(m.context_length) || 0,
    structured: params.includes("structured_outputs"),
    ...(Array.isArray(m.architecture?.input_modalities) ? { inputs: (m.architecture!.input_modalities as unknown[]).filter((x): x is string => typeof x === "string") } : {}),
    ...(Array.isArray(m.architecture?.output_modalities) ? { textOut: (m.architecture!.output_modalities as unknown[]).includes("text") } : {}),
    ...(typeof m.created === "number" ? { created: m.created } : {}),
  };
}

/**
 * OpenRouter's model list (public; no key needed). Cached for an hour unless `fresh`. Throws when it cannot be read.
 * With `sendKey`, the purpose's key is sent too (the background jobs send the background key).
 */
export async function listOpenRouterModels(options: Options & { fresh?: boolean; sendKey?: boolean } = {}): Promise<OpenRouterModel[]> {
  if (!options.fresh && listCache && Date.now() - listCache.at < LIST_TTL_MS) return listCache.models;
  const key = options.sendKey ? openRouterKey(options.purpose ?? "main", options.env ?? process.env) : null;
  const response = await (options.fetchImpl ?? fetch)(`${OPENROUTER_BASE_URL}/models`, {
    headers: { accept: "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`OpenRouter's model list answered ${response.status}.`);
  const body = (await response.json()) as { data?: unknown[] };
  const models = (body.data ?? []).map(parseOpenRouterModel).filter((m): m is OpenRouterModel => Boolean(m));
  if (!models.length) throw new Error("OpenRouter's model list was empty.");
  listCache = { at: Date.now(), models };
  return models;
}

export type OpenRouterUsage = AiUsage & { costUsd: number | null };

/** Attempts per call (the first and at most two retries) and how long one attempt may take. */
const RETRIES = 3;
export const OPENROUTER_ATTEMPT_TIMEOUT_MS = 3 * 60_000;
const RETRY_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

/**
 * Ask a model on OpenRouter for a JSON answer that matches `schema` (strict JSON schema mode, and the answer is checked
 * here too). `request.model` is an OpenRouter id such as `anthropic/claude-opus-5.5`. Never throws.
 * Anthropic models get the request's effort as `verbosity` (OpenRouter passes it on as Anthropic's effort).
 * `options.purpose` picks the key ("main" by default; background jobs pass "background").
 */
export async function runStructuredOpenRouter<T>(request: AiStructuredRequest & { model: string; title?: string }, options: Options = {}): Promise<AiStructuredResult<T> & { usage?: OpenRouterUsage }> {
  const env = options.env ?? process.env;
  const purpose = options.purpose ?? "main";
  const key = openRouterKey(purpose, env);
  if (!key) return { status: "unavailable", reason: `OpenRouter is not set up. Add ${purpose === "background" ? "OPENROUTER_API_BG_KEY (or OPENROUTER_API_KEY)" : "OPENROUTER_API_KEY"} in Railway.` };
  const keyName = openRouterKeyName(purpose, env)!;
  if (request.input.some((part) => part.type !== "text")) return { status: "failed", reason: "OpenRouter readings take text only." };

  const body = {
    model: request.model,
    max_tokens: request.maxTokens ?? 16000,
    usage: { include: true },
    messages: [
      { role: "system", content: [{ type: "text", text: request.system, cache_control: { type: "ephemeral" } }] },
      { role: "user", content: request.input.map((part) => (part.type === "text" ? part.text : "")).join("\n\n") },
    ],
    response_format: { type: "json_schema", json_schema: { name: "answers", strict: true, schema: request.schema } },
    // Only providers that honour the schema may answer.
    provider: { require_parameters: true },
    ...(request.model.startsWith("anthropic/") && request.effort ? { verbosity: request.effort } : {}),
    // Web search: OpenRouter's web plugin works with every model (Grok models search natively, X included).
    ...(request.webSearch ? { plugins: [openRouterWebPlugin(request.model, request.webSearch)] } : {}),
  };
  const wait = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const timeLeft = () => (options.deadline ? options.deadline - Date.now() : Number.POSITIVE_INFINITY);
  const sleep = (ms: number) => wait(Math.max(0, Math.min(ms, timeLeft())));
  let lastProblem = "OpenRouter did not answer.";
  for (let attempt = 0; attempt < RETRIES; attempt += 1) {
    if (timeLeft() < 10_000) {
      if (attempt === 0) lastProblem = "There was no time left to ask OpenRouter.";
      break;
    }
    let response: Response;
    try {
      response = await (options.fetchImpl ?? fetch)(`${OPENROUTER_BASE_URL}/chat/completions`, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "x-title": request.title ?? "PubCommand" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(Math.min(OPENROUTER_ATTEMPT_TIMEOUT_MS, timeLeft())),
      });
    } catch (error) {
      lastProblem = error instanceof Error && error.name === "TimeoutError" ? "OpenRouter took longer than 3 minutes to answer." : error instanceof Error ? error.message : "Network error.";
      if (attempt < RETRIES - 1) await sleep(3000 * (attempt + 1));
      continue;
    }
    if (!response.ok) {
      lastProblem = response.status === 401 || response.status === 403 ? `OpenRouter rejected the key. Check ${keyName}.` : response.status === 402 ? "The OpenRouter account is out of credit." : `OpenRouter error ${response.status}.`;
      if (RETRY_STATUS.has(response.status) && attempt < RETRIES - 1) {
        await sleep(response.status === 429 ? 20_000 : 5000 * (attempt + 1));
        continue;
      }
      return { status: "failed", reason: lastProblem };
    }
    const reply = (await response.json().catch(() => null)) as {
      error?: { message?: string };
      model?: string;
      choices?: { message?: { content?: string | null }; finish_reason?: string }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number; prompt_tokens_details?: { cached_tokens?: number } };
    } | null;
    if (!reply || reply.error) {
      lastProblem = `OpenRouter error: ${String(reply?.error?.message ?? "no reply").slice(0, 200)}`;
      if (attempt < RETRIES - 1) {
        await sleep(5000 * (attempt + 1));
        continue;
      }
      return { status: "failed", reason: lastProblem };
    }
    const usage: OpenRouterUsage = {
      model: reply.model ?? request.model,
      inputTokens: reply.usage?.prompt_tokens ?? 0,
      outputTokens: reply.usage?.completion_tokens ?? 0,
      cacheReadTokens: reply.usage?.prompt_tokens_details?.cached_tokens ?? 0,
      costUsd: typeof reply.usage?.cost === "number" ? reply.usage.cost : null,
    };
    const choice = reply.choices?.[0];
    if (choice?.finish_reason === "length") return { status: "failed", reason: "The answer ran out of room before it finished.", usage };
    let data: unknown;
    try {
      data = extractJson(choice?.message?.content ?? "");
    } catch {
      return { status: "failed", reason: "The answer was not valid JSON.", usage };
    }
    const problem = schemaProblem(data, request.schema);
    if (problem) return { status: "failed", reason: `The answer was incomplete (${problem}).`, usage };
    return { status: "ok", data: data as T, usage };
  }
  return { status: "failed", reason: lastProblem };
}
