import { describe, expect, it } from "vitest";
import { listOpenRouterModels, OPENROUTER_ATTEMPT_TIMEOUT_MS, openRouterConfigured, openRouterKeyName, parseOpenRouterModel, runStructuredOpenRouter } from "./openrouter";

const schema = { type: "object", additionalProperties: false, required: ["score"], properties: { score: { type: "integer" } } };
const request = { system: "Rate it.", input: [{ type: "text" as const, text: "<promo>Hi</promo>" }], schema, effort: "medium" as const, maxTokens: 500 };
const reply = (content: string) =>
  new Response(JSON.stringify({ model: "anthropic/claude-opus-5.5", choices: [{ message: { content }, finish_reason: "stop" }], usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.0012 } }), { status: 200 });

describe("parseOpenRouterModel", () => {
  it("reads id, prices per token, context and structured output support", () => {
    expect(
      parseOpenRouterModel({ id: "google/gemini-4-carbon", name: "Gemini", pricing: { prompt: "0.000004", completion: "0.00002" }, context_length: 1048576, supported_parameters: ["structured_outputs"] }),
    ).toEqual({ id: "google/gemini-4-carbon", name: "Gemini", promptPrice: 0.000004, completionPrice: 0.00002, contextLength: 1048576, structured: true });
    expect(parseOpenRouterModel({ name: "no id" })).toBeNull();
  });

  it("lists models from the public endpoint", async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ data: [{ id: "a/b", pricing: { prompt: "1e-6", completion: "2e-6" } }] }), { status: 200 })) as unknown as typeof fetch;
    const models = await listOpenRouterModels({ fetchImpl, fresh: true });
    expect(models.map((m) => m.id)).toEqual(["a/b"]);
  });
});

describe("runStructuredOpenRouter", () => {
  it("is unavailable without a key", async () => {
    expect((await runStructuredOpenRouter({ ...request, model: "a/b" }, { env: {} })).status).toBe("unavailable");
  });

  it("sends the schema strictly, the effort to Anthropic models, and returns the answer with its cost", async () => {
    let sent: { url: string; init: RequestInit } | null = null;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      sent = { url, init };
      return reply('{"score": 3}');
    }) as unknown as typeof fetch;
    const result = await runStructuredOpenRouter<{ score: number }>({ ...request, model: "anthropic/claude-opus-5.5" }, { env: { OPENROUTER_API_KEY: "k" }, fetchImpl });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.data.score).toBe(3);
    expect(result.usage).toMatchObject({ inputTokens: 100, outputTokens: 20, costUsd: 0.0012 });
    const body = JSON.parse(String(sent!.init.body));
    expect(sent!.url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(body.response_format.json_schema).toMatchObject({ strict: true, schema });
    expect(body.verbosity).toBe("medium");
    expect(body).not.toHaveProperty("temperature");
    expect((sent!.init.headers as Record<string, string>).authorization).toBe("Bearer k");
  });

  it("retries a rate limit and rejects an answer that does not match the schema", async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return calls === 1 ? new Response("{}", { status: 429 }) : reply('{"score": "high"}');
    }) as unknown as typeof fetch;
    const result = await runStructuredOpenRouter({ ...request, model: "google/gemini-4-carbon" }, { env: { OPENROUTER_API_KEY: "k" }, fetchImpl, sleep: async () => undefined });
    expect(calls).toBe(2);
    expect(result.status).toBe("failed");
  });
});

describe("which OpenRouter key is used", () => {
  const all = { OPENROUTER_API_KEY: "main", OPENROUTER_API_BG_KEY: "bg", OPENROUTER_API_DEV_KEY: "dev" };

  it("in production: the purpose's key, else the main key; never the dev key", () => {
    const prod = { ...all, NODE_ENV: "production" };
    expect(openRouterKeyName("main", prod)).toBe("OPENROUTER_API_KEY");
    expect(openRouterKeyName("background", prod)).toBe("OPENROUTER_API_BG_KEY");
    expect(openRouterKeyName("background", { NODE_ENV: "production", OPENROUTER_API_KEY: "main" })).toBe("OPENROUTER_API_KEY");
    expect(openRouterKeyName("main", { NODE_ENV: "production", OPENROUTER_API_BG_KEY: "bg", OPENROUTER_API_DEV_KEY: "dev" })).toBeNull();
  });

  it("outside production: the dev key first, else the purpose's key, else the main key", () => {
    for (const NODE_ENV of ["development", "test", undefined]) {
      expect(openRouterKeyName("main", { ...all, NODE_ENV })).toBe("OPENROUTER_API_DEV_KEY");
      expect(openRouterKeyName("background", { ...all, NODE_ENV })).toBe("OPENROUTER_API_DEV_KEY");
    }
    expect(openRouterKeyName("background", { NODE_ENV: "development", OPENROUTER_API_BG_KEY: "bg", OPENROUTER_API_KEY: "main" })).toBe("OPENROUTER_API_BG_KEY");
    expect(openRouterKeyName("background", { NODE_ENV: "development", OPENROUTER_API_KEY: "main" })).toBe("OPENROUTER_API_KEY");
    expect(openRouterKeyName("main", { NODE_ENV: "development", OPENROUTER_API_BG_KEY: "bg" })).toBeNull();
    expect(openRouterKeyName("main", { NODE_ENV: "development", OPENROUTER_API_KEY: "  " })).toBeNull();
  });

  it("reports the name and a label, never the value", () => {
    const info = openRouterConfigured("background", { ...all, NODE_ENV: "production" });
    expect(info).toEqual({ name: "OPENROUTER_API_BG_KEY", label: "background key" });
    expect(JSON.stringify(info)).not.toContain('"bg"');
    expect(openRouterConfigured("main", { NODE_ENV: "production" })).toBeNull();
  });

  it("sends the background key for background calls, and the main key by default", async () => {
    const seen: string[] = [];
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      seen.push((init.headers as Record<string, string>).authorization ?? "");
      return reply('{"score": 3}');
    }) as unknown as typeof fetch;
    const env = { ...all, NODE_ENV: "production" };
    await runStructuredOpenRouter({ ...request, model: "a/b" }, { env, fetchImpl, purpose: "background" });
    await runStructuredOpenRouter({ ...request, model: "a/b" }, { env, fetchImpl });
    const listFetch = (async (_url: string, init: RequestInit) => {
      seen.push((init.headers as Record<string, string>).authorization ?? "none");
      return new Response(JSON.stringify({ data: [{ id: "a/b" }] }), { status: 200 });
    }) as unknown as typeof fetch;
    await listOpenRouterModels({ env, fetchImpl: listFetch, fresh: true, sendKey: true, purpose: "background" });
    await listOpenRouterModels({ env, fetchImpl: listFetch, fresh: true });
    expect(seen).toEqual(["Bearer bg", "Bearer main", "Bearer bg", "none"]);
  });

  it("gives up after three attempts, each limited to 3 minutes", async () => {
    let calls = 0;
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      calls += 1;
      expect(init.signal).toBeDefined();
      return new Response("{}", { status: 503 });
    }) as unknown as typeof fetch;
    const result = await runStructuredOpenRouter({ ...request, model: "a/b" }, { env: { OPENROUTER_API_KEY: "k" }, fetchImpl, sleep: async () => undefined });
    expect(calls).toBe(3);
    expect(result.status).toBe("failed");
    expect(OPENROUTER_ATTEMPT_TIMEOUT_MS).toBe(180_000);
  });
});
