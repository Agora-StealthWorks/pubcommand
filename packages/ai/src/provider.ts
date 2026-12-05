import { AsyncLocalStorage } from "node:async_hooks";
import Anthropic from "@anthropic-ai/sdk";
import { openRouterKeyName } from "./openrouter";

/**
 * Where PubCommand's AI calls go. Every feature talks the Claude Messages API through the
 * Anthropic SDK; only the address, the key and the model names change per provider.
 *
 * - "openrouter" (the default when an OpenRouter key is set): https://openrouter.ai/api.
 *   Model names become OpenRouter ids (claude-opus-5-5 → anthropic/claude-opus-5.5), and any
 *   OpenRouter id (google/…, openai/…) can be used directly.
 * - "anthropic": api.anthropic.com with ANTHROPIC_API_KEY (the old setup; the rollback).
 * - "bedrock": reserved for Amazon Bedrock. Not set up yet: calls report "unavailable".
 *
 * Set AI_PROVIDER to choose; leave it unset to use OpenRouter when its key is there, else Anthropic.
 */
export type AiProvider = "openrouter" | "anthropic" | "bedrock";

/** Which OpenRouter key a call uses: people in the app, or scheduled jobs (their own spending cap). */
export type AiLane = "interactive" | "background";

const OPENROUTER_BASE_URL = "https://openrouter.ai/api";
// On globalThis: Next.js gives instrumentation (the job runner) and the pages separate copies of this module.
const LANE = Symbol.for("pubcommand.ai.lane");
const lane: AsyncLocalStorage<AiLane> = ((globalThis as unknown as Record<symbol, AsyncLocalStorage<AiLane>>)[LANE] ??= new AsyncLocalStorage<AiLane>());

/** Runs `fn` with every AI call inside it billed to the background key (the job runner wraps each job). */
export function inBackgroundLane<T>(fn: () => Promise<T>): Promise<T> {
  return lane.run("background", fn);
}

export function currentLane(): AiLane {
  return lane.getStore() ?? "interactive";
}

export function aiProvider(env: NodeJS.ProcessEnv = process.env): AiProvider {
  const chosen = env.AI_PROVIDER?.trim().toLowerCase();
  if (chosen === "openrouter" || chosen === "anthropic" || chosen === "bedrock") return chosen;
  return openRouterKey("interactive", env) ? "openrouter" : "anthropic";
}

/**
 * The OpenRouter key for a lane, chosen by the same rule as the Promo Model's OpenRouter calls
 * (`openRouterKeyName` in ./openrouter): outside production the dev key wins; background calls use
 * the background key, or the main key when there is none. Private to the package: it only goes into
 * the client's Authorization header.
 */
export function openRouterKey(which: AiLane, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const name = openRouterKeyName(which === "background" ? "background" : "main", env);
  return name ? env[name]!.trim() : undefined;
}

/** The variable to name when the key is missing or rejected. */
export function aiKeyName(env: NodeJS.ProcessEnv = process.env): string {
  const provider = aiProvider(env);
  if (provider === "anthropic") return "ANTHROPIC_API_KEY";
  if (provider === "bedrock") return "AWS credentials for Bedrock";
  const lane = currentLane() === "background" ? "background" : "main";
  return openRouterKeyName(lane, env) ?? (lane === "background" ? "OPENROUTER_API_BG_KEY" : "OPENROUTER_API_KEY");
}

/** Null when calls can go out; otherwise the reason shown to people. */
export function aiUnavailableReason(env: NodeJS.ProcessEnv = process.env): string | null {
  const provider = aiProvider(env);
  if (provider === "bedrock") return "Amazon Bedrock is not set up yet. Set AI_PROVIDER to openrouter in Railway.";
  if (provider === "anthropic") return env.ANTHROPIC_API_KEY ? null : "The AI key is not set. Add OPENROUTER_API_KEY in Railway.";
  return openRouterKey(currentLane(), env) ? null : "The AI key is not set. Add OPENROUTER_API_KEY in Railway.";
}

const clients = new Map<string, Anthropic>();

/** The SDK client for the current provider and lane. */
export function aiClient(env: NodeJS.ProcessEnv = process.env): Anthropic {
  const provider = aiProvider(env);
  if (provider !== "openrouter") {
    let client = clients.get("anthropic");
    if (!client) clients.set("anthropic", (client = new Anthropic()));
    return client;
  }
  const key = openRouterKey(currentLane(), env) ?? "";
  const baseURL = env.OPENROUTER_BASE_URL?.trim() || OPENROUTER_BASE_URL;
  let client = clients.get(`${baseURL} ${key}`);
  if (!client) {
    client = new Anthropic({
      apiKey: null,
      authToken: key,
      baseURL,
      // A busy provider (429) or a short-lived error is retried with growing waits (the SDK honours Retry-After)
      // before anyone sees "The AI is busy".
      maxRetries: 5,
      // OpenRouter's app attribution (shows as PubCommand in its dashboard).
      defaultHeaders: { "HTTP-Referer": "https://pubcommand.app", "X-Title": "PubCommand" },
    });
    clients.set(`${baseURL} ${key}`, client);
  }
  return client;
}

/** The provider's name for a model: Claude ids become OpenRouter ids on OpenRouter. */
export function providerModel(model: string, env: NodeJS.ProcessEnv = process.env): string {
  if (aiProvider(env) !== "openrouter" || model.includes("/")) return model;
  if (!model.startsWith("claude-")) return model;
  // claude-opus-5-5 → anthropic/claude-opus-5.5; claude-opus-5 stays claude-opus-5.
  return `anthropic/${model.replace(/^(claude-[a-z]+-\d+)-(\d+)$/, "$1.$2")}`;
}

/**
 * How a structured call searches the web for `model` (already a provider id).
 * - Claude models (and every model on Anthropic): Anthropic's web search server tool.
 * - Any other model on OpenRouter: OpenRouter's web plugin (the same search the `:online` model suffix turns on).
 *   xAI (Grok) models use their native search, which also searches X.
 */
export function webSearchRequest(
  model: string,
  search: { maxUses?: number; allowedDomains?: string[] },
  env: NodeJS.ProcessEnv = process.env,
): { tools: Anthropic.Beta.BetaToolUnion[] } | { plugins: OpenRouterWebPlugin[] } {
  if (aiProvider(env) === "openrouter" && !model.startsWith("anthropic/") && !model.startsWith("claude-")) {
    return { plugins: [openRouterWebPlugin(model, search)] };
  }
  return {
    tools: [
      {
        type: "web_search_20260209",
        name: "web_search",
        max_uses: search.maxUses ?? 5,
        ...(search.allowedDomains?.length ? { allowed_domains: search.allowedDomains } : {}),
      },
    ],
  };
}

export type OpenRouterWebPlugin = { id: "web"; max_results: number; engine?: "native" | "exa"; search_prompt?: string };

/** OpenRouter's web plugin for a non-Claude model: about two results per search the caller allows, at most 10. */
export function openRouterWebPlugin(model: string, search: { maxUses?: number; allowedDomains?: string[] }): OpenRouterWebPlugin {
  const results = Math.max(3, Math.min(10, (search.maxUses ?? 5) * 2));
  return {
    id: "web",
    max_results: results,
    ...(model.startsWith("x-ai/") ? { engine: "native" as const } : {}),
    ...(search.allowedDomains?.length
      ? { search_prompt: `Search the web. Prefer results from: ${search.allowedDomains.slice(0, 20).join(", ")}. Cite every source with its URL.` }
      : {}),
  };
}

/**
 * Request fields that only one provider understands. Anthropic: its server-side fallback to
 * another model when one is overloaded. OpenRouter routes between Claude hosts by itself.
 */
export function providerExtras(env: NodeJS.ProcessEnv = process.env): { betas?: Anthropic.AnthropicBeta[]; fallbacks?: "default" } {
  return aiProvider(env) === "anthropic" ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {};
}

/**
 * Follows a stream and keeps the dollar cost OpenRouter reports in the last usage event
 * (the SDK's final message drops it). Undefined on Anthropic.
 */
export function trackCost(stream: { on(event: "streamEvent", listener: (event: Anthropic.Beta.BetaRawMessageStreamEvent) => void): unknown }): () => number | undefined {
  let cost: number | undefined;
  stream.on("streamEvent", (event) => {
    if (event.type !== "message_delta") return;
    const value = (event.usage as unknown as { cost?: unknown }).cost;
    if (typeof value === "number") cost = value;
  });
  return () => cost;
}
