import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma } from "@pubcommand/db";
import { STORED_OPENING_ROWS, STORED_R2_LINES } from "./readers/fixtures";

/**
 * Copy lab actions against the local database with the AI mocked: permissions, the comparison run (lead + second
 * reading per variant, two shuffled judge runs), reuse of stored readings by copy hash, the winner, and the audit log.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const runStructured = vi.fn();
vi.mock("@pubcommand/ai", async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), runStructured: (...a: unknown[]) => runStructured(...a), aiConfigured: () => true }));

class Redirect extends Error {}
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));
const pending: (() => unknown)[] = [];
vi.mock("next/server", () => ({ after: (fn: () => unknown) => pending.push(fn) }));

const ids = { org: "", plan: "", brand: "", user: "" };
const allowed = new Set<string>();
vi.mock("../promos/guard", () => ({
  promoAction: async (permission: string, back = "/promo-studio") => {
    if (!allowed.has(permission)) throw new Redirect(`${back}?error=You do not have permission.`);
    return { resolved: { id: ids.org }, brand: { id: ids.brand, name: "Test Trader" }, auth: { user: { id: ids.user } } };
  },
}));

const { createComparison, recordSplitTestWinner } = await import("./copy-lab-actions");
const { loadComparison } = await import("./copy-lab-data");

const usage = { model: "claude-opus-5-5", inputTokens: 1000, outputTokens: 100, cacheReadTokens: 0 };
const strip = (line: string) => {
  const { n: _n, ...a } = JSON.parse(line) as Record<string, unknown>;
  return a;
};
const LEAD = (() => {
  const [, ...v] = STORED_OPENING_ROWS[0]!.split(" ");
  const keys = ["new", "one", "hook", "spec", "event", "emo", "cred", "big", "topic"];
  return { ...Object.fromEntries(keys.map((k, i) => [k, Number(v[i])])), type: v[9], fmt: v[10], gut: Number(v[11]) };
})();

/** The judge puts promo numbers in reverse order on its first call and forward order on its second. */
let judgeCalls = 0;
function answerFor(request: { schema: { properties: Record<string, { items?: { enum?: number[] } }> }; system: string }) {
  const p = request.schema.properties;
  if ("ranking" in p) {
    const n = p.ranking!.items!.enum!.length;
    judgeCalls += 1;
    const nums = Array.from({ length: n }, (_, i) => i + 1);
    return { ranking: judgeCalls % 2 ? nums.reverse() : nums, confidence: 3, why_top: "Clear idea", why_bottom: "Vague" };
  }
  if ("x_effort" in p) return strip(STORED_R2_LINES[0]!);
  if ("gut" in p) return { ...LEAD, hook: request.system.includes("800-1,000") ? LEAD.hook : 0 };
  throw new Error("unexpected request");
}

const suffix = randomBytes(4).toString("hex");
const db = rawPrisma();
const COPY = (w: string) => `Dear Reader,\n\nA forgotten ${w} company is about to change how America buys power ${suffix}. ${"Here is why this small firm could soar as the grid is rebuilt. ".repeat(140)}`;

function form(fields: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}
async function expectRedirect(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof Redirect) return e.message;
    throw e;
  }
  throw new Error("expected a redirect");
}
async function flush() {
  while (pending.length) await pending.shift()!();
}

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `cl-${suffix}`, name: "Copy lab test", seatLimit: 5, monthlyPriceCents: 0 } });
  const org = await db.organization.create({ data: { name: `CL ${suffix}`, slug: `cl-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const brand = await db.brand.create({ data: { organizationId: org.id, name: "Test Trader", slug: `cl-${suffix}`, niche: "finance" } });
  const user = await db.user.create({ data: { email: `cl-${suffix}@example.com`, name: "Copy Chief" } });
  Object.assign(ids, { org: org.id, plan: plan.id, brand: brand.id, user: user.id });
});

afterAll(async () => {
  await platformTx((tx) => tx.promoReading.deleteMany({ where: { orgId: ids.org } }));
  await db.organization.deleteMany({ where: { id: ids.org } });
  await db.user.deleteMany({ where: { id: ids.user } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

beforeEach(() => {
  allowed.clear();
  pending.length = 0;
  judgeCalls = 0;
  runStructured.mockReset();
  runStructured.mockImplementation(async (request) => ({ status: "ok", data: answerFor(request), usage }));
});

const newComparison = () =>
  form({ title: "TPU leads", product: "TPU", bucket: "front_end", mailMonth: "2020-01", count: "2", label_0: "The 3:58 trade", text_0: COPY("copper"), label_1: "Iron Gate", text_1: COPY("nickel") });

describe("Copy lab actions", () => {
  it("needs promo.write to start a comparison or record a winner", async () => {
    allowed.add("promo.read");
    expect(await expectRedirect(createComparison(newComparison()))).toMatch(/copy-lab\?error=You do not have permission/);
    expect(await expectRedirect(recordSplitTestWinner(form({ comparisonId: randomBytes(16).toString("hex"), winner: "A" })))).toMatch(/error=You do not have permission/);
    expect(await db.copyLabComparison.count({ where: { organizationId: ids.org } })).toBe(0);
    expect(runStructured).not.toHaveBeenCalled();
  });

  it("rejects fewer than two variants", async () => {
    allowed.add("promo.write");
    const f = newComparison();
    f.set("text_1", "");
    expect(decodeURIComponent(await expectRedirect(createComparison(f)))).toMatch(/at least 2 variants/);
  });

  let comparisonId = "";

  it("ranks the variants, saves readings and the comparison, and audits it", async () => {
    allowed.add("promo.write");
    const to = await expectRedirect(createComparison(newComparison()));
    comparisonId = /copy-lab\/([0-9a-f-]{36})/.exec(to)![1]!;
    await flush();

    const calls = (key: string) => runStructured.mock.calls.filter(([r]) => key in (r as { schema: { properties: object } }).schema.properties);
    expect(calls("gut")).toHaveLength(4); // a lead reading, twice, per variant
    expect(calls("x_effort")).toHaveLength(4);
    expect(calls("ranking")).toHaveLength(2);
    // Past mail month: no web search for the second reading.
    expect(calls("x_effort").every(([r]) => (r as { webSearch?: unknown }).webSearch === undefined)).toBe(true);
    // The lead reading reads the lead (800-1,000 words), not the 170-word opening.
    expect((calls("gut")[0]![0] as { system: string }).system).toContain("800-1,000");
    // Firewall: no labels, titles or results in any request.
    const sent = JSON.stringify(runStructured.mock.calls.map(([r]) => ({ system: (r as { system: string }).system, input: (r as { input: unknown }).input })));
    expect(sent).not.toMatch(/3:58 trade|Iron Gate|TPU leads|pullRank|pull_rank/);

    const data = (await loadComparison(ids.org, ids.brand, comparisonId))!;
    expect(data.status.kind).toBe("done");
    expect(data.run1.order).toHaveLength(2);
    expect(data.run2.order).toHaveLength(2);
    // The judge's two runs disagree on the top variant (reverse vs forward order of a shuffled group) or agree;
    // either way tooClose follows the stored top picks.
    expect(data.row.tooClose).toBe(data.run1.order![0] !== data.run2.order![0]);
    for (const v of data.variants) {
      expect(v.copyHash).toMatch(/^[0-9a-f]{64}$/);
      expect(v.readingIds.lead).toHaveLength(2);
      expect(v.readingIds.r2).toHaveLength(2);
      expect(v.result?.band).toMatch(/^(low|middle|high)$/);
      expect(v.result?.bandSource).toBe("copy");
      expect(v.result?.separators.length).toBeLessThanOrEqual(3);
    }
    expect(data.variants.map((v) => v.result!.rank).sort()).toEqual([1, 2]);

    const readings = await platformTx((tx) => tx.promoReading.findMany({ where: { orgId: ids.org } }));
    expect(readings.filter((r) => r.part === "lead")).toHaveLength(4);
    expect(readings.filter((r) => r.part === "h2h")).toHaveLength(2);
    const audit = await db.auditLog.findFirst({ where: { organizationId: ids.org, action: "copy_lab_comparison.created" } });
    expect(audit).toMatchObject({ targetType: "copy_lab_comparison", targetId: comparisonId, actorId: ids.user });
    expect(JSON.stringify(audit!.metadata)).not.toMatch(/Dear Reader/);
  });

  it("reuses stored readings for the same copy", async () => {
    allowed.add("promo.write");
    await expectRedirect(createComparison(newComparison()));
    await flush();
    const calls = (key: string) => runStructured.mock.calls.filter(([r]) => key in (r as { schema: { properties: object } }).schema.properties);
    expect(calls("gut")).toHaveLength(0);
    expect(calls("x_effort")).toHaveLength(0);
    expect(calls("ranking")).toHaveLength(2);
  });

  it("records the split-test winner with the date", async () => {
    allowed.add("promo.write");
    expect(await expectRedirect(recordSplitTestWinner(form({ comparisonId, winner: "B" })))).toContain(`copy-lab/${comparisonId}?notice=`);
    const row = await db.copyLabComparison.findUnique({ where: { id: comparisonId } });
    expect(row?.splitTestWinner).toBe("B");
    expect(row?.recordedAt).toBeInstanceOf(Date);
    const audit = await db.auditLog.findFirst({ where: { organizationId: ids.org, action: "copy_lab_comparison.winner_recorded", targetId: comparisonId } });
    expect(audit?.targetType).toBe("copy_lab_comparison");
    expect(decodeURIComponent(await expectRedirect(recordSplitTestWinner(form({ comparisonId, winner: "Z" }))))).toMatch(/Pick one of the variants/);
  });
});
