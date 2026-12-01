import { createServer, type IncomingHttpHeaders } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { aiConfigured, inBackgroundLane, runText, streamText } from "./index";
import { aiKeyName, aiProvider, openRouterKey, providerExtras, providerModel } from "./provider";

const NAMES = ["OPENROUTER_API_KEY", "OPENROUTER_API_BG_KEY", "OPENROUTER_API_DEV_KEY", "OPENROUTER_BASE_URL", "AI_PROVIDER", "ANTHROPIC_API_KEY", "NODE_ENV"] as const;
const saved = Object.fromEntries(NAMES.map((name) => [name, process.env[name]]));
afterEach(() => {
  for (const name of NAMES) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

describe("provider choice", () => {
  it("uses OpenRouter when its key is set, Anthropic otherwise, and AI_PROVIDER wins", () => {
    expect(aiProvider({})).toBe("anthropic");
    expect(aiProvider({ OPENROUTER_API_KEY: "k" })).toBe("openrouter");
    expect(aiProvider({ OPENROUTER_API_KEY: "k", AI_PROVIDER: "anthropic" })).toBe("anthropic");
    expect(aiProvider({ AI_PROVIDER: "Bedrock" })).toBe("bedrock");
  });

  it("picks the key by lane, with the dev key outside production", () => {
    const env = { NODE_ENV: "production", OPENROUTER_API_KEY: "main", OPENROUTER_API_BG_KEY: "bg", OPENROUTER_API_DEV_KEY: "dev" };
    expect(openRouterKey("interactive", env)).toBe("main");
    expect(openRouterKey("background", env)).toBe("bg");
    expect(openRouterKey("background", { ...env, OPENROUTER_API_BG_KEY: "" })).toBe("main");
    expect(openRouterKey("interactive", { ...env, NODE_ENV: "development" })).toBe("dev");
  });

  it("maps Claude model names to OpenRouter ids and leaves other ids alone", () => {
    const env = { OPENROUTER_API_KEY: "k" };
    expect(providerModel("claude-opus-5-5", env)).toBe("anthropic/claude-opus-5.5");
    expect(providerModel("claude-sonnet-5-5", env)).toBe("anthropic/claude-sonnet-5.5");
    expect(providerModel("claude-opus-5", env)).toBe("anthropic/claude-opus-5");
    expect(providerModel("google/gemini-4-neon", env)).toBe("google/gemini-4-neon");
    expect(providerModel("claude-opus-5-5", {})).toBe("claude-opus-5-5");
  });

  it("sends Anthropic's fallback fields only to Anthropic", () => {
    expect(providerExtras({})).toMatchObject({ fallbacks: "default" });
    expect(providerExtras({ OPENROUTER_API_KEY: "k" })).toEqual({});
  });

  it("reports Bedrock as not set up", async () => {
    process.env.AI_PROVIDER = "bedrock";
    expect(aiConfigured()).toBe(false);
    await expect(runText({ system: "s", prompt: "hi" })).resolves.toMatchObject({ status: "unavailable", reason: expect.stringContaining("Bedrock") });
  });
});

describe("calls through OpenRouter", () => {
  it("uses the OpenRouter address, key and model id, and keeps the reported cost", async () => {
    const seen: { headers: IncomingHttpHeaders; body: Record<string, unknown>; url: string }[] = [];
    const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    const server = createServer((req, res) => {
      let raw = "";
      req.on("data", (chunk) => (raw += chunk));
      req.on("end", () => {
        seen.push({ headers: req.headers, body: JSON.parse(raw) as Record<string, unknown>, url: req.url ?? "" });
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write(sse("message_start", { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "anthropic/claude-opus-5.5", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } }));
        res.write(sse("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }));
        res.write(sse("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hello" } }));
        res.write(sse("content_block_stop", { type: "content_block_stop", index: 0 }));
        res.write(sse("message_delta", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 5, cost: 0.0123 } }));
        res.end(sse("message_stop", { type: "message_stop" }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      process.env.NODE_ENV = "production";
      process.env.OPENROUTER_API_KEY = "main-key";
      process.env.OPENROUTER_API_BG_KEY = "bg-key";
      process.env.OPENROUTER_BASE_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
      const result = await streamText({ system: "s", input: [{ type: "text", text: "hi" }] });
      expect(result).toMatchObject({ status: "ok", text: "Hello", usage: { model: "anthropic/claude-opus-5.5", costUsd: 0.0123 } });
      expect(seen[0]!.url).toContain("/v1/messages");
      expect(seen[0]!.headers.authorization).toBe("Bearer main-key");
      expect(seen[0]!.body.model).toBe("anthropic/claude-opus-5.5");
      expect(seen[0]!.body).not.toHaveProperty("fallbacks");

      await inBackgroundLane(async () => {
        expect(aiKeyName()).toBe("OPENROUTER_API_BG_KEY");
        await runText({ system: "s", prompt: "hi" });
      });
      expect(seen[1]!.headers.authorization).toBe("Bearer bg-key");
    } finally {
      server.close();
    }
  });
});
