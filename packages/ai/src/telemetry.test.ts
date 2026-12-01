import { createServer } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { capRequest, chooseModel, REQUEST_MAX } from "./telemetry";
import { replayAiCall, replayable, runStructured, runText, setAiCallRecorder, setAiModelChooser, streamText, withAiFeature, withAiTestRun, type AiCallRecord } from "./index";

const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

async function withServer(text: string, fn: (models: string[]) => Promise<void>) {
  const models: string[] = [];
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const model = (JSON.parse(raw) as { model: string }).model;
      models.push(model);
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(sse("message_start", { type: "message_start", message: { id: "m", type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 12, output_tokens: 1 } } }));
      res.write(sse("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }));
      res.write(sse("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } }));
      res.write(sse("content_block_stop", { type: "content_block_stop", index: 0 }));
      res.write(sse("message_delta", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 7, cost: 0.002 } }));
      res.end(sse("message_stop", { type: "message_stop" }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  process.env.OPENROUTER_API_KEY = "k";
  process.env.OPENROUTER_BASE_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    await fn(models);
  } finally {
    server.close();
  }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 5));

afterEach(() => {
  setAiCallRecorder(null);
  setAiModelChooser(null);
});

describe("AI call telemetry", () => {
  it("records each call with its feature, model, tokens, cost and a replayable request", async () => {
    const records: AiCallRecord[] = [];
    setAiCallRecorder((r) => void records.push(r));
    await withServer("Hello", async () => {
      await runText({ system: "s", prompt: "hi", feature: "calendar.draft" });
      await withAiFeature("promos.analyze", () => streamText({ system: "s", input: [{ type: "text", text: "copy" }, { type: "pdf", base64: "aGVsbG8=" }] }));
      await streamText({ system: "s", input: [{ type: "text", text: "x" }] });
    });
    await flush();
    expect(records.map((r) => r.feature)).toEqual(["calendar.draft", "promos.analyze", "other"]);
    expect(records[0]).toMatchObject({ kind: "text", status: "ok", model: "anthropic/claude-opus-5.5", inputTokens: 12, outputTokens: 7, costUsd: 0.002, output: "Hello", testRun: false, overridden: false });
    expect(records[0]!.latencyMs).toBeGreaterThanOrEqual(0);
    expect(replayable(records[0]!.request)).toBe(true);
    // A PDF is kept as a placeholder, so that request cannot be re-run.
    expect(records[1]!.request).toMatchObject({ kind: "stream", input: [{ type: "text", text: "copy" }, { type: "file", kind: "pdf", bytes: 6 }] });
    expect(replayable(records[1]!.request)).toBe(false);
  });

  it("uses an admin's model for the feature, except in test-bench runs", async () => {
    const records: AiCallRecord[] = [];
    setAiCallRecorder((r) => void records.push(r));
    setAiModelChooser((feature) => (feature === "brain.ask" ? "claude-sonnet-5-5" : undefined));
    await withServer('{"answer":"yes"}', async (models) => {
      const schema = { type: "object", properties: { answer: { type: "string" } }, required: ["answer"], additionalProperties: false };
      const result = await runStructured<{ answer: string }>({ system: "s", input: [{ type: "text", text: "q" }], schema, feature: "brain.ask" });
      expect(result).toMatchObject({ status: "ok", data: { answer: "yes" } });
      await runText({ system: "s", prompt: "hi", feature: "calendar.draft" });
      await withAiTestRun("brain.ask", () => runText({ system: "s", prompt: "hi", model: "google/gemini-4-hydrogen" }));
      expect(models).toEqual(["anthropic/claude-sonnet-5.5", "anthropic/claude-opus-5.5", "google/gemini-4-hydrogen"]);
    });
    await flush();
    expect(records[0]).toMatchObject({ feature: "brain.ask", requestedModel: "claude-opus-5-5", overridden: true, output: '{"answer":"yes"}' });
    expect(records[2]).toMatchObject({ feature: "brain.ask", testRun: true, overridden: false });
  });

  it("never lets a broken recorder or chooser break a call", async () => {
    setAiCallRecorder(() => {
      throw new Error("db down");
    });
    setAiModelChooser(() => {
      throw new Error("cache broken");
    });
    await withServer("Hi", async () => {
      await expect(runText({ system: "s", prompt: "hi" })).resolves.toMatchObject({ status: "ok", text: "Hi" });
    });
  });

  it("re-sends a recorded request to another model as a test run", async () => {
    const records: AiCallRecord[] = [];
    setAiCallRecorder((r) => void records.push(r));
    setAiModelChooser(() => "claude-haiku-5-5");
    await withServer("Again", async (models) => {
      await runText({ system: "s", prompt: "hi", feature: "calendar.draft" });
      await flush();
      const original = records[0]!;
      const replay = await replayAiCall(original.feature, original.request, "openai/gpt-6", "call-1");
      expect(replay).toMatchObject({ model: "openai/gpt-6", status: "ok", text: "Again", usage: { costUsd: 0.002 } });
      const blocked = await replayAiCall("x", { kind: "stream", system: "s", input: [{ type: "file", kind: "pdf", bytes: 9 }] }, "m");
      expect(blocked.status).toBe("failed");
      expect(models).toEqual(["anthropic/claude-haiku-5.5", "openai/gpt-6"]);
    });
    await flush();
    expect(records[1]).toMatchObject({ feature: "calendar.draft", testRun: true, replayOf: "call-1", model: "openai/gpt-6" });
  });

  it("cuts a very large request copy to fit and marks it not re-sendable", () => {
    const history = Array.from({ length: 40 }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as "user" | "assistant", content: "x".repeat(30_000) }));
    const capped = capRequest({ kind: "chat", system: "s".repeat(50_000), history, input: [{ type: "text", text: "q" }], tools: [] });
    expect(JSON.stringify(capped).length).toBeLessThan(REQUEST_MAX);
    expect(capped).toMatchObject({ clipped: true, kind: "chat" });
    expect(replayable(capped)).toBe(false);
    const small = { kind: "text" as const, system: "s", prompt: "hi" };
    expect(capRequest(small)).toBe(small);
  });

  it("falls back to the code's model when an admin's model fails, and ignores vendor models off OpenRouter", async () => {
    const records: AiCallRecord[] = [];
    setAiCallRecorder((r) => void records.push(r));
    setAiModelChooser(() => "broken/model");
    const models: string[] = [];
    const server = createServer((req, res) => {
      let raw = "";
      req.on("data", (chunk) => (raw += chunk));
      req.on("end", () => {
        const model = (JSON.parse(raw) as { model: string }).model;
        models.push(model);
        if (model === "broken/model") {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "no such model" } }));
          return;
        }
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write(sse("message_start", { type: "message_start", message: { id: "m", type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }));
        res.write(sse("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }));
        res.write(sse("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Saved" } }));
        res.write(sse("content_block_stop", { type: "content_block_stop", index: 0 }));
        res.write(sse("message_delta", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } }));
        res.end(sse("message_stop", { type: "message_stop" }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    process.env.OPENROUTER_API_KEY = "k";
    process.env.OPENROUTER_BASE_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    try {
      await expect(streamText({ system: "s", input: [{ type: "text", text: "x" }], feature: "promos.analyze" })).resolves.toMatchObject({ status: "ok", text: "Saved" });
      expect(models).toEqual(["broken/model", "anthropic/claude-opus-5.5"]);
      await flush();
      expect(records.map((r) => [r.status, r.overridden])).toEqual([["failed", true], ["ok", false]]);
      process.env.AI_PROVIDER = "anthropic";
      process.env.ANTHROPIC_API_KEY = "a";
      expect(chooseModel("x", undefined, "claude-opus-5-5")).toMatchObject({ model: "claude-opus-5-5", overridden: false });
    } finally {
      delete process.env.AI_PROVIDER;
      delete process.env.ANTHROPIC_API_KEY;
      server.close();
    }
  });
});
