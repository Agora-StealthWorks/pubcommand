import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";
import { STORED_OPENING_ROWS, STORED_R1_LINES, STORED_R2_LINES } from "./readers/fixtures";

/**
 * promo-model.score-unscored against the local database, with the LLM mocked: it picks only live promos with copy and
 * no prediction for their version, scores them as backtests through the real pipeline, never scores one twice, keeps
 * to the spend cap, and its dry run writes nothing. Uses its own organization (organizationIds scope).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const runStructured = vi.fn();
vi.mock("@pubcommand/ai", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  runStructured: (...a: unknown[]) => runStructured(...a),
  askJev: async () => null,
  aiConfigured: () => true,
  jevConfigured: () => true,
}));

const { findUnscored, readingCostUsd, readRunState, runScoreUnscored, sizeEstimateUsd, SCORE_UNSCORED_SETTING, SCORE_UNSCORED_STATE } = await import("./score-unscored");

const strip = (line: string) => {
  const { n: _n, ...a } = JSON.parse(line) as Record<string, unknown>;
  return a;
};
const OPENING = (() => {
  const [, ...v] = STORED_OPENING_ROWS[0]!.split(" ");
  const keys = ["new", "one", "hook", "spec", "event", "emo", "cred", "big", "topic"];
  return { ...Object.fromEntries(keys.map((k, i) => [k, Number(v[i])])), type: v[9], fmt: v[10], gut: Number(v[11]) };
})();
function answerFor(request: { schema: { properties: Record<string, { items?: { enum?: number[] } }> } }) {
  const p = request.schema.properties;
  if ("ranking" in p) return { ranking: Array.from({ length: p.ranking!.items!.enum!.length }, (_, i) => i + 1), confidence: 3, why_top: "Clear", why_bottom: "Vague" };
  if ("l_new" in p) return strip(STORED_R1_LINES[0]!);
  if ("x_effort" in p) return strip(STORED_R2_LINES[0]!);
  if ("gut" in p) return OPENING;
  throw new Error("unexpected request");
}
/** Every reading reports $0.01 (OpenRouter-style cost). */
const usage = { model: "claude-opus-5-5", inputTokens: 1000, outputTokens: 100, cacheReadTokens: 0, costUsd: 0.01 };

const copy = (n: string) => `Dear Reader,\n\nPromo ${n}: a forgotten company is about to change how America buys power. ${`Here is why small firm ${n} could soar as the grid is rebuilt. `.repeat(120)}\n\nClick below.`;
const suffix = randomBytes(4).toString("hex");
const db = rawPrisma();
const ids = { org: "", plan: "", brand: "" };
const scope = () => [ids.org];

async function makePromo(name: string, data: Record<string, unknown> = {}) {
  return tenantDb(ids.org).promo.create({
    data: { organizationId: ids.org, brandId: ids.brand, title: `Letter ${name}`, inputType: "text", sourceText: copy(name), promoType: "Front-end", analysisStatus: "DONE", promoCode: `TPU${name.toUpperCase()}${suffix.toUpperCase()}-1`, ...data },
  });
}
const predictionsOf = (promoIds: string[]) => platformTx((tx) => tx.promoPrediction.findMany({ where: { promoId: { in: promoIds } } }));
const resetRun = () => db.platformSetting.deleteMany({ where: { key: SCORE_UNSCORED_STATE } });

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `su-${suffix}`, name: "Score unscored test", seatLimit: 5, monthlyPriceCents: 0 } });
  const org = await db.organization.create({ data: { name: `SU ${suffix}`, slug: `su-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const brand = await db.brand.create({ data: { organizationId: org.id, name: "Test Trader", slug: `su-${suffix}`, niche: "finance" } });
  Object.assign(ids, { org: org.id, plan: plan.id, brand: brand.id });
  await resetRun();
  await db.platformSetting.deleteMany({ where: { key: SCORE_UNSCORED_SETTING } });
});

afterAll(async () => {
  await resetRun();
  await db.platformSetting.deleteMany({ where: { key: SCORE_UNSCORED_SETTING } });
  await platformTx(async (tx) => {
    await tx.promoPrediction.deleteMany({ where: { orgId: ids.org } });
    await tx.promoReading.deleteMany({ where: { orgId: ids.org } });
  });
  await db.organization.deleteMany({ where: { id: ids.org } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

beforeEach(() => {
  runStructured.mockReset();
  runStructured.mockImplementation(async (request) => ({ status: "ok", data: answerFor(request), usage }));
});

describe("cost helpers", () => {
  it("uses the provider's cost, else tokens at list price", () => {
    expect(readingCostUsd({ model: "claude-opus-5-5", inputTokens: 1_000_000, outputTokens: 0, costUsd: 0.5 })).toBe(0.5);
    expect(readingCostUsd({ model: "claude-opus-5-5", inputTokens: 1_000_000, outputTokens: 1_000_000, costUsd: null })).toBeCloseTo(24);
    expect(readingCostUsd({ model: "unknown", inputTokens: 1_000_000, outputTokens: 0, costUsd: null })).toBeCloseTo(4);
    expect(sizeEstimateUsd(60_000)).toBeGreaterThan(sizeEstimateUsd(10_000));
  });
});

describe("promo-model.score-unscored", () => {
  const p: Record<string, string> = {};

  it("selects only live, unmerged promos with copy and no prediction for their version", async () => {
    p.plain = (await makePromo("plain")).id;
    // Planned to mail next year from the upload form: the pipeline alone would call this pre_mail.
    p.future = (await makePromo("future", { source: "upload", mailMonth: new Date("2027-06-01T00:00:00Z") })).id;
    p.short = (await makePromo("short", { sourceText: "Too short to read." })).id;
    p.deleted = (await makePromo("deleted", { deletedAt: new Date() })).id;
    p.merged = (await makePromo("merged", { mergedIntoId: p.plain })).id;
    // Scored already, on its current version.
    p.scored = (await makePromo("scored")).id;
    const v = await tenantDb(ids.org).promoVersion.create({ data: { organizationId: ids.org, brandId: ids.brand, promoId: p.scored, label: "Primary copy", status: "live", source: "pasted", text: copy("scored"), copyHash: `h-${suffix}`, isPrimary: true } });
    await tenantDb(ids.org).promo.updateMany({ where: { id: p.scored }, data: { currentVersionId: v.id } });
    await platformTx((tx) => tx.promoPrediction.create({ data: { orgId: ids.org, promoId: p.scored, versionId: v.id, product: "TPU", bucket: "front_end", copyHash: `h-${suffix}`, modelVersion: "v1.2", scoreFinal: 0, scoreCopy: 0, scoreProductAvg: 0, scoreH2h: 0, percentile: 50, band: "middle", parts: {}, rubricVersions: {}, readerModels: {}, readingIds: [] } }));
    // A version with a prediction, then a new current version without one: picked (the new version).
    p.newVersion = (await makePromo("newversion")).id;
    const old = await tenantDb(ids.org).promoVersion.create({ data: { organizationId: ids.org, brandId: ids.brand, promoId: p.newVersion, label: "Primary copy", status: "live", source: "pasted", text: copy("old"), copyHash: `o-${suffix}`, isPrimary: true } });
    await platformTx((tx) => tx.promoPrediction.create({ data: { orgId: ids.org, promoId: p.newVersion, versionId: old.id, product: "TPU", bucket: "front_end", copyHash: `o-${suffix}`, modelVersion: "v1.2", scoreFinal: 0, scoreCopy: 0, scoreProductAvg: 0, scoreH2h: 0, percentile: 50, band: "middle", parts: {}, rubricVersions: {}, readerModels: {}, readingIds: [] } }));
    const fresh = await tenantDb(ids.org).promoVersion.create({ data: { organizationId: ids.org, brandId: ids.brand, promoId: p.newVersion, label: "Version 2", status: "live", source: "pasted", text: copy("newversion"), copyHash: `n-${suffix}` } });
    await tenantDb(ids.org).promo.updateMany({ where: { id: p.newVersion }, data: { currentVersionId: fresh.id } });

    const picked = await findUnscored({ organizationIds: scope() });
    expect(new Set(picked.map((c) => c.promoId))).toEqual(new Set([p.plain, p.future, p.newVersion]));
    expect(picked.find((c) => c.promoId === p.newVersion)?.versionId).toBe(fresh.id);
    expect(picked.find((c) => c.promoId === p.plain)?.versionId).toBeNull();
    expect((await findUnscored({ organizationIds: scope(), exclude: [p.plain] })).map((c) => c.promoId)).not.toContain(p.plain);
  });

  it("the dry run reports counts by organization and a cost estimate, and writes nothing", async () => {
    const before = { predictions: (await predictionsOf(Object.values(p))).length, state: await readRunState() };
    const r = await runScoreUnscored({ dryRun: true, trigger: "manual", organizationIds: scope() });
    expect(r).toMatchObject({ dryRun: true, wouldScore: 3, byOrganization: { [`SU ${suffix}`]: 3 }, capUsd: 150, batchSize: 10, modelVersion: "v1.2", context: "backtest" });
    expect((r as { estimate: { totalUsd: number } }).estimate.totalUsd).toBeGreaterThan(0);
    expect(runStructured).not.toHaveBeenCalled();
    expect((await predictionsOf(Object.values(p))).length).toBe(before.predictions);
    expect(await readRunState()).toEqual(before.state);
  });

  it("a scheduled slot with no armed run does nothing", async () => {
    expect(await runScoreUnscored({ trigger: "schedule", organizationIds: scope() })).toEqual({ idle: expect.any(String) });
    expect(runStructured).not.toHaveBeenCalled();
  });

  it("scores them as backtests through the pipeline, in batches, records the cost, and never scores twice", async () => {
    await db.platformSetting.create({ data: { key: SCORE_UNSCORED_SETTING, value: { capUsd: 150, batchSize: 2 } } });
    const first = (await runScoreUnscored({ trigger: "manual", organizationIds: scope(), actorId: null })) as { status: string; scored: number; remaining: number; costUsd: number; batch: { scored: number } };
    expect(first).toMatchObject({ status: "running", scored: 2, remaining: 1 });
    // Every new reading (at least five a promo, two promos scored one at a time) at the $0.01 the provider reported.
    const readings = await platformTx((tx) => tx.promoReading.count({ where: { orgId: ids.org } }));
    expect(readings).toBeGreaterThanOrEqual(10);
    expect(first.costUsd).toBeCloseTo(readings * 0.01);
    // Never a web search: these promos already mailed.
    for (const [request] of runStructured.mock.calls) expect((request as { webSearch?: unknown }).webSearch).toBeUndefined();

    // The next scheduled slot continues the armed run and finishes it.
    const second = (await runScoreUnscored({ trigger: "schedule", organizationIds: scope() })) as { status: string; scored: number; remaining: number; batches: number };
    expect(second).toMatchObject({ status: "finished", scored: 3, remaining: 0, batches: 2 });

    const preds = (await predictionsOf([p.plain, p.future, p.newVersion])).filter((x) => x.modelVersion === "v1.2" && (x.parts as { trigger?: string }).trigger === "backlog");
    expect(preds).toHaveLength(3);
    for (const pred of preds) expect(pred.parts).toMatchObject({ context: "backtest", trigger: "backlog", webSearch: false });
    expect(preds.find((x) => x.promoId === p.newVersion)?.versionId).toBe((await tenantDb(ids.org).promo.findUniqueOrThrow({ where: { id: p.newVersion } })).currentVersionId);
    // Each prediction is audited by the pipeline; the run summary on the platform log.
    const orgAudit = await platformTx((tx) => tx.auditLog.findMany({ where: { organizationId: ids.org, action: "promo_prediction.created" } }));
    expect(orgAudit.length).toBeGreaterThanOrEqual(3);
    const state = await readRunState();
    const platformAudit = await db.platformAuditLog.findMany({ where: { targetType: "job", targetId: "promo-model.score-unscored", metadata: { path: ["runId"], equals: state!.runId } } });
    expect(new Set(platformAudit.map((a) => a.action))).toEqual(new Set(["promo_model.score_unscored.started", "promo_model.score_unscored.finished"]));

    // A new run finds nothing left and calls no reader.
    runStructured.mockClear();
    const again = (await runScoreUnscored({ trigger: "manual", organizationIds: scope() })) as { status: string; scored: number };
    expect(again).toMatchObject({ status: "finished", scored: 0 });
    expect(runStructured).not.toHaveBeenCalled();
    expect((await predictionsOf([p.plain, p.future, p.newVersion])).filter((x) => (x.parts as { trigger?: string }).trigger === "backlog")).toHaveLength(3);
  });

  it("stops at the spend cap and only resumes with a new manual run", async () => {
    await resetRun();
    await db.platformSetting.update({ where: { key: SCORE_UNSCORED_SETTING }, data: { value: { capUsd: 1, batchSize: 10 } } });
    for (const n of ["c1", "c2", "c3", "c4"]) p[n] = (await makePromo(n)).id;
    const started: string[] = [];
    const score = vi.fn(async (input: { promoId: string; trigger: string; forceContext?: string; onUsage?: ((u: { part: string; model: string; inputTokens: number; outputTokens: number; costUsd: number | null }) => void) | null }) => {
      started.push(input.promoId);
      expect(input).toMatchObject({ trigger: "backlog", forceContext: "backtest" });
      await new Promise((resolve) => setTimeout(resolve, 5));
      input.onUsage?.({ part: "r1", model: "claude-opus-5-5", inputTokens: 0, outputTokens: 0, costUsd: 0.4 });
      return { status: "ok" as const, predictionId: "x" };
    });
    const r = (await runScoreUnscored({ trigger: "manual", organizationIds: scope(), score, estimateUsd: 0.4 })) as { status: string; scored: number; costUsd: number; batch: { stoppedBy: string } };
    expect(r).toMatchObject({ status: "stopped_cap", scored: 2, batch: { stoppedBy: "cap" } });
    expect(r.costUsd).toBeLessThanOrEqual(1);
    expect(started).toHaveLength(2);
    // Stopped: scheduled slots do nothing until someone starts a new run.
    expect(await runScoreUnscored({ trigger: "schedule", organizationIds: scope(), score })).toEqual({ idle: expect.any(String) });
    expect(score).toHaveBeenCalledTimes(2);
    const audit = await db.platformAuditLog.findFirst({ where: { action: "promo_model.score_unscored.stopped_cap", metadata: { path: ["runId"], equals: (await readRunState())!.runId } } });
    expect(audit).not.toBeNull();
  });

  it("a failed promo is reported with its reason and not retried in the same run", async () => {
    await resetRun();
    await db.platformSetting.update({ where: { key: SCORE_UNSCORED_SETTING }, data: { value: { capUsd: 150, batchSize: 1 } } });
    const score = vi.fn(async () => ({ status: "failed" as const, reason: "The full reading failed: timeout" }));
    const r = (await runScoreUnscored({ trigger: "manual", organizationIds: scope(), score, estimateUsd: 0.1 })) as { failed: number; remaining: number; failures: { reason: string }[] };
    expect(r.failed).toBe(1);
    expect(r.failures[0]!.reason).toMatch(/timeout/);
    const tried = (score.mock.calls as unknown as [{ promoId: string }][]).map(([i]) => i.promoId);
    const next = (await runScoreUnscored({ trigger: "schedule", organizationIds: scope(), score })) as { failed: number };
    expect(next.failed).toBe(2);
    const all = (score.mock.calls as unknown as [{ promoId: string }][]).map(([i]) => i.promoId);
    expect(new Set(all).size).toBe(all.length);
    expect(all.slice(0, tried.length)).toEqual(tried);
  });
});
