import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma } from "@pubcommand/db";
import type { AgentContext } from "./context";
import { ToolError } from "./tool-kit";
import { toolOffered } from "./tools";

/**
 * Promo Model agent tools against the local database, with the scoring pipeline's start mocked: promo_model_score is an
 * admin action (refused without "Can make admin changes", audited with its reason, respects the pipeline's guard), and
 * promo_model_get returns the view without copy text or money.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const startScoring = vi.fn();
const scoringState = vi.fn();
vi.mock("../promo-model/pipeline", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  startScoring: (...a: unknown[]) => startScoring(...a),
  scoringState: (...a: unknown[]) => scoringState(...a),
}));
const pending: (() => unknown)[] = [];
vi.mock("next/server", () => ({ after: (fn: () => unknown) => pending.push(fn) }));

const { PROMO_MODEL_TOOLS } = await import("./promo-model-tools");

const suffix = randomBytes(4).toString("hex");
const db = rawPrisma();
const ids = { org: "", plan: "", brand: "", user: "", promo: "", version: "" };
const tool = (name: string) => PROMO_MODEL_TOOLS.find((t) => t.name === name)!;
const ctx = (allowAdminActions: boolean, scope: "platform" | "organization" = "platform") =>
  ({
    scope,
    allowAdminActions,
    level: allowAdminActions ? "platform_admin" : "platform_viewer", effects: allowAdminActions ? ["read", "write", "delete", "admin"] : ["read"],
    organization: { id: ids.org, slug: `pm-${suffix}`, name: "PM" },
    brands: scope === "organization" ? [{ id: ids.brand, name: "Test Trader", slug: `pm-${suffix}` }] : [],
    subject: { entitledModuleIds: ["promo-studio"], grants: [] },
    agent: { id: "agent", name: "Test agent", platform: "claude", userId: ids.user, ownerUserId: ids.user },
  }) as unknown as AgentContext;

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `pm-${suffix}`, name: "Promo model tools test", seatLimit: 5, monthlyPriceCents: 0 } });
  const org = await db.organization.create({ data: { name: `PM ${suffix}`, slug: `pm-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const brand = await db.brand.create({ data: { organizationId: org.id, name: "Test Trader", slug: `pm-${suffix}`, niche: "finance" } });
  const user = await db.user.create({ data: { email: `pm-${suffix}@example.com`, name: "Agent owner" } });
  const promo = await db.promo.create({ data: { organizationId: org.id, brandId: brand.id, title: "Grid promo", sourceText: "SECRET COPY TEXT ".repeat(50), promoCode: "TPU-123", bucket: "front_end", pricePoint: 49 } });
  const version = await db.promoVersion.create({ data: { organizationId: org.id, brandId: brand.id, promoId: promo.id, label: "Original", status: "live", source: "pasted", text: "SECRET COPY TEXT", copyHash: `h-${suffix}`, isPrimary: true } });
  const prediction = await platformTx((tx) =>
    tx.promoPrediction.create({
      data: {
        orgId: org.id, promoId: promo.id, versionId: version.id, product: "TPU", bucket: "front_end", copyHash: `h-${suffix}`, modelVersion: "v1", rubricVersions: {}, readerModels: {},
        scoreFinal: 0.7, scoreCopy: 0.6, scoreProductAvg: 0.5, scoreH2h: 0.4, percentile: 0.72, band: "high",
        parts: { mode: "copy_only", copy: { percentile: 0.72 }, context: "backtest" }, pullRank: 0.8, pullMeasuredAt: new Date("2026-01-01T00:00:00Z"),
      },
    }),
  );
  await db.promo.update({ where: { id: promo.id }, data: { currentVersionId: version.id, currentPredictionId: prediction.id } });
  Object.assign(ids, { org: org.id, plan: plan.id, brand: brand.id, user: user.id, promo: promo.id, version: version.id });
});

afterAll(async () => {
  // Platform audit rows are append-only and stay.
  await platformTx((tx) => tx.promoPrediction.deleteMany({ where: { orgId: ids.org } }));
  await db.organization.deleteMany({ where: { id: ids.org } });
  await db.user.deleteMany({ where: { id: ids.user } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

beforeEach(() => {
  pending.length = 0;
  startScoring.mockReset();
  scoringState.mockReset();
  scoringState.mockReturnValue(null);
});

describe("promo_model_score", () => {
  it("is only for platform agents with admin changes (never BrainChat or organization agents)", async () => {
    const score = tool("promo_model_score");
    expect(score.effect).not.toBe("read");
    expect(toolOffered(ctx(false), score)).toBe(false);
    expect(toolOffered(ctx(true, "organization"), score)).toBe(false);
    expect(toolOffered(ctx(true), score)).toBe(true);
    await expect(score.run(ctx(false), { organization: `pm-${suffix}`, promo_id: ids.promo, reason: "Backtest check" })).rejects.toBeInstanceOf(ToolError);
    expect(startScoring).not.toHaveBeenCalled();
  });

  it("needs a reason, starts a score_now run and writes the audit row", async () => {
    const score = tool("promo_model_score");
    await expect(score.run(ctx(true), { organization: `pm-${suffix}`, promo_id: ids.promo })).rejects.toThrow(/reason/);
    startScoring.mockReturnValue(Promise.resolve({ status: "ok", predictionId: "x" }));
    const out = (await score.run(ctx(true), { organization: `pm-${suffix}`, promo_id: ids.promo, version_id: ids.version, reason: "Backtest the grid promo" })).data as { started: boolean; state: { state: string } };
    expect(out.started).toBe(true);
    expect(out.state.state).toBe("running");
    expect(startScoring).toHaveBeenCalledWith(expect.objectContaining({ organizationId: ids.org, brandId: ids.brand, promoId: ids.promo, versionId: ids.version, trigger: "score_now" }));
    expect(pending).toHaveLength(1);
    const audit = await platformTx((tx) => tx.platformAuditLog.findFirst({ where: { actorId: ids.user, action: "promo_model.score_requested" } }));
    expect(audit).toMatchObject({ targetType: "promo", targetId: ids.promo });
    expect(audit!.metadata).toMatchObject({ organizationId: ids.org, reason: "Backtest the grid promo" });
  });

  it("returns started false when the promo is already being scored", async () => {
    startScoring.mockReturnValue(null);
    scoringState.mockReturnValue({ state: "running", step: "Reading the copy", startedAt: "2026-11-30T00:00:00Z" });
    const out = (await tool("promo_model_score").run(ctx(true), { organization: `pm-${suffix}`, promo_id: ids.promo, reason: "Second try here" })).data as { started: boolean; state: { step: string } };
    expect(out).toMatchObject({ started: false, state: { step: "Reading the copy" } });
  });

  it("refuses a version of another promo", async () => {
    await expect(tool("promo_model_score").run(ctx(true), { organization: `pm-${suffix}`, promo_id: ids.promo, version_id: "00000000-0000-4000-8000-000000000000", reason: "Wrong version" })).rejects.toThrow(/no version/);
    expect(startScoring).not.toHaveBeenCalled();
  });
});

describe("promo_model_get", () => {
  it("returns the view shape without copy text or money", async () => {
    const get = tool("promo_model_get");
    expect(get.effect).toBe("read");
    expect(toolOffered(ctx(false), get)).toBe(true);
    const data = (await get.run(ctx(false), { organization: `pm-${suffix}`, promo_id: ids.promo })).data as Record<string, unknown>;
    expect(data).toMatchObject({
      promo_id: ids.promo,
      bucket: "front_end",
      prediction: { band: "high", percentile: 72, context: "backtest", mode: "copy_only", model_version: "v1", result: { pull_rank_pct: 80, landed_in_band: true } },
      scoring: { state: "done" },
      versions: [{ id: ids.version, label: "Original", status: "live", band: "high" }],
    });
    expect(Array.isArray(data.copy_factors)).toBe(true);
    expect((data.codes as { code: string }[]).map((c) => c.code)).toContain("TPU-123");
    const json = JSON.stringify(data);
    expect(json).not.toMatch(/SECRET COPY TEXT/);
    expect(json).not.toMatch(/revenue|sales|price_point|pricePoint|orders/i);
  });

  it("organization agents need promo.read and stay in their own organization", async () => {
    const get = tool("promo_model_get");
    expect(toolOffered(ctx(false, "organization"), get)).toBe(false);
    await expect(get.run(ctx(false, "organization"), { promo_id: ids.promo })).rejects.toThrow(/permission/);
    await expect(get.run(ctx(false, "organization"), { organization: "someone-else", promo_id: ids.promo })).rejects.toThrow(/own organization/);
  });
});
