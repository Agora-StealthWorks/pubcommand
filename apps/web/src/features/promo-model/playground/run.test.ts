import { execSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx } from "@pubcommand/db";
import type { ReadingResult } from "../readers/run";
import type { FullResults, ScreeningResults } from "./score";
import { createExperiment, emptyMetrics, EXPERIMENT_KIND, listExperiments, runPlaygroundTick, type Reader } from "./run";
import { buildPlaygroundSet, findTestbedDir, type PlaygroundSet } from "./sample";

/**
 * The playground job against the database with a mocked reader (no OpenRouter call): a run is written as a
 * promo_model_experiments row, the job reads every promo through the reader, saves the answers and scores the run.
 * The mocked reader answers exactly what the production readers stored, so the run must tie the baseline.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const dir = findTestbedDir();
let set: PlaygroundSet;
const ids: string[] = [];

/** Answers the stored production answers for the promo whose copy it is given; the judge returns the group as given. */
function echoReader(calls: { model?: string; via?: string; keys: string[] }[]): Reader {
  return async (opts) => {
    const usage = { model: opts.model ?? "", inputTokens: 1000, outputTokens: 100, cacheReadTokens: 0, costUsd: 0.01 };
    calls.push({ model: opts.model, via: opts.via, keys: Object.keys(opts.input as object) });
    if (opts.part === "h2h") {
      const items = (opts.input as { items: { label: string }[] }).items;
      return { status: "ok", answers: { group: items.map((i) => i.label), ranking: items.map((i) => i.label), confidence: 3, why_top: "", why_bottom: "" }, usage, rubricVersion: "h2h-v1", readerModel: opts.model!, run: opts.run, copyHash: "x", inputNotes: {} } as ReadingResult;
    }
    const copy = (opts.input as { copy: string }).copy;
    const promo = set.promos.find((p) => p.clean === copy)!;
    const answers = promo.base[opts.part as "r1" | "r2" | "opening"][0]!;
    return { status: "ok", answers, usage, rubricVersion: "x", readerModel: opts.model!, run: opts.run, copyHash: "x", inputNotes: {} } as ReadingResult;
  };
}

describe.skipIf(!dir)("promo-model.playground job", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    set = await buildPlaygroundSet(dir, { production: false });
    // Earlier runs left queued by other tests must not be claimed first.
    await platformTx((tx) => tx.$executeRaw`UPDATE promo_model_experiments SET metrics = jsonb_set(metrics, '{status}', '"stopped"') WHERE config->>'kind' = ${EXPERIMENT_KIND} AND metrics->>'status' IN ('queued', 'running')`);
  });
  afterAll(async () => {
    await platformTx((tx) => tx.promoModelExperiment.deleteMany({ where: { id: { in: ids } } }));
  });

  it("writes the experiment row, reads through the blind pipeline via OpenRouter, and scores a screening", async () => {
    const keys = set.promos.slice(0, 12).map((p) => p.key);
    const id = await createExperiment({
      hypothesis: "Gemini answers like production",
      actorId: null,
      config: { stage: "screening", models: { r1: "google/gemini-4-carbon", r2: "stored", opening: "stored", h2h: "stored" }, sample: { n: 12, seed: 1, keys, pool: set.promos.length }, groups: [], runsPerPromo: 2, estimateUsd: 1.5, capUsd: 50, modelVersion: "v1" },
    });
    ids.push(id);
    const row = await platformTx((tx) => tx.promoModelExperiment.findUnique({ where: { id } }));
    expect(row).toMatchObject({ hypothesis: "Gemini answers like production", n: 0 });
    expect(row!.config).toMatchObject({ kind: EXPERIMENT_KIND, stage: "screening", capUsd: 50 });
    expect(row!.metrics).toMatchObject({ status: "queued", costUsd: 0 });
    expect(row!.triedCount).toBeGreaterThanOrEqual(1);

    const calls: { model?: string; via?: string; keys: string[] }[] = [];
    const out = await runPlaygroundTick({ deadline: Date.now() + 60_000, reader: echoReader(calls), set, minGapMs: 0 });
    expect(out).toMatchObject({ experimentId: id, status: "done", callsMade: 24 });
    expect(calls.every((c) => c.via === "openrouter" && c.model === "google/gemini-4-carbon")).toBe(true);
    // The reader input carries only the copy: no key, code, product or result.
    expect(new Set(calls.flatMap((c) => c.keys))).toEqual(new Set(["copy"]));
    const [saved] = (await listExperiments()).filter((e) => e.id === id);
    expect(saved!.metrics.costUsd).toBeCloseTo(0.24, 6);
    expect(saved!.metrics.latencies).toHaveLength(24);
    const r = saved!.metrics.results as ScreeningResults;
    expect(r.stage).toBe("screening");
    expect(r.agreement.r1).toEqual({ meanCorrelation: 1, exactMatch: 1 });
    expect(r.selfAgreement.r1).toBe(1);
    expect(r).not.toHaveProperty("experiment");
  });

  it("runs the full five-period test and ties the baseline when the answers are the same", { timeout: 120_000 }, async () => {
    const keys = set.promos.map((p) => p.key);
    const id = await createExperiment({
      hypothesis: "Production readers again",
      actorId: null,
      config: { stage: "full", models: { r1: "stored", r2: "stored", opening: "anthropic/claude-opus-5.5", h2h: "anthropic/claude-opus-5.5" }, sample: { n: keys.length, seed: 1, keys, pool: keys.length }, groups: set.groups.map((g) => g.id), runsPerPromo: 1, estimateUsd: 5, capUsd: 50, modelVersion: "v1" },
    });
    ids.push(id);
    // The judge returns each group in its stored ranking order, so the head-to-head part matches the stored one.
    const calls: { model?: string; via?: string; keys: string[] }[] = [];
    const echo = echoReader(calls);
    const reader: Reader = async (opts) => {
      if (opts.part !== "h2h") return echo(opts);
      const items = (opts.input as { items: { label: string }[] }).items;
      const group = set.groups.find((g) => g.members.length === items.length && g.members.every((m) => items.some((i) => i.label === m)))!;
      const res = (await echo(opts)) as Extract<ReadingResult, { status: "ok" }>;
      return { ...res, answers: { ...(res.answers as object), ranking: group.ranking } } as ReadingResult;
    };
    const out = await runPlaygroundTick({ deadline: Date.now() + 60_000, reader, set, minGapMs: 0, trees: 30 });
    expect(out.status).toBe("done");
    const [saved] = (await listExperiments()).filter((e) => e.id === id);
    const r = saved!.metrics.results as FullResults;
    expect(r.stage).toBe("full");
    expect(r.n).toBe(158);
    expect(r.experiment.testSizes).toEqual([87, 69, 58, 47, 33]);
    expect(r.delta.final).toEqual({ delta: 0, noise: true });
    expect(r.winner).toBe(false);
    expect(saved!.n).toBe(158);
  });

  it("does nothing when no run is queued, and stops at the cap", async () => {
    expect(await runPlaygroundTick({ deadline: Date.now() + 1000, set })).toEqual({ experimentId: null, callsMade: 0 });
    const keys = set.promos.slice(0, 12).map((p) => p.key);
    const id = await createExperiment({
      hypothesis: "cap",
      actorId: null,
      config: { stage: "screening", models: { r1: "google/gemini-4-carbon", r2: "stored", opening: "stored", h2h: "stored" }, sample: { n: 12, seed: 1, keys, pool: 158 }, groups: [], runsPerPromo: 1, estimateUsd: 0.05, capUsd: 0.05, modelVersion: "v1" },
    });
    ids.push(id);
    const out = await runPlaygroundTick({ deadline: Date.now() + 60_000, reader: echoReader([]), set, minGapMs: 0 });
    expect(out.status).toBe("failed"); // 5 readings at $0.01 hit the cap; 5 promos are too few to score
    expect(out.callsMade).toBeLessThan(12);
    const [saved] = (await listExperiments()).filter((e) => e.id === id);
    expect(saved!.metrics.error).toContain("cap");
    expect(emptyMetrics().status).toBe("queued");
  });
});
