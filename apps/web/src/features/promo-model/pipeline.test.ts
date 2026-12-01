import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";
import { STORED_OPENING_ROWS, STORED_R1_LINES, STORED_R2_LINES } from "./readers/fixtures";

/**
 * The scoring pipeline end to end against the local database, with the AI mocked: it builds the version, runs and
 * stores the readings, judges the head-to-head, freezes a prediction, reuses stored readings, flags late scores and
 * transcribes a scanned PDF. Creates its own organization, brand and promos.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const runStructured = vi.fn();
const askJev = vi.fn();
vi.mock("@pubcommand/ai", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  runStructured: (...a: unknown[]) => runStructured(...a),
  askJev: (...a: unknown[]) => askJev(...a),
  aiConfigured: () => true,
  jevConfigured: () => true,
}));

const { afterReview, bucketOf, cleanForModel, isLate, productOf, r2Key, scorePromoVersion, scoringContext, scoringSlots, scoringState, shouldAutoScore, UPLOAD_SOURCE } = await import("./pipeline");
const { copyHash } = await import("./readers/run");
const { SAMPLE_ANSWER } = await import("../../../../../modules/promo-studio/fixtures");
const { sectionTexts, splitSections } = await import("../../../../../modules/promo-studio/sections");
const { loadPromoModelView } = await import("./view");

const usage = { model: "claude-opus-5-5", inputTokens: 1000, outputTokens: 100, cacheReadTokens: 0 };
const strip = (line: string) => {
  const { n: _n, ...a } = JSON.parse(line) as Record<string, unknown>;
  return a;
};
const OPENING = (() => {
  const [, ...v] = STORED_OPENING_ROWS[0]!.split(" ");
  const keys = ["new", "one", "hook", "spec", "event", "emo", "cred", "big", "topic"];
  return { ...Object.fromEntries(keys.map((k, i) => [k, Number(v[i])])), type: v[9], fmt: v[10], gut: Number(v[11]) };
})();

/** Answers by which schema was asked for. */
function answerFor(request: { schema: { properties: Record<string, { items?: { enum?: number[] } }> } }) {
  const p = request.schema.properties;
  if ("ranking" in p) {
    const n = p.ranking!.items!.enum!.length;
    return { ranking: Array.from({ length: n }, (_, i) => i + 1), confidence: 3, why_top: "Clear idea", why_bottom: "Vague" };
  }
  if ("pages" in p) return { text: COPY, pages: 2, notes: "" };
  if ("l_new" in p) return strip(STORED_R1_LINES[0]!);
  if ("x_effort" in p) return strip(STORED_R2_LINES[0]!);
  if ("gut" in p) return OPENING;
  throw new Error("unexpected request");
}

const COPY = `Dear Reader,\n\nA forgotten company is about to change how America buys power. ${"Here is why this small firm could soar as the grid is rebuilt. ".repeat(260)}\n\nClick below to join today.`;
const suffix = randomBytes(4).toString("hex");
const db = rawPrisma();
const ids = { org: "", plan: "", brand: "" };
const code = (s: string) => `TPU${s.toUpperCase()}${suffix.toUpperCase()}-1`;

async function makePromo(data: Record<string, unknown>) {
  return tenantDb(ids.org).promo.create({
    data: { organizationId: ids.org, brandId: ids.brand, title: "Grid Power Letter", inputType: "text", sourceText: COPY, promoType: "Front-end", analysisStatus: "DONE", ...data },
  });
}

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `pm-${suffix}`, name: "Promo model test", seatLimit: 5, monthlyPriceCents: 0 } });
  const org = await db.organization.create({ data: { name: `PM ${suffix}`, slug: `pm-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const brand = await db.brand.create({ data: { organizationId: org.id, name: "Test Trader", slug: `pm-${suffix}`, niche: "finance" } });
  Object.assign(ids, { org: org.id, plan: plan.id, brand: brand.id });
});

afterAll(async () => {
  await platformTx(async (tx) => {
    await tx.promoPrediction.deleteMany({ where: { orgId: ids.org } });
    await tx.promoReading.deleteMany({ where: { orgId: ids.org } });
    await tx.salesRecord.deleteMany({ where: { creativeCode: code("late") } });
  });
  await db.organization.deleteMany({ where: { id: ids.org } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

beforeEach(() => {
  askJev.mockReset();
  askJev.mockResolvedValue(null);
  runStructured.mockReset();
  runStructured.mockImplementation(async (request) => ({ status: "ok", data: answerFor(request), usage }));
});

const calls = (key: string) => runStructured.mock.calls.filter(([r]) => key in (r as { schema: { properties: object } }).schema.properties);

describe("pure helpers", () => {
  it("bucket, product, late flag, r2 key and cleaning", () => {
    expect(bucketOf({ bucket: null, promoType: "Front-end" })).toBe("front_end");
    expect(bucketOf({ bucket: null, promoType: "Backend VSL" })).toBe("back_end");
    expect(bucketOf({ bucket: "back_end", promoType: "Front-end" })).toBe("back_end");
    expect(bucketOf({ bucket: null, promoType: null })).toBeNull();
    expect(productOf("tpu-indicato-1")).toBe("TPU");
    expect(productOf(null)).toBe("");
    const now = new Date("2026-11-30T12:00:00Z");
    expect(isLate(null, now)).toBe(false);
    expect(isLate(new Date("2026-11-30T00:00:00Z"), now)).toBe(true);
    expect(isLate(new Date("2026-12-02T00:00:00Z"), now)).toBe(false);
    expect(r2Key("abc", "2026-11", "back-end")).toBe("abc|2026-11|back-end");
    expect(r2Key("abc", null, "front-end")).toBe("abc|no-month|front-end");
    const cleaned = cleanForModel("---\ntitle: x\n---\nDear Reader, code TPUGRID-1 here. See https://x.com now. Grid Power Letter.", { promoCode: "TPUGRID-1", title: "Grid Power Letter", fileName: "TPUGRID_final.docx" });
    expect(cleaned).not.toMatch(/TPUGRID|https|Power|Letter/);
    expect(cleaned).toContain("Dear Reader");
  });

  it("only a genuine pre-mail run is pre_mail", () => {
    const now = new Date("2026-11-30T12:00:00Z");
    const base = { plannedMonth: "2026-12", hasSales: false, now };
    expect(scoringContext(base)).toBe("pre_mail");
    expect(scoringContext({ ...base, plannedMonth: "2026-11" })).toBe("pre_mail");
    expect(scoringContext({ ...base, plannedMonth: "2026-10" })).toBe("backtest");
    expect(scoringContext({ ...base, plannedMonth: null })).toBe("backtest");
    expect(scoringContext({ ...base, hasSales: true })).toBe("backtest");
    expect(scoringContext({ ...base, reportedMonth: "2026-09" })).toBe("backtest");
    expect(scoringContext({ ...base, runStartDate: new Date("2026-11-01T00:00:00Z") })).toBe("backtest");
    expect(scoringContext({ ...base, runStartDate: new Date("2026-12-05T00:00:00Z") })).toBe("pre_mail");
    expect(scoringContext({ ...base, source: "ispy-email:abc" })).toBe("backtest");
    expect(scoringContext({ ...base, source: "intel-video:abc" })).toBe("backtest");
    expect(scoringContext({ ...base, copiedFromId: "x" })).toBe("backtest");
    expect(scoringContext({ ...base, earlierAnalysis: true })).toBe("backtest");
    expect(scoringContext({ ...base, source: UPLOAD_SOURCE })).toBe("pre_mail");
  });

  it("auto-scores after a review only a new upload with a planned month, on its first review", () => {
    const fresh = { source: UPLOAD_SOURCE, mailMonth: new Date("2027-01-01T00:00:00Z"), currentPredictionId: null };
    const first = { analyses: 1, predictions: 0 };
    expect(shouldAutoScore(fresh, first)).toBe(true);
    expect(shouldAutoScore(fresh, { analyses: 2, predictions: 0 })).toBe(false);
    expect(shouldAutoScore(fresh, { analyses: 1, predictions: 1 })).toBe(false);
    expect(shouldAutoScore({ ...fresh, currentPredictionId: "p" }, first)).toBe(false);
    expect(shouldAutoScore({ ...fresh, mailMonth: null }, first)).toBe(false);
    expect(shouldAutoScore({ ...fresh, source: null }, first)).toBe(false);
    expect(shouldAutoScore({ ...fresh, source: "ispy-email:abc" }, first)).toBe(false);
  });
});

describe("scorePromoVersion", () => {
  let first = { promoId: "", predictionId: "" };

  it("scores a promo blind and freezes a prediction", async () => {
    const promo = await makePromo({ promoCode: code("main"), mailMonth: new Date("2027-02-01T00:00:00Z") });
    const out = await scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: promo.id, actorId: null, trigger: "score_now" });
    expect(out.status).toBe("ok");
    const predictionId = (out as { predictionId: string }).predictionId;
    first = { promoId: promo.id, predictionId };

    // Two runs of each reading and of the judge.
    expect(calls("l_new")).toHaveLength(2);
    expect(calls("x_effort")).toHaveLength(2);
    expect(calls("gut")).toHaveLength(2);
    expect(calls("ranking")).toHaveLength(2);
    // Scored before mailing: the second reading may search the web; the others never.
    expect((calls("x_effort")[0]![0] as { webSearch?: unknown }).webSearch).toEqual({ maxUses: 5 });
    expect((calls("l_new")[0]![0] as { webSearch?: unknown }).webSearch).toBeUndefined();
    // Firewall: no results, codes or titles in any request.
    const sent = JSON.stringify(runStructured.mock.calls.map(([r]) => ({ system: (r as { system: string }).system, input: (r as { input: unknown }).input })));
    expect(sent).not.toMatch(/pullRank|pull_rank|"pull"|TPUMAIN|Grid Power Letter/);
    expect(sent).toContain("LAUNCH MONTH: February 2027");

    const prediction = await platformTx((tx) => tx.promoPrediction.findUniqueOrThrow({ where: { id: predictionId } }));
    expect(prediction).toMatchObject({ orgId: ids.org, promoId: promo.id, product: "TPU", bucket: "front_end", late: false, modelVersion: "v1.2", codeKey: code("main").replace("-", "") });
    expect(["low", "middle", "high"]).toContain(prediction.band);
    expect(prediction.percentile).toBeGreaterThanOrEqual(0);
    expect(prediction.readingIds).toHaveLength(8);
    expect((prediction.parts as { headToHead: { groupSize: number } }).headToHead.groupSize).toBeGreaterThanOrEqual(3);
    expect((prediction.rubricVersions as Record<string, string>).r2).toBe("r2-v1+web");
    expect(prediction.parts).toMatchObject({ context: "pre_mail", trigger: "score_now", webSearch: true });

    const after = await tenantDb(ids.org).promo.findUniqueOrThrow({ where: { id: promo.id } });
    expect(after.currentPredictionId).toBe(predictionId);
    expect(after.bucket).toBe("front_end");
    const version = (await tenantDb(ids.org).promoVersion.findFirst({ where: { promoId: promo.id } }))!;
    expect(version).toMatchObject({ isPrimary: true, source: "pasted", status: "live" });
    expect(after.currentVersionId).toBe(version.id);
    const audit = await tenantDb(ids.org).auditLog.findFirst({ where: { action: "promo_prediction.created", targetId: predictionId } });
    expect(audit?.targetType).toBe("promo_prediction");
    expect(scoringState(promo.id)).toEqual({ state: "done" });
    // Frozen: the database refuses to change a prediction's score.
    await expect(platformTx((tx) => tx.promoPrediction.update({ where: { id: predictionId }, data: { band: "high", scoreFinal: 99 } }))).rejects.toThrow();
  });

  it("reuses stored readings for the same copy and adds a new prediction", async () => {
    const out = await scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: first.promoId, actorId: null, trigger: "score_now" });
    expect(out.status).toBe("ok");
    expect(runStructured).not.toHaveBeenCalled();
    const rows = await platformTx((tx) => tx.promoPrediction.findMany({ where: { promoId: first.promoId }, orderBy: { scoredAt: "asc" } }));
    expect(rows).toHaveLength(2);
    expect([...rows[1]!.readingIds].sort()).toEqual([...rows[0]!.readingIds].sort());
    expect(rows[1]!.scoreFinal).toBeCloseTo(rows[0]!.scoreFinal, 9);
    expect(await platformTx((tx) => tx.promoReading.count({ where: { promoId: first.promoId } }))).toBe(8);
    // Only Score now re-scores: any other run skips copy that already has a prediction.
    expect(await scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: first.promoId, actorId: null, trigger: "draft" })).toMatchObject({ status: "skipped" });
  });

  it("flags a promo scored after its code's first sale as late, with no web search", async () => {
    await platformTx((tx) => tx.salesRecord.create({ data: { saleDate: new Date("2026-10-05T00:00:00Z"), creativeCode: code("late"), vendor: "List A", pubType: "Front-End", orders: 3, mailDate: new Date("2026-10-01T00:00:00Z") } }));
    const promo = await makePromo({ promoCode: code("late"), sourceText: `${COPY}\n\nP.S. Act now.` });
    const out = await scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: promo.id, actorId: null, trigger: "score_now" });
    expect(out.status).toBe("ok");
    const p = await platformTx((tx) => tx.promoPrediction.findUniqueOrThrow({ where: { id: (out as { predictionId: string }).predictionId } }));
    expect(p.late).toBe(true);
    // The mail month comes from Reporting's mail date.
    expect(p.mailMonth?.toISOString().slice(0, 7)).toBe("2026-10");
    expect((calls("x_effort")[0]![0] as { webSearch?: unknown }).webSearch).toBeUndefined();
    expect(p.parts).toMatchObject({ context: "backtest", webSearch: false });
  });

  it("transcribes a scanned PDF into a vision_transcript version", async () => {
    const promo = await makePromo({ inputType: "scanned-pdf", sourceText: "", promoCode: null, promoType: "Backend VSL" });
    await tenantDb(ids.org).promoFile.create({ data: { organizationId: ids.org, promoId: promo.id, kind: "source", filename: "scan.pdf", mimeType: "application/pdf", size: 9, data: new Uint8Array(Buffer.from("%PDF-1.4\n")) } });
    const out = await scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: promo.id, actorId: null, trigger: "score_now" });
    expect(out).toEqual({ status: "ok", predictionId: expect.any(String) });
    expect(calls("pages")).toHaveLength(1);
    const version = (await tenantDb(ids.org).promoVersion.findFirst({ where: { promoId: promo.id } }))!;
    expect(version).toMatchObject({ source: "vision_transcript", pageCount: 2 });
    const p = await platformTx((tx) => tx.promoPrediction.findUniqueOrThrow({ where: { id: (out as { predictionId: string }).predictionId } }));
    // No creative code: no product, so copy only and no head-to-head.
    expect(p).toMatchObject({ product: "", bucket: "back_end" });
    expect((p.parts as { mode: string; headToHead: unknown }).mode).toBe("copy_only");
    expect((p.parts as { headToHead: unknown }).headToHead).toBeNull();
    expect(calls("ranking")).toHaveLength(0);
    // No code and no mail month: a backtest, without web search.
    expect(p.parts).toMatchObject({ context: "backtest", webSearch: false });
    expect((calls("x_effort")[0]![0] as { webSearch?: unknown }).webSearch).toBeUndefined();
  });

  it("fails clearly without a bucket", async () => {
    const promo = await makePromo({ promoType: null });
    expect(await scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: promo.id, actorId: null, trigger: "score_now" })).toMatchObject({ status: "failed" });
    expect(scoringState(promo.id)).toMatchObject({ state: "failed" });
    expect(runStructured).not.toHaveBeenCalled();
    expect(askJev).toHaveBeenCalledTimes(1);
  });

  it("asks Jev for the bucket only when it is missing, and stores a confident answer", async () => {
    askJev.mockResolvedValue({ model: "jev", answers: { bucket: { type: "choice", choice: "back_end", confidence: 0.91, probabilities: {} } }, usage: { input_tokens: 1, output_tokens: 1 }, ms: 1 });
    const promo = await makePromo({ promoType: null, sourceText: freshCopy() });
    const out = await scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: promo.id, actorId: null, trigger: "score_now" });
    expect(out.status).toBe("ok");
    expect(askJev).toHaveBeenCalledTimes(1);
    expect((await tenantDb(ids.org).promo.findUniqueOrThrow({ where: { id: promo.id } })).bucket).toBe("back_end");
    const p = await platformTx((tx) => tx.promoPrediction.findUniqueOrThrow({ where: { id: (out as { predictionId: string }).predictionId } }));
    expect(p.bucket).toBe("back_end");
    expect(p.parts).toMatchObject({ bucketSource: "jev", bucketConfidence: 0.91 });
    const [audit] = await tenantDb(ids.org).auditLog.findMany({ where: { action: "promo.bucket_set", targetId: promo.id } });
    expect(audit).toMatchObject({ targetType: "promo", metadata: { bucket: "back_end", source: "jev", previous: null } });

    // A promo with a type never asks Jev, and its parts carry no bucketSource.
    askJev.mockClear();
    const typed = await makePromo({ sourceText: freshCopy() });
    const typedOut = await scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: typed.id, actorId: null, trigger: "score_now" });
    expect(typedOut.status).toBe("ok");
    expect(askJev).not.toHaveBeenCalled();
    const tp = await platformTx((tx) => tx.promoPrediction.findUniqueOrThrow({ where: { id: (typedOut as { predictionId: string }).predictionId } }));
    expect((tp.parts as Record<string, unknown>).bucketSource).toBeUndefined();
  });

  it("loads the record page's view", async () => {
    const view = (await loadPromoModelView(ids.org, ids.brand, first.promoId))!;
    expect(view.prediction).toMatchObject({ backtest: false, late: false, result: null });
    expect(view.prediction!.parts.map((p) => p.key)).toEqual(["copy", "product_average", "head_to_head"]);
    expect(view.versions).toHaveLength(1);
    expect(view.versions[0]!.predictionBand).toBe(view.prediction!.band);
    expect(view.creativeCode).toBe(code("main"));
    expect(view.product).toBe("TPU");
    expect(view.factors.length).toBeGreaterThan(80);
    expect(view.factors.find((f) => f.key === "r1.l_hook")).toMatchObject({ group: "lead", status: "held", direction: 1, gap: false, value: { kind: "scale", max: 3 } });
    expect(view.factors.some((f) => f.group === "traits")).toBe(true);
    expect(view.scoring).toEqual({ state: "done" });
    expect(view.canScore).toBe(true);
  });
});

/** A promo whose copy no earlier test read (so its readings run instead of being reused). */
let unique = 0;
const freshCopy = () => `${COPY}\n\nP.S. Note ${++unique} for ${suffix}: ${"one more line. ".repeat(unique)}`;
const web = () => calls("x_effort").map(([r]) => (r as { webSearch?: unknown }).webSearch);

describe("pre-mail vs backtest", () => {
  it("a past planned month or an iSpy/Intel promo is a backtest with no web search, even from Score now", async () => {
    const past = await makePromo({ sourceText: freshCopy(), mailMonth: new Date("2026-01-01T00:00:00Z") });
    const a = await scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: past.id, actorId: null, trigger: "score_now" });
    expect(a.status).toBe("ok");
    expect(web().every((w) => w === undefined)).toBe(true);
    const pa = await platformTx((tx) => tx.promoPrediction.findUniqueOrThrow({ where: { id: (a as { predictionId: string }).predictionId } }));
    expect(pa.parts).toMatchObject({ context: "backtest" });
    expect((await loadPromoModelView(ids.org, ids.brand, past.id))!.prediction).toMatchObject({ backtest: true });

    runStructured.mockClear();
    const ispy = await makePromo({ sourceText: freshCopy(), mailMonth: new Date("2027-03-01T00:00:00Z"), source: "ispy-email:test" });
    const b = await scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: ispy.id, actorId: null, trigger: "score_now" });
    expect(b.status).toBe("ok");
    expect(calls("x_effort").length).toBeGreaterThan(0);
    expect(web().every((w) => w === undefined)).toBe(true);
  });

  it("a new draft with a future month and no code is pre-mail and searches the web", async () => {
    const promo = await makePromo({ sourceText: freshCopy() });
    const out = await scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: promo.id, actorId: null, trigger: "draft", plannedMailMonth: "2027-04" });
    expect(out.status).toBe("ok");
    expect(web()[0]).toEqual({ maxUses: 5 });
    const p = await platformTx((tx) => tx.promoPrediction.findUniqueOrThrow({ where: { id: (out as { predictionId: string }).predictionId } }));
    expect(p.parts).toMatchObject({ context: "pre_mail", trigger: "draft" });
  });
});

describe("afterReview", () => {
  const sections = sectionTexts(splitSections(SAMPLE_ANSWER, true));
  const analysis = (promoId: string, version: number) =>
    tenantDb(ids.org).promoAnalysis.create({ data: { organizationId: ids.org, promoId, version, model: "test", result: {} } });

  it("auto-scores a new upload with a planned mail month, pre-mail with web search", async () => {
    const promo = await makePromo({ sourceText: freshCopy(), source: UPLOAD_SOURCE, mailMonth: new Date("2027-05-01T00:00:00Z") });
    await analysis(promo.id, 1);
    const { scoring } = await afterReview({ organizationId: ids.org, brandId: ids.brand, promoId: promo.id, sections, actorId: null });
    expect(scoring).not.toBeNull();
    const out = await scoring!;
    expect(out.status).toBe("ok");
    expect(web()[0]).toEqual({ maxUses: 5 });
    const p = await platformTx((tx) => tx.promoPrediction.findUniqueOrThrow({ where: { id: (out as { predictionId: string }).predictionId } }));
    expect(p.parts).toMatchObject({ context: "pre_mail", trigger: "review" });
    // The breakdown was written from the review.
    const after = await tenantDb(ids.org).promo.findUniqueOrThrow({ where: { id: promo.id } });
    expect(after.breakdown).toMatchObject({ expert: "Dr. Alan Reyes", editedByStaff: false });

    // A second review of the same promo (it now has a prediction) never scores again.
    runStructured.mockClear();
    await analysis(promo.id, 2);
    expect((await afterReview({ organizationId: ids.org, brandId: ids.brand, promoId: promo.id, sections, actorId: null })).scoring).toBeNull();
    expect(runStructured).not.toHaveBeenCalled();
  });

  it("never scores a re-analysis, an iSpy promo, an old promo or one with no planned month", async () => {
    const reanalyzed = await makePromo({ sourceText: freshCopy(), source: UPLOAD_SOURCE, mailMonth: new Date("2027-05-01T00:00:00Z") });
    await analysis(reanalyzed.id, 1);
    await analysis(reanalyzed.id, 2);
    const ispy = await makePromo({ sourceText: freshCopy(), source: "ispy-email:x", mailMonth: new Date("2027-05-01T00:00:00Z") });
    const old = await makePromo({ sourceText: freshCopy(), mailMonth: new Date("2027-05-01T00:00:00Z") });
    const noMonth = await makePromo({ sourceText: freshCopy(), source: UPLOAD_SOURCE });
    for (const promo of [ispy, old, noMonth]) await analysis(promo.id, 1);
    for (const promo of [reanalyzed, ispy, old, noMonth]) {
      expect((await afterReview({ organizationId: ids.org, brandId: ids.brand, promoId: promo.id, sections, actorId: null })).scoring).toBeNull();
    }
    expect(runStructured).not.toHaveBeenCalled();
  });

  it("keeps a breakdown staff edited", async () => {
    const staff = { about: "Staff wording", bigIdea: null, mechanism: null, expert: null, product: null, price: null, payment: null, premiums: [], guarantee: null, urgency: null, teased: null, editedByStaff: true };
    const promo = await makePromo({ sourceText: freshCopy(), breakdown: staff });
    await analysis(promo.id, 1);
    expect((await afterReview({ organizationId: ids.org, brandId: ids.brand, promoId: promo.id, sections, actorId: null })).scoring).toBeNull();
    const after = await tenantDb(ids.org).promo.findUniqueOrThrow({ where: { id: promo.id } });
    expect(after.breakdown).toEqual(staff);
  });
});

describe("guards", () => {
  it("runs at most two scorings at once and queues the rest", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    runStructured.mockImplementation(async (request) => {
      await gate;
      return { status: "ok", data: answerFor(request), usage };
    });
    const promos = await Promise.all([1, 2, 3].map(() => makePromo({ sourceText: freshCopy() })));
    const runs = promos.map((promo) => scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: promo.id, actorId: null, trigger: "score_now" }));
    expect(scoringSlots()).toEqual({ active: 2, queued: 1 });
    expect(scoringState(promos[2]!.id)).toMatchObject({ state: "running", step: "Waiting for other promos to finish scoring" });
    release();
    const outs = await Promise.all(runs);
    expect(outs.map((o) => o.status)).toEqual(["ok", "ok", "ok"]);
    expect(scoringSlots()).toEqual({ active: 0, queued: 0 });
  });

  it("does not add a second prediction for the same copy and model when another server already did", async () => {
    const text = freshCopy();
    const promo = await makePromo({ sourceText: text });
    const hash = copyHash(cleanForModel(text, { promoCode: null, fileName: null, title: "Grid Power Letter", codes: [] }));
    let inserted = false;
    runStructured.mockImplementation(async (request) => {
      if (!inserted) {
        inserted = true;
        // Another server finishes first, while this run is still reading.
        await platformTx((tx) =>
          tx.promoPrediction.create({
            data: {
              orgId: ids.org, promoId: promo.id, copyHash: hash, modelVersion: "v1", product: "", bucket: "front_end", rubricVersions: {}, readerModels: {},
              scoreFinal: 0, scoreCopy: 0, scoreProductAvg: 0, scoreH2h: 0, percentile: 0.5, band: "middle", parts: { context: "backtest" }, late: false, readingIds: [],
            },
          }),
        );
      }
      return { status: "ok", data: answerFor(request), usage };
    });
    const out = await scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: promo.id, actorId: null, trigger: "draft" });
    expect(out).toMatchObject({ status: "skipped" });
    expect(await platformTx((tx) => tx.promoPrediction.count({ where: { promoId: promo.id } }))).toBe(1);
    // Score now may add a re-score.
    expect((await scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: promo.id, actorId: null, trigger: "score_now" })).status).toBe("ok");
    expect(await platformTx((tx) => tx.promoPrediction.count({ where: { promoId: promo.id } }))).toBe(2);
  });

  it("keeps a v1 prediction frozen: an automatic run under the new model skips it, Score now adds a new row beside it", async () => {
    const text = freshCopy();
    const promo = await makePromo({ sourceText: text });
    const hash = copyHash(cleanForModel(text, { promoCode: null, fileName: null, title: "Grid Power Letter", codes: [] }));
    const old = await platformTx((tx) =>
      tx.promoPrediction.create({
        data: {
          orgId: ids.org, promoId: promo.id, copyHash: hash, modelVersion: "v1", product: "", bucket: "front_end", rubricVersions: {}, readerModels: {},
          scoreFinal: 1.234, scoreCopy: 1, scoreProductAvg: 0.5, scoreH2h: 0, percentile: 0.2, band: "low", parts: { context: "pre_mail" }, late: false, readingIds: [],
        },
      }),
    );
    runStructured.mockImplementation(async (request) => ({ status: "ok", data: answerFor(request), usage }));
    for (const trigger of ["review", "draft"] as const) {
      expect(await scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: promo.id, actorId: null, trigger })).toMatchObject({ status: "skipped" });
    }
    expect(runStructured).not.toHaveBeenCalled();
    expect((await scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: promo.id, actorId: null, trigger: "score_now" })).status).toBe("ok");
    const rows = await platformTx((tx) => tx.promoPrediction.findMany({ where: { promoId: promo.id }, orderBy: { scoredAt: "asc" } }));
    expect(rows.map((row) => row.modelVersion)).toEqual(["v1", "v1.2"]);
    expect(rows[0]).toMatchObject({ id: old.id, scoreFinal: 1.234, band: "low", percentile: 0.2 });
    await expect(platformTx((tx) => tx.promoPrediction.update({ where: { id: old.id }, data: { modelVersion: "v1.2" } }))).rejects.toThrow();
  });

  it("does not retry a failed transcription on every automatic run for an hour; Score now does", async () => {
    runStructured.mockImplementation(async (request) => ("pages" in (request as { schema: { properties: object } }).schema.properties ? { status: "failed", reason: "unreadable" } : { status: "ok", data: answerFor(request), usage }));
    const promo = await makePromo({ inputType: "scanned-pdf", sourceText: "", promoCode: null });
    await tenantDb(ids.org).promoFile.create({ data: { organizationId: ids.org, promoId: promo.id, kind: "source", filename: "scan.pdf", mimeType: "application/pdf", size: 9, data: new Uint8Array(Buffer.from("%PDF-1.4\n")) } });
    const run = (trigger: "review" | "draft" | "score_now") => scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: promo.id, actorId: null, trigger });
    expect((await run("review")).status).toBe("failed");
    expect(calls("pages").length).toBeGreaterThanOrEqual(1);
    const tries = calls("pages").length;
    expect(await run("review")).toMatchObject({ status: "failed", reason: expect.stringContaining("less than an hour ago") });
    expect(calls("pages")).toHaveLength(tries);
    expect((await run("score_now")).status).toBe("failed");
    expect(calls("pages").length).toBeGreaterThan(tries);
  });
});
