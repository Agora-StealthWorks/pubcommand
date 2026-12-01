/**
 * OpenRouter (openrouter.ai): one API in front of many model makers (Anthropic, Google, OpenAI…). Used only where
 * staff compare reader models (the console's Promo Model → Playground); every other feature calls Anthropic directly
 * (`runStructured`). The key is `OPENROUTER_API_KEY`; it is sent only in the Authorization header and never logged.
 *
 * - `listOpenRouterModels()`: the public model list with prices (no key needed), cached for an hour.
 * - `runStructuredOpenRouter()`: the same request shape and result as `runStructured`, plus the reported cost.
 *   Text input only (no PDFs or images), no web search. Retries rate limits and server errors a few times.
 */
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
};

export function openRouterConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.OPENROUTER_API_KEY);
}

type Options = { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void> };

const LIST_TTL_MS = 60 * 60_000;
let listCache: { at: number; models: OpenRouterModel[] } | null = null;

const price = (value: unknown) => {
  const n = typeof value === "string" || typeof value === "number" ? Number(value) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

/** One row of OpenRouter's /models reply in our shape, or null when it has no id. */
export function parseOpenRouterModel(raw: unknown): OpenRouterModel | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as { id?: unknown; name?: unknown; pricing?: { prompt?: unknown; completion?: unknown }; context_length?: unknown; supported_parameters?: unknown };
  if (typeof m.id !== "string" || !m.id) return null;
  const params = Array.isArray(m.supported_parameters) ? (m.supported_parameters as unknown[]) : [];
  return {
    id: m.id,
    name: typeof m.name === "string" ? m.name : m.id,
    promptPrice: price(m.pricing?.prompt),
    completionPrice: price(m.pricing?.completion),
    contextLength: Number(m.context_length) || 0,
    structured: params.includes("structured_outputs"),
  };
}

/** OpenRouter's model list (public; no key). Cached for an hour unless `fresh`. Throws when it cannot be read. */
export async function listOpenRouterModels(options: Options & { fresh?: boolean } = {}): Promise<OpenRouterModel[]> {
  if (!options.fresh && listCache && Date.now() - listCache.at < LIST_TTL_MS) return listCache.models;
  const response = await (options.fetchImpl ?? fetch)(`${OPENROUTER_BASE_URL}/models`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`OpenRouter's model list answered ${response.status}.`);
  const body = (await response.json()) as { data?: unknown[] };
  const models = (body.data ?? []).map(parseOpenRouterModel).filter((m): m is OpenRouterModel => Boolean(m));
  if (!models.length) throw new Error("OpenRouter's model list was empty.");
  listCache = { at: Date.now(), models };
  return models;
}

export type OpenRouterUsage = AiUsage & { costUsd: number | null };

const RETRIES = 4;
const RETRY_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

/**
 * Ask a model on OpenRouter for a JSON answer that matches `schema` (strict JSON schema mode, and the answer is checked
 * here too). `request.model` is an OpenRouter id such as `anthropic/claude-opus-5.5`. Never throws.
 * Anthropic models get the request's effort as `verbosity` (OpenRouter passes it on as Anthropic's effort).
 */
export async function runStructuredOpenRouter<T>(request: AiStructuredRequest & { model: string; title?: string }, options: Options = {}): Promise<AiStructuredResult<T> & { usage?: OpenRouterUsage }> {
  const env = options.env ?? process.env;
  const key = env.OPENROUTER_API_KEY;
  if (!key) return { status: "unavailable", reason: "OpenRouter is not set up. Add OPENROUTER_API_KEY in Railway." };
  if (request.input.some((part) => part.type !== "text")) return { status: "failed", reason: "OpenRouter readings take text only." };
  if (request.webSearch) return { status: "failed", reason: "OpenRouter readings cannot search the web." };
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
  };
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let lastProblem = "OpenRouter did not answer.";
  for (let attempt = 0; attempt < RETRIES; attempt += 1) {
    let response: Response;
    try {
      response = await (options.fetchImpl ?? fetch)(`${OPENROUTER_BASE_URL}/chat/completions`, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "x-title": request.title ?? "PubCommand" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15 * 60_000),
      });
    } catch (error) {
      lastProblem = error instanceof Error ? error.message : "Network error.";
      await sleep(3000 * (attempt + 1));
      continue;
    }
    if (!response.ok) {
      lastProblem = response.status === 401 || response.status === 403 ? "OpenRouter rejected the key. Check OPENROUTER_API_KEY." : response.status === 402 ? "The OpenRouter account is out of credit." : `OpenRouter error ${response.status}.`;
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
