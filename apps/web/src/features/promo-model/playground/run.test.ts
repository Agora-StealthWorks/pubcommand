import { execSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx } from "@pubcommand/db";
import type { ReadingResult } from "../readers/run";
import { trainingPullRanks, type FullResults, type ScreeningResults } from "./score";
import { monthToDate } from "./budget";
import { claimExperiment, createExperiment, emptyMetrics, EXPERIMENT_KIND, listExperiments, PlaygroundBudgetError, realResultsFor, runPlaygroundTick, withRealResults, type Reader, type scoreExperiment } from "./run";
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
      config: { stage: "screening", models: { r1: "google/gemini-4-carbon", r2: "stored", opening: "stored", h2h: "stored" }, sample: { n: 12, seed: 1, keys, pool: set.promos.length }, groups: [], runsPerPromo: 2, estimateUsd: 1.5, capUsd: 50, modelVersion: "v1", prices: {} },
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
    // No promo has a current same-list pull in this database yet: the rough check has no promos.
    expect(r.realResults?.n ?? 0).toBe(0);

    // "Matches real results" from the stored answers (no new reading): with current pulls for the sample, every promo
    // counts, and the echoed answers equal the stored ones, so the run ties the yardstick. Under 15 promos: greyed out.
    const ranks = await trainingPullRanks();
    const sample = set.promos.filter((p) => keys.includes(p.key));
    await platformTx((tx) =>
      tx.promoPull.createMany({
        data: sample.map((p) => ({ codeKey: p.codeKey, creativeCode: p.key, bucket: p.bucket === "be" ? "back_end" : "front_end", pull: 0, pullRank: ranks.get(p.key)!, lists: 1, firstSale: new Date("2025-01-01"), windowEnd: new Date("2025-01-31"), kind: "current", source: "testbed" })),
      }),
    );
    try {
      const real = await realResultsFor(saved!.config, saved!.metrics, set);
      expect(real).toMatchObject({ n: 12, enough: false });
      expect(real!.experiment).toEqual(real!.yardstick);
      expect(real!.experiment.r).not.toBeNull();
      // Older runs without the number get it on page load (in memory; nothing is saved).
      const older = { ...saved!, metrics: { ...saved!.metrics, results: { ...r, realResults: undefined } } };
      const [filled] = await withRealResults([older], set);
      expect((filled!.metrics.results as ScreeningResults).realResults).toEqual(real);
      const [stored] = (await listExperiments()).filter((e) => e.id === id);
      expect((stored!.metrics.results as ScreeningResults).realResults?.n ?? 0).toBe(0);
    } finally {
      await platformTx((tx) => tx.promoPull.deleteMany({ where: { codeKey: { in: sample.map((p) => p.codeKey) }, kind: "current", source: "testbed" } }));
    }
  });

  it("runs the full five-period test and ties the baseline when the answers are the same", { timeout: 120_000 }, async () => {
    const keys = set.promos.map((p) => p.key);
    const id = await createExperiment({
      hypothesis: "Production readers again",
      actorId: null,
      config: { stage: "full", models: { r1: "stored", r2: "stored", opening: "anthropic/claude-opus-5.5", h2h: "anthropic/claude-opus-5.5" }, sample: { n: keys.length, seed: 1, keys, pool: keys.length }, groups: set.groups.map((g) => g.id), runsPerPromo: 1, estimateUsd: 5, capUsd: 50, modelVersion: "v1", prices: {} },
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
      config: { stage: "screening", models: { r1: "google/gemini-4-carbon", r2: "stored", opening: "stored", h2h: "stored" }, sample: { n: 12, seed: 1, keys, pool: 158 }, groups: [], runsPerPromo: 1, estimateUsd: 0.05, capUsd: 0.05, modelVersion: "v1", prices: {} },
    });
    ids.push(id);
    const out = await runPlaygroundTick({ deadline: Date.now() + 60_000, reader: echoReader([]), set, minGapMs: 0 });
    expect(out.status).toBe("capped"); // readings at $0.01 hit the cap; too few promos to score
    expect(out.callsMade).toBeLessThan(12);
    const [saved] = (await listExperiments()).filter((e) => e.id === id);
    expect(saved!.metrics.error).toContain("cap");
    expect(emptyMetrics().status).toBe("queued");
  });

  const screening = (keys: string[], extra: Record<string, unknown> = {}) => ({
    stage: "screening" as const,
    models: { r1: "google/gemini-4-carbon", r2: "stored", opening: "stored", h2h: "stored" },
    sample: { n: keys.length, seed: 1, keys, pool: 158 },
    groups: [],
    runsPerPromo: 1,
    estimateUsd: 0.1,
    capUsd: 50,
    modelVersion: "v1",
    prices: {},
    ...extra,
  });
  const callIds = (calls: { keys: string[] }[]) => calls.length;

  it("two ticks at once: only one works the run, and no reading is asked twice", async () => {
    const keys = set.promos.slice(20, 32).map((p) => p.key);
    const id = await createExperiment({ hypothesis: "two ticks", actorId: null, config: screening(keys) });
    ids.push(id);
    const asked: string[] = [];
    const echo = echoReader([]);
    const reader: Reader = async (opts) => {
      asked.push(`${(opts.input as { copy: string }).copy.slice(0, 40)}|${opts.run}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      return echo(opts);
    };
    const [a, b] = await Promise.all([
      runPlaygroundTick({ deadline: Date.now() + 60_000, reader, set, minGapMs: 0 }),
      runPlaygroundTick({ deadline: Date.now() + 60_000, reader, set, minGapMs: 0 }),
    ]);
    expect([a.experimentId, b.experimentId].filter(Boolean)).toEqual([id]);
    expect(asked).toHaveLength(12);
    expect(new Set(asked).size).toBe(12);
    const [saved] = (await listExperiments()).filter((e) => e.id === id);
    expect(saved!.metrics.status).toBe("done");
    expect(saved!.metrics.costUsd).toBeCloseTo(0.12, 6);
    expect(saved!.metrics.leaseUntil).toBeUndefined();
  });

  it("a tick whose lease expired and was taken over stops without saving, and starts no more readings", async () => {
    const keys = set.promos.slice(40, 52).map((p) => p.key);
    const id = await createExperiment({ hypothesis: "lease", actorId: null, config: screening(keys) });
    ids.push(id);
    const echo = echoReader([]);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let firstStarted!: () => void;
    const started = new Promise<void>((resolve) => (firstStarted = resolve));
    const askedByA: string[] = [];
    // Tick A: its readings hang until the test lets them go (as if OpenRouter stalled).
    const readerA: Reader = async (opts) => {
      askedByA.push((opts.input as { copy: string }).copy.slice(0, 40));
      firstStarted();
      await gate;
      return echo(opts);
    };
    const tickA = runPlaygroundTick({ deadline: Date.now() + 60_000, reader: readerA, set, minGapMs: 0 });
    await started;
    // Expire A's lease (as if A had hung past it); tick B claims the run and finishes it.
    await platformTx((tx) => tx.$executeRaw`UPDATE promo_model_experiments SET metrics = jsonb_set(metrics, '{leaseUntil}', '"2000-01-01T00:00:00.000Z"') WHERE id = ${id}::uuid`);
    const askedByB: string[] = [];
    const readerB: Reader = async (opts) => {
      askedByB.push((opts.input as { copy: string }).copy.slice(0, 40));
      return echo(opts);
    };
    const b = await runPlaygroundTick({ deadline: Date.now() + 60_000, reader: readerB, set, minGapMs: 0 });
    expect(b).toMatchObject({ experimentId: id, status: "done" });
    const before = (await listExperiments()).find((e) => e.id === id)!;
    release();
    const a = await tickA;
    expect(a.lostLease).toBe(true);
    const after = (await listExperiments()).find((e) => e.id === id)!;
    // A's late save was refused: B's finished record is untouched (no double-counted cost, still done).
    expect(after.metrics).toEqual(before.metrics);
    expect(after.metrics.status).toBe("done");
    // A started at most the readings it had in flight when it lost the lease (up to 4 at once), never more.
    expect(askedByA.length).toBeLessThanOrEqual(4);
    expect(askedByB.length + askedByA.length).toBeLessThanOrEqual(12 + 4);
  });

  it("a reading saved before a tick failed is never asked again; three failing ticks fail the run", async () => {
    const keys = set.promos.slice(60, 72).map((p) => p.key);
    const id = await createExperiment({ hypothesis: "throwing scorer", actorId: null, config: screening(keys) });
    ids.push(id);
    const calls: { keys: string[] }[] = [];
    const reader = echoReader(calls as never);
    const score = (async () => {
      throw new Error("scoring broke");
    }) as unknown as typeof scoreExperiment;
    for (let tick = 1; tick <= 3; tick += 1) {
      const out = await runPlaygroundTick({ deadline: Date.now() + 60_000, reader, set, minGapMs: 0, score });
      expect(out.experimentId).toBe(id);
      const [saved] = (await listExperiments()).filter((e) => e.id === id);
      expect(saved!.metrics.failedTicks).toBe(tick);
      expect(saved!.metrics.calls.done).toBe(12);
      expect(saved!.metrics.leaseUntil).toBeUndefined();
      if (tick < 3) expect(saved!.metrics.status).toBe("running");
      else {
        expect(saved!.metrics.status).toBe("failed");
        expect(saved!.metrics.error).toContain("hit an error 3 times");
        expect(saved!.metrics.error).toContain("scoring broke");
      }
    }
    // Only the first tick read; the later ones went straight to scoring.
    expect(callIds(calls)).toBe(12);
    expect((await listExperiments()).find((e) => e.id === id)!.metrics.costUsd).toBeCloseTo(0.12, 6);
    expect(await runPlaygroundTick({ deadline: Date.now() + 1000, set, reader, score })).toEqual({ experimentId: null, callsMade: 0 });
  });

  it("prices a reply with no cost from its tokens and stops as capped before going over", async () => {
    const keys = set.promos.slice(80, 92).map((p) => p.key);
    const price = { prompt: 1e-6, completion: 1e-5 };
    const id = await createExperiment({ hypothesis: "no cost", actorId: null, config: screening(keys, { capUsd: 0.2, prices: { "google/gemini-4-carbon": price } }) });
    ids.push(id);
    const echo = echoReader([]);
    let made = 0;
    // OpenRouter sent no cost: 10,000 tokens in and 1,000 out = $0.02 at the saved prices.
    const reader: Reader = async (opts) => {
      made += 1;
      const r = (await echo(opts)) as Extract<ReadingResult, { status: "ok" }>;
      return { ...r, usage: { ...r.usage, inputTokens: 10_000, outputTokens: 1_000, costUsd: null } } as unknown as ReadingResult;
    };
    const out = await runPlaygroundTick({ deadline: Date.now() + 60_000, reader, set, minGapMs: 0 });
    expect(out.status).toBe("capped");
    const [saved] = (await listExperiments()).filter((e) => e.id === id);
    expect(saved!.metrics.costUsd).toBeCloseTo(made * 0.02, 6);
    expect(saved!.metrics.costUsd).toBeGreaterThan(0);
    // Each reading reserves its estimate (about $0.04: ~25k input tokens + 1,500 output) before it starts, so the
    // actual spend never passes the cap even with four readings in flight.
    expect(saved!.metrics.costUsd).toBeLessThanOrEqual(0.2);
    expect(made).toBeLessThan(12);
    expect(saved!.metrics.error).toContain("cap");
  });

  it("two quick submits cannot both pass the monthly budget", async () => {
    const spent = await monthToDate();
    const budget = spent + 30;
    const keys = set.promos.slice(0, 12).map((p) => p.key);
    const submit = () => createExperiment({ hypothesis: "budget race", actorId: null, config: screening(keys, { estimateUsd: 20 }), monthlyBudgetUsd: budget });
    const results = await Promise.allSettled([submit(), submit()]);
    const ok = results.filter((r): r is PromiseFulfilledResult<string> => r.status === "fulfilled");
    const refused = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    ids.push(...ok.map((r) => r.value));
    expect(ok).toHaveLength(1);
    expect(refused).toHaveLength(1);
    expect(refused[0]!.reason).toBeInstanceOf(PlaygroundBudgetError);
    expect(String(refused[0]!.reason.message)).toContain("monthly budget");
    // The queued run counts at its estimate until it is read.
    expect(await monthToDate()).toBeCloseTo(spent + 20, 6);
    await platformTx((tx) => tx.$executeRaw`UPDATE promo_model_experiments SET metrics = jsonb_set(metrics, '{status}', '"stopped"') WHERE id = ${ok[0]!.value}::uuid`);
    expect(await claimExperiment()).toBeNull();
  });
});
