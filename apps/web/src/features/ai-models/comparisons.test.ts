import { randomUUID } from "node:crypto";
import { platformTx } from "@pubcommand/db";
import { afterAll, describe, expect, it } from "vitest";
import { loadComparisons } from "./data";

/** Compare models: runs are grouped per comparison and per picked model (database). */
describe("AI Models comparisons (database)", () => {
  const feature = `test.compare-${randomUUID().slice(0, 8)}`;
  const base = { feature, kind: "text", provider: "openrouter", lane: "interactive", latencyMs: 1000 };

  afterAll(async () => {
    await platformTx((tx) => tx.aiCall.deleteMany({ where: { feature } }));
  });

  it("groups by the picked model even when the provider reports another id or a run fails, newest comparison first", async () => {
    const [r1, r2] = [randomUUID(), randomUUID()];
    const [older, newer] = [randomUUID(), randomUUID()];
    await platformTx(async (tx) => {
      await tx.aiCall.create({ data: { ...base, id: r1, requestedModel: "claude-opus-5-5", model: "anthropic/claude-opus-5.5", status: "ok", preview: "first", output: "A", createdAt: new Date(Date.now() - 60_000) } });
      await tx.aiCall.create({ data: { ...base, id: r2, requestedModel: "claude-opus-5-5", model: "anthropic/claude-opus-5.5", status: "ok", preview: "second", output: "B", createdAt: new Date(Date.now() - 50_000) } });
      const run = (benchId: string, replayOfId: string, requestedModel: string, model: string, status: string, at: number) =>
        tx.aiCall.create({ data: { ...base, testRun: true, benchId, replayOfId, requestedModel, model, status, costUsd: status === "ok" ? 0.01 : null, output: status === "ok" ? "x" : null, createdAt: new Date(Date.now() - at) } });
      await run(older, r1, "claude-sonnet-5-5", "anthropic/claude-sonnet-5.5", "ok", 40_000);
      await run(newer, r1, "google/gemini-4-neon", "google/gemini-4-neon-20261101", "ok", 30_000);
      await run(newer, r2, "google/gemini-4-neon", "google/gemini-4-neon", "failed", 29_000);
      await run(newer, r1, "claude-sonnet-5-5", "anthropic/claude-sonnet-5.5", "ok", 28_000);
    });
    const comparisons = await loadComparisons(feature);
    expect(comparisons.map((c) => c.benchId)).toEqual([newer, older]);
    const latest = comparisons[0]!;
    expect(latest.requests.map((r) => r.preview)).toEqual(["first", "second"]);
    expect(latest.models.map((m) => m.model).sort()).toEqual(["claude-sonnet-5-5", "google/gemini-4-neon"]);
    const gemini = latest.models.find((m) => m.model === "google/gemini-4-neon")!;
    expect([...gemini.runs.values()].map((r) => r.status).sort()).toEqual(["failed", "ok"]);
    expect(await loadComparisons(feature, 1)).toHaveLength(1);
  });
});
