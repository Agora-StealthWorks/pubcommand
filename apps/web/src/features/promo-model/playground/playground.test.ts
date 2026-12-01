import { describe, expect, it } from "vitest";
import type { OpenRouterModel } from "@pubcommand/ai";
import { normalizeValidation, V1_DOC_VALIDATION, withFallback } from "../overview/validation";
import { committedSpend } from "./budget";
import { capFor, CHARS_PER_TOKEN, DEFAULT_CAP_USD, estimateCost, groupsFor, OUTPUT_TOKENS, type GroupSize, type PromoSize } from "./cost";
import type { Backtest } from "./fit";
import { checkModels, DEFAULT_MODELS, parseModels, STORED } from "./models";
import { prepareRun, sampleFor } from "./prepare";
import { answerAgreement, compareBacktests, hcOf, selfAgreement } from "./score";
import { compareToBaseline, pickSample, ranks, spearman } from "./stats";
import { nextWatchState } from "./watch";

const model = (id: string, prompt = 4e-6, completion = 2e-5, extra: Partial<OpenRouterModel> = {}): OpenRouterModel => ({ id, name: id, promptPrice: prompt, completionPrice: completion, contextLength: 1_000_000, structured: true, ...extra });
const OPUS = model("anthropic/claude-opus-5.5");
const GEMINI = model("google/gemini-4-carbon");
const sizes: PromoSize[] = Array.from({ length: 158 }, (_, i) => ({ key: `P${i}`, chars: { r1: 65_000, r2: 22_000, opening: 4_000 } }));
const groups: GroupSize[] = [{ id: 0, members: ["P0", "P1", "P2"], chars: 60_000 }, { id: 1, members: ["P100", "P101"], chars: 40_000 }];

describe("Spearman and the baseline comparison", () => {
  it("ranks ties by their average and computes Spearman like scipy", () => {
    expect(ranks([10, 20, 20, 5])).toEqual([2, 3.5, 3.5, 1]);
    expect(spearman([1, 2, 3, 4, 5], [5, 6, 7, 8, 7])).toBeCloseTo(0.82078, 4); // scipy.stats.spearmanr
    expect(spearman([1, 2, 3], [3, 2, 1])).toBe(-1);
    expect(spearman([1, 1, 1], [1, 2, 3])).toBeNull();
  });

  it("names a winner only above the noise line with a positive bootstrap range", () => {
    const actual = Array.from({ length: 60 }, (_, i) => i);
    const better = actual.map((v, i) => v + (i % 5));
    const same = [...better];
    expect(compareToBaseline(better, same, actual).winner).toBe(false);
    const noisy = actual.map((v, i) => (i % 2 ? 60 - v : v));
    const c = compareToBaseline(better, noisy, actual);
    expect(c.delta!).toBeGreaterThan(0.05);
    expect(c.low!).toBeGreaterThan(0);
    expect(c.winner).toBe(true);
  });

  it("compares five-period results: under 0.05 is noise; a winner needs 4 of 5 periods", () => {
    const bt = (final: number[], copy = 0.5): Backtest =>
      ({ cuts: [], testSizes: [], parts: Object.fromEntries(["full", "second", "opening", "traits", "copy", "productAverage", "headToHead", "final"].map((p) => [p, p === "final" ? { mean: final.reduce((s, v) => s + v, 0) / 5, fe: null, be: null, perCut: final } : { mean: copy, fe: null, be: null, perCut: [] }])) }) as unknown as Backtest;
    const base = bt([0.6, 0.6, 0.6, 0.6, 0.6]);
    const small = compareBacktests(bt([0.63, 0.63, 0.63, 0.63, 0.63]), base);
    expect(small.delta.final).toEqual({ delta: expect.closeTo(0.03, 6), noise: true });
    expect(small.winner).toBe(false);
    const big = compareBacktests(bt([0.7, 0.7, 0.7, 0.7, 0.55]), base);
    expect(big.cutsWon).toBe(4);
    expect(big.winner).toBe(true);
    expect(compareBacktests(bt([0.9, 0.9, 0.5, 0.5, 0.5]), base).winner).toBe(false);
  });

  it("measures agreement with the production answers and between runs", () => {
    const a = Array.from({ length: 20 }, (_, i) => ({ x_effort: i % 4, x_teach_method: (i * 3) % 4, overall2: 1 + (i % 10) }));
    expect(answerAgreement("r2", a, a)).toEqual({ meanCorrelation: 1, exactMatch: 1 });
    const shifted = a.map((r) => ({ ...r, overall2: 11 - r.overall2 }));
    const half = answerAgreement("r2", a, shifted);
    expect(half.exactMatch!).toBeLessThan(1);
    expect(half.meanCorrelation!).toBeLessThan(1);
    expect(selfAgreement({ r1: [], r2: a.map((r) => [r, r]), opening: [], h2h: [[["a", "b", "c"], ["a", "c", "b"]]] })).toEqual({ r2: 1, h2h: 0.5 });
  });

  it("turns a judge's ranking into the centred head-to-head score", () => {
    expect(hcOf("b", [["a", "b", "c"]])).toBe(0);
    expect(hcOf("a", [["a", "b", "c"]])).toBe(0.5);
    expect(hcOf("z", [])).toBe(0);
  });
});

describe("cost estimate", () => {
  it("counts tokens from request sizes, prices them per model and skips stored parts", () => {
    const sample = sampleFor({ sizes, groupSizes: groups }, 158, 1);
    const est = estimateCost({ promos: sample.promos, groups: sample.groups, models: { r1: OPUS.id, r2: STORED, opening: STORED, h2h: STORED }, runs: 1, pricing: { [OPUS.id]: { prompt: 4e-6, completion: 2e-5 } } });
    const tokens = Math.ceil(65_000 / CHARS_PER_TOKEN) * 158;
    expect(est.byPart.r1).toEqual({ requests: 158, inputTokens: tokens, outputTokens: 158 * OUTPUT_TOKENS.r1, usd: tokens * 4e-6 + 158 * OUTPUT_TOKENS.r1 * 2e-5 });
    expect(est.byPart.r2.usd).toBe(0);
    expect(est.usd).toBeCloseTo(est.byPart.r1.usd, 10);
  });

  it("a full two-run test of a top model over the testbed lands near $70-80, over the default $50 cap", () => {
    const sample = sampleFor({ sizes, groupSizes: groups }, 158, 1);
    const est = estimateCost({ promos: sample.promos, groups: sample.groups, models: DEFAULT_MODELS, runs: 2, pricing: { [OPUS.id]: { prompt: 4e-6, completion: 2e-5 } } });
    expect(est.usd).toBeGreaterThan(60);
    expect(est.usd).toBeLessThan(100);
    expect(est.usd).toBeGreaterThan(DEFAULT_CAP_USD);
    expect(est.byPart.h2h.requests).toBe(4);
  });

  it("only needs the head-to-head groups the sample touches; admins may raise the cap", () => {
    expect(groupsFor(["P1"], groups).map((g) => g.id)).toEqual([0]);
    expect(capFor(200, false)).toBe(DEFAULT_CAP_USD);
    expect(capFor(200, true)).toBe(200);
    expect(capFor(9999, true)).toBe(500);
  });

  it("the same sample set gives the same promos", () => {
    expect(pickSample(sizes, 20, 7)).toEqual(pickSample(sizes, 20, 7));
    expect(pickSample(sizes, 20, 7)).not.toEqual(pickSample(sizes, 20, 8));
  });
});

describe("prepareRun", () => {
  const set = { sizes, groupSizes: groups, problem: null };
  const form = (fields: Record<string, string>) => (key: string) => fields[key] ?? null;
  const base = { set, available: [OPUS, GEMINI], isPlatformAdmin: false, monthToDateUsd: 0, monthlyBudgetUsd: 50 };

  it("screens 20 promos once by default and needs the confirmed cost", () => {
    const fields = { stage: "screening", model_r1: GEMINI.id, model_r2: STORED, model_opening: STORED, model_h2h: STORED };
    expect(prepareRun({ ...base, get: form(fields) })).toEqual({ error: expect.stringContaining("confirm the cost") });
    const ok = prepareRun({ ...base, get: form({ ...fields, confirmedUsd: "100" }) });
    if ("error" in ok) throw new Error(ok.error);
    expect(ok.config.stage).toBe("screening");
    expect(ok.config.sample.n).toBe(20);
    expect(ok.config.runsPerPromo).toBe(1);
    expect(ok.hypothesis).toContain("production readers");
  });

  it("a full test defaults to the whole pool and two runs, refuses fewer than 60 and warns below the pool", () => {
    const fields = { stage: "full", model_r1: STORED, model_r2: STORED, model_opening: model("google/gemini-4-carbon").id, model_h2h: STORED, confirmedUsd: "100" };
    const ok = prepareRun({ ...base, get: form(fields) });
    if ("error" in ok) throw new Error(ok.error);
    expect(ok.config.sample.n).toBe(158);
    expect(ok.config.runsPerPromo).toBe(2);
    expect(ok.warning).toBeNull();
    expect(prepareRun({ ...base, get: form({ ...fields, n: "30" }) })).toEqual({ error: expect.stringContaining("at least 60") });
    const fewer = prepareRun({ ...base, get: form({ ...fields, n: "80" }) });
    expect("warning" in fewer && fewer.warning).toContain("80 of 158");
  });

  it("refuses a run over the cap or the monthly budget, and unknown models", () => {
    const all = { stage: "full", model_r1: OPUS.id, model_r2: OPUS.id, model_opening: OPUS.id, model_h2h: OPUS.id, confirmedUsd: "1000" };
    expect(prepareRun({ ...base, get: form(all) })).toEqual({ error: expect.stringContaining("over the $50.00 cap") });
    expect(prepareRun({ ...base, isPlatformAdmin: true, monthlyBudgetUsd: 2000, get: form({ ...all, cap: "200" }) })).not.toHaveProperty("error");
    expect(prepareRun({ ...base, isPlatformAdmin: true, monthToDateUsd: 40, get: form({ ...all, cap: "200" }) })).toEqual({ error: expect.stringContaining("monthly budget") });
    expect(prepareRun({ ...base, get: form({ ...all, model_r1: "nobody/model-x" }) })).toEqual({ error: expect.stringContaining('no model "nobody/model-x"') });
  });

  it("checks model ids and context length", () => {
    expect(parseModels(form({ model_r1: "not a model" }))).toEqual({ error: expect.stringContaining("not an OpenRouter model id") });
    const small = model("openai/gpt-4o", 1e-6, 1e-6, { contextLength: 128_000 });
    expect(checkModels({ ...DEFAULT_MODELS, h2h: small.id }, [OPUS, small], { r1: 30_000, r2: 10_000, opening: 2_000, h2h: 150_000 })).toEqual([expect.stringContaining("reads at most 128,000")]);
  });
});

describe("monthly budget and the new-model watch", () => {
  it("counts this month's ledger plus what queued and running runs may still spend", () => {
    const rows = [
      { config: { estimateUsd: 30 }, metrics: { status: "done" as const, costUsd: 22 } },
      { config: { estimateUsd: 10 }, metrics: { status: "running" as const, costUsd: 3 } },
      { config: { estimateUsd: 5 }, metrics: { status: "queued" as const, costUsd: 0 } },
      { config: { estimateUsd: 2 }, metrics: { status: "running" as const, costUsd: 4 } },
    ];
    // 25 spent this month (ledger) + 7 still to spend on the running run + 5 on the queued one; over-estimate runs add 0.
    expect(committedSpend(25, rows)).toBe(37);
    expect(committedSpend(0, [])).toBe(0);
  });

  it("records the first check and lists models new since then from watched families or with a large context", () => {
    const first = nextWatchState({ checkedAt: null, knownIds: [], newModels: [] }, [OPUS], new Date("2026-12-01T00:00:00Z"));
    expect(first.found).toEqual([]);
    const next = nextWatchState(first.state, [OPUS, model("deepseek/deepseek-v5"), model("tiny/model", 1e-7, 1e-7, { contextLength: 32_000 }), model("other/long", 1e-6, 1e-6, { contextLength: 400_000 }), model("google/gemini-5:batch")], new Date("2026-12-08T00:00:00Z"));
    expect(next.found.map((m) => m.id)).toEqual(["deepseek/deepseek-v5", "other/long"]);
    expect(next.state.knownIds).toContain("tiny/model");
  });
});

describe("model version numbers for the overview", () => {
  it("reads v1's stored metrics and fills the missing parts from the documents", () => {
    const own = normalizeValidation({ final: 0.618, copyV3: 0.566, productAverage: 0.479, cuts: 5, n: 158 }, "db");
    expect(own?.parts.final).toEqual({ all: 0.618, fe: null, be: null });
    const v = withFallback(own, V1_DOC_VALIDATION)!;
    expect(v.parts.final).toEqual({ all: 0.618, fe: 0.56, be: 0.44 });
    expect(v.parts.copy?.all).toBe(0.538);
    expect(v.filledFrom).toContain("RESULTS.md");
  });

  it("reads a nested validation block with front-end and back-end", () => {
    const v = normalizeValidation({ validation: { fivePeriod: { final: { mean: 0.61, fe: 0.55, be: 0.43 }, copy: { mean: 0.5 }, headToHead: { all: 0.4, frontEnd: 0.4, backEnd: 0.3 } }, n: 158 } }, "artifact");
    expect(v?.parts.final).toEqual({ all: 0.61, fe: 0.55, be: 0.43 });
    expect(v?.parts.headToHead).toEqual({ all: 0.4, fe: 0.4, be: 0.3 });
    expect(v?.n).toBe(158);
  });
});
