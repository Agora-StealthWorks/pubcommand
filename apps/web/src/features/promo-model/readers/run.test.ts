import { beforeEach, describe, expect, it, vi } from "vitest";
import { STORED_R1_LINES, STORED_R2_LINES } from "./fixtures";

const runStructured = vi.fn();
const runStructuredOpenRouter = vi.fn();
vi.mock("@pubcommand/ai", () => ({ runStructured: (...a: unknown[]) => runStructured(...a), runStructuredOpenRouter: (...a: unknown[]) => runStructuredOpenRouter(...a) }));

const { agreement, copyHash, inputHash, rankAgreement, runReading, runTwice, tooCloseToCall } = await import("./run");

const usage = { model: "claude-opus-5-5", inputTokens: 1200, outputTokens: 300, cacheReadTokens: 0 };
const ok = (data: unknown) => ({ status: "ok", data, usage });
const COPY = `Dear Reader,\n\n${"One tiny company could soar this year. ".repeat(500)}`;
const r2Answer = () => {
  const { n: _n, ...a } = JSON.parse(STORED_R2_LINES[0]!) as Record<string, unknown>;
  return a;
};

beforeEach(() => {
  runStructured.mockReset();
  runStructuredOpenRouter.mockReset();
});

describe("runReading", () => {
  it("sends the blind request, validates and saves the answer", async () => {
    runStructured.mockResolvedValue(ok({ ...r2Answer(), x_effort: "3", n: 5 }));
    const save = vi.fn();
    const r = await runReading({ part: "r2", input: { copy: COPY, offerType: "front-end", launchMonth: "2025-11" }, run: 1, save });
    expect(r.status).toBe("ok");
    const req = runStructured.mock.calls[0]![0] as Record<string, unknown>;
    expect(req.effort).toBe("medium");
    expect(req.webSearch).toBeUndefined();
    expect(req).not.toHaveProperty("temperature");
    expect(save).toHaveBeenCalledWith({
      part: "r2", rubricVersion: "r2-v1", readerModel: "claude-opus-5-5", run: 1,
      answers: { ...r2Answer(), x_effort: 3 }, inputTokens: 1200, outputTokens: 300, costUsd: null, copyHash: copyHash(COPY),
    });
  });

  it("sends the same blind request to OpenRouter when asked (reader playground)", async () => {
    runStructuredOpenRouter.mockResolvedValue({ status: "ok", data: r2Answer(), usage: { ...usage, model: "google/gemini-4-carbon", costUsd: 0.01 } });
    const r = await runReading({ part: "r2", input: { copy: COPY, offerType: "front-end", launchMonth: "2025-11" }, run: 1, model: "google/gemini-4-carbon", via: "openrouter" });
    expect(runStructured).not.toHaveBeenCalled();
    const req = runStructuredOpenRouter.mock.calls[0]![0] as Record<string, unknown>;
    expect(req.model).toBe("google/gemini-4-carbon");
    expect(req.webSearch).toBeUndefined();
    expect(r.status === "ok" && r.readerModel).toBe("google/gemini-4-carbon");
  });

  it("uses web search only when the promo is current", async () => {
    runStructured.mockResolvedValue(ok(r2Answer()));
    const r = await runReading({ part: "r2", input: { copy: COPY, offerType: "back-end", launchMonth: "2026-11" }, run: 1, current: true });
    expect((runStructured.mock.calls[0]![0] as { webSearch?: unknown }).webSearch).toEqual({ maxUses: 5 });
    expect(r.rubricVersion).toBe("r2-v1+web");
  });

  it("fails (and saves nothing) when the answer does not check out", async () => {
    runStructured.mockResolvedValue(ok({ x_effort: 2 }));
    const save = vi.fn();
    const r = await runReading({ part: "r2", input: { copy: COPY, offerType: "front-end" }, run: 2, save });
    expect(r).toMatchObject({ status: "failed", run: 2 });
    expect(save).not.toHaveBeenCalled();
  });

  it("passes on an unavailable AI", async () => {
    runStructured.mockResolvedValue({ status: "unavailable", reason: "no key" });
    expect(await runReading({ part: "opening", input: { copy: COPY }, run: 1 })).toMatchObject({ status: "unavailable", reason: "no key", rubricVersion: "opening-v1" });
  });

  it("maps a head-to-head ranking back to the caller's labels", async () => {
    runStructured.mockResolvedValue(ok({ ranking: [3, 1, 2], confidence: 4, why_top: "big idea", why_bottom: "no hook" }));
    const items = ["v1", "v2", "v3"].map((label) => ({ label, excerpt: `Promo ${label} copy.` }));
    const r = await runReading({ part: "h2h", input: { items }, run: 1 });
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    const a = r.answers as { group: string[]; ranking: string[] };
    expect([...a.group].sort()).toEqual(["v1", "v2", "v3"]);
    expect(a.ranking).toEqual([a.group[2], a.group[0], a.group[1]]);
  });
});

describe("runTwice", () => {
  it("runs twice and reports per-question agreement", async () => {
    const a = JSON.parse(STORED_R1_LINES[0]!) as Record<string, unknown>;
    runStructured.mockResolvedValueOnce(ok(a)).mockResolvedValueOnce(ok({ ...a, l_new: Number(a.l_new) === 3 ? 1 : 3, lead_type: "story" }));
    const t = await runTwice({ part: "r1", input: { copy: COPY } });
    expect(runStructured).toHaveBeenCalledTimes(2);
    expect(t.agreement!.perQuestion.l_new!.same).toBe(false);
    expect(t.agreement!.perQuestion.lead_type!.same).toBe(a.lead_type === "story");
    expect(t.agreement!.perQuestion).not.toHaveProperty("strongest");
    expect(t.agreement!.exact).toBeLessThan(1);
  });

  it("shuffles the two head-to-head runs differently and flags a split top pick", async () => {
    runStructured.mockResolvedValue(ok({ ranking: [1, 2, 3, 4, 5], confidence: 2, why_top: "t", why_bottom: "b" }));
    const items = ["a", "b", "c", "d", "e"].map((label) => ({ label, excerpt: `Copy ${label}.` }));
    const t = await runTwice({ part: "h2h", input: { items } });
    const [x, y] = t.runs.map((r) => (r.status === "ok" ? (r.answers as { ranking: string[] }).ranking : []));
    expect(x).not.toEqual(y);
    expect(t.h2h!.tooCloseToCall).toBe(x![0] !== y![0]);
  });
});

describe("helpers", () => {
  it("tooCloseToCall is true only when the top picks differ", () => {
    expect(tooCloseToCall({ ranking: ["a", "b", "c"] }, { ranking: ["a", "c", "b"] })).toBe(false);
    expect(tooCloseToCall({ ranking: ["a", "b", "c"] }, { ranking: ["b", "a", "c"] })).toBe(true);
  });

  it("rankAgreement is 1 for the same order and -1 for the reverse", () => {
    expect(rankAgreement(["a", "b", "c"], ["a", "b", "c"])).toBe(1);
    expect(rankAgreement(["a", "b", "c"], ["c", "b", "a"])).toBe(-1);
  });

  it("copyHash ignores whitespace differences only", () => {
    expect(copyHash("Dear  Reader,\n\nHello")).toBe(copyHash("Dear Reader, Hello"));
    expect(copyHash("Dear Reader")).not.toBe(copyHash("Dear reader"));
    expect(copyHash("x")).toMatch(/^[0-9a-f]{64}$/);
    expect(inputHash("r1", { copy: "x" })).toBe(copyHash("x"));
  });

  it("agreement counts within-one answers", () => {
    const a = { new: 1, one: 2, hook: 2, spec: 3, event: 0, emo: 1, cred: 2, big: 2, topic: 1, type: "S", fmt: "L", gut: 6 };
    const g = agreement("opening", a, { ...a, gut: 7, hook: 0 });
    expect(g.perQuestion.gut).toEqual({ a: 6, b: 7, same: false, diff: 1 });
    expect(g.within1).toBeCloseTo(9 / 10);
  });
});
