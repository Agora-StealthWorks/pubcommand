import { describe, expect, it } from "vitest";
import { listOpenRouterModels, parseOpenRouterModel, runStructuredOpenRouter } from "./openrouter";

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
