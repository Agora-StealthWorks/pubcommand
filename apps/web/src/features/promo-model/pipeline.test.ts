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
vi.mock("@pubcommand/ai", async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), runStructured: (...a: unknown[]) => runStructured(...a), aiConfigured: () => true }));

const { bucketOf, cleanForModel, isLate, productOf, r2Key, scorePromoVersion, scoringState } = await import("./pipeline");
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
});

describe("scorePromoVersion", () => {
  let first = { promoId: "", predictionId: "" };

  it("scores a promo blind and freezes a prediction", async () => {
    const promo = await makePromo({ promoCode: code("main"), mailMonth: new Date("2027-02-01T00:00:00Z") });
    const out = await scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: promo.id, actorId: null, current: true });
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
    expect(prediction).toMatchObject({ orgId: ids.org, promoId: promo.id, product: "TPU", bucket: "front_end", late: false, modelVersion: "v1", codeKey: code("main").replace("-", "") });
    expect(["low", "middle", "high"]).toContain(prediction.band);
    expect(prediction.percentile).toBeGreaterThanOrEqual(0);
    expect(prediction.readingIds).toHaveLength(8);
    expect((prediction.parts as { headToHead: { groupSize: number } }).headToHead.groupSize).toBeGreaterThanOrEqual(3);
    expect((prediction.rubricVersions as Record<string, string>).r2).toBe("r2-v1+web");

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
    const out = await scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: first.promoId, actorId: null, current: true });
    expect(out.status).toBe("ok");
    expect(runStructured).not.toHaveBeenCalled();
    const rows = await platformTx((tx) => tx.promoPrediction.findMany({ where: { promoId: first.promoId }, orderBy: { scoredAt: "asc" } }));
    expect(rows).toHaveLength(2);
    expect([...rows[1]!.readingIds].sort()).toEqual([...rows[0]!.readingIds].sort());
    expect(rows[1]!.scoreFinal).toBeCloseTo(rows[0]!.scoreFinal, 9);
    expect(await platformTx((tx) => tx.promoReading.count({ where: { promoId: first.promoId } }))).toBe(8);
    // The automatic run after a review skips copy that already has a prediction.
    expect(await scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: first.promoId, actorId: null, current: true, skipIfScored: true })).toMatchObject({ status: "skipped" });
  });

  it("flags a promo scored after its code's first sale as late, with no web search", async () => {
    await platformTx((tx) => tx.salesRecord.create({ data: { saleDate: new Date("2026-10-05T00:00:00Z"), creativeCode: code("late"), vendor: "List A", pubType: "Front-End", orders: 3, mailDate: new Date("2026-10-01T00:00:00Z") } }));
    const promo = await makePromo({ promoCode: code("late"), sourceText: `${COPY}\n\nP.S. Act now.` });
    const out = await scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: promo.id, actorId: null, current: true });
    expect(out.status).toBe("ok");
    const p = await platformTx((tx) => tx.promoPrediction.findUniqueOrThrow({ where: { id: (out as { predictionId: string }).predictionId } }));
    expect(p.late).toBe(true);
    // The mail month comes from Reporting's mail date.
    expect(p.mailMonth?.toISOString().slice(0, 7)).toBe("2026-10");
    expect((calls("x_effort")[0]![0] as { webSearch?: unknown }).webSearch).toBeUndefined();
  });

  it("transcribes a scanned PDF into a vision_transcript version", async () => {
    const promo = await makePromo({ inputType: "scanned-pdf", sourceText: "", promoCode: null, promoType: "Backend VSL" });
    await tenantDb(ids.org).promoFile.create({ data: { organizationId: ids.org, promoId: promo.id, kind: "source", filename: "scan.pdf", mimeType: "application/pdf", size: 9, data: new Uint8Array(Buffer.from("%PDF-1.4\n")) } });
    const out = await scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: promo.id, actorId: null, current: false });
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
  });

  it("fails clearly without a bucket", async () => {
    const promo = await makePromo({ promoType: null });
    expect(await scorePromoVersion({ organizationId: ids.org, brandId: ids.brand, promoId: promo.id, actorId: null, current: true })).toMatchObject({ status: "failed" });
    expect(scoringState(promo.id)).toMatchObject({ state: "failed" });
    expect(runStructured).not.toHaveBeenCalled();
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
