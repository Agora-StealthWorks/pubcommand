import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma } from "@pubcommand/db";
import { computePulls, type PullSaleRow } from "./pull";
import { runPromoModelPull } from "./run-pull";

/**
 * The nightly same-list pull against the database: the SQL windowing must give the same pulls as pull.ts,
 * frozen 30-day rows are written once, and predictions made before the first sale get the pull rank.
 * Empties sales_records, sales_captures and promo_pulls (as the Reporting tests do; CI's database is throwaway).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const rows = JSON.parse(readFileSync(new URL("./fixtures/pull-rows.json", import.meta.url), "utf8")) as PullSaleRow[];
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

async function clear() {
  await platformTx(async (tx) => {
    await tx.salesRecord.deleteMany({});
    await tx.salesCapture.deleteMany({});
    await tx.promoPull.deleteMany({ where: { source: "reporting" } });
    await tx.promoPrediction.deleteMany({ where: { copyHash: "run-pull-test" } });
  });
}

const prediction = (codeKey: string, scoredAt: Date, late: boolean) => ({
  codeKey,
  product: "FX",
  bucket: "front_end",
  scoredAt,
  copyHash: "run-pull-test",
  modelVersion: "v1",
  rubricVersions: {},
  readerModels: {},
  scoreFinal: 0,
  scoreCopy: 0,
  scoreProductAvg: 0,
  scoreH2h: 0,
  percentile: 0.5,
  band: "middle",
  parts: {},
  late,
});

describe("promo-model.pull", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    await clear();
    await platformTx((tx) =>
      tx.salesRecord.createMany({
        data: rows.map((row) => ({
          saleDate: day(row.saleDate),
          creativeCode: row.creativeCode,
          vendor: row.vendor,
          pubType: row.pubType,
          orders: row.orders,
          revenueCents: BigInt(Math.round(row.revenue * 100)),
          mailDate: row.mailDate ? day(row.mailDate) : null,
        })),
      }),
    );
  });

  afterAll(clear);

  it("saves the same pulls as pull.ts, freezes them once and fills early predictions", async () => {
    const want = computePulls(rows);
    const early = await platformTx((tx) => tx.promoPrediction.create({ data: prediction("FX001", day("2024-12-01"), false) }));
    const late = await platformTx((tx) => tx.promoPrediction.create({ data: prediction("FX002", day("2025-12-01"), true) }));

    const first = await runPromoModelPull({ now: new Date("2025-07-21T04:00:00Z") });
    expect(first.current).toBe(want.length);
    expect(first.frozenNew).toBe(want.length);
    expect(first.predictionsFilled).toBe(1);

    const saved = await platformTx((tx) => tx.promoPull.findMany({ where: { kind: "current", source: "reporting" } }));
    const byKey = new Map(saved.map((row) => [`${row.bucket}:${row.codeKey}`, row]));
    for (const pull of want) {
      const row = byKey.get(`${pull.bucket}:${pull.codeKey}`)!;
      expect(row, pull.codeKey).toBeDefined();
      expect(Math.abs(row.pull - pull.pull)).toBeLessThan(1e-6);
      expect(row.pullRank).toBeCloseTo(pull.pullRank, 9);
      expect(row.lists).toBe(pull.lists);
      expect(row.firstSale.toISOString().slice(0, 10)).toBe(pull.firstSale);
      expect(row.mailMonth?.toISOString().slice(0, 10) ?? null).toBe(pull.mailMonth);
      expect(row.isRerun).toBe(pull.isRerun);
    }

    // Again: current rows are replaced, frozen rows stay as they were, filled predictions are not touched.
    const second = await runPromoModelPull({ now: new Date("2025-07-22T04:00:00Z") });
    expect(second.frozenNew).toBe(0);
    expect(second.predictionsFilled).toBe(0);
    const counts = await platformTx(async (tx) => ({
      current: await tx.promoPull.count({ where: { kind: "current", source: "reporting" } }),
      frozen: await tx.promoPull.count({ where: { kind: "frozen30", source: "reporting" } }),
      frozenAt: (await tx.promoPull.findFirstOrThrow({ where: { kind: "frozen30", source: "reporting" } })).computedAt.toISOString(),
    }));
    expect(counts).toEqual({ current: want.length, frozen: want.length, frozenAt: "2025-07-21T04:00:00.000Z" });

    const after = await platformTx((tx) => tx.promoPrediction.findMany({ where: { id: { in: [early.id, late.id] } } }));
    const earlyRow = after.find((row) => row.id === early.id)!;
    expect(earlyRow.pullRank).toBeCloseTo(want.find((p) => p.codeKey === "FX001" && p.bucket === "front_end")!.pullRank, 9);
    expect(earlyRow.pullMeasuredAt?.toISOString()).toBe("2025-07-21T04:00:00.000Z");
    expect(after.find((row) => row.id === late.id)!.pullRank).toBeNull();
  });

  it("never fills a prediction of a promo that is not graded now (Pro), even from a result frozen earlier", async () => {
    const db = rawPrisma();
    const tag = `rp${Date.now().toString(36)}`;
    const plan = await db.plan.create({ data: { key: tag, name: "Pull test", seatLimit: 1, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `Pull House ${tag}`, slug: tag, planId: plan.id, seatLimit: 1 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: `Pull Brand ${tag}`, slug: tag, niche: "finance" } });
    try {
      // Stored as its publication's type decided: no bucket (an own-group type such as Pro).
      const promo = await platformTx((tx) => tx.promo.create({ data: { organizationId: org.id, brandId: brand.id, title: "Pro promo", bucket: null, bucketSource: "publication" } }));
      const frozen = await platformTx((tx) => tx.promoPull.findFirstOrThrow({ where: { kind: "frozen30", source: "reporting", bucket: "front_end" } }));
      const early = await platformTx((tx) => tx.promoPrediction.create({ data: { ...prediction(frozen.codeKey, day("2020-01-01"), false), promoId: promo.id } }));
      const run = await runPromoModelPull({ now: new Date("2025-07-22T05:00:00Z") });
      expect(run.predictionsFilled).toBe(0);
      expect((await platformTx((tx) => tx.promoPrediction.findUniqueOrThrow({ where: { id: early.id } }))).pullRank).toBeNull();
    } finally {
      await platformTx((tx) => tx.promo.deleteMany({ where: { organizationId: org.id } }));
      await db.brand.deleteMany({ where: { id: brand.id } });
      await db.organization.deleteMany({ where: { id: org.id } });
      await db.plan.deleteMany({ where: { id: plan.id } });
    }
  });

  it("takes the mail month from Reporting's earliest mail_date (any row of the code) and flags re-runs; frozen rows stay", async () => {
    const want = computePulls(rows);
    const target = want.find((p) => !p.isRerun)!;
    expect(target).toBeDefined();
    const frozenBefore = await platformTx((tx) => tx.promoPull.findFirstOrThrow({ where: { kind: "frozen30", source: "reporting", codeKey: target.codeKey, bucket: target.bucket } }));
    // An earlier mailing of the same code (spelled differently, on a row with no list): 4 months before its first sale.
    const first = new Date(`${target.firstSale}T00:00:00Z`);
    const early = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() - 4, 1));
    await platformTx((tx) =>
      tx.salesRecord.create({ data: { saleDate: first, creativeCode: ` ${target.creativeCode.toLowerCase()} `, vendor: "", pubType: "Front-End", orders: 0, revenueCents: 0n, mailDate: early } }),
    );
    await runPromoModelPull({ now: new Date("2025-07-23T04:00:00Z") });
    const current = await platformTx((tx) => tx.promoPull.findFirstOrThrow({ where: { kind: "current", source: "reporting", codeKey: target.codeKey, bucket: target.bucket } }));
    expect(current.mailMonth?.toISOString().slice(0, 10)).toBe(early.toISOString().slice(0, 10));
    // First sale more than 60 days after the mail month: a re-run.
    expect(current.isRerun).toBe(true);
    // The frozen 30-day row is never rewritten (its mail month and re-run flag stay as first saved).
    const frozenAfter = await platformTx((tx) => tx.promoPull.findFirstOrThrow({ where: { id: frozenBefore.id } }));
    expect({ mailMonth: frozenAfter.mailMonth, isRerun: frozenAfter.isRerun, computedAt: frozenAfter.computedAt }).toEqual({ mailMonth: frozenBefore.mailMonth, isRerun: frozenBefore.isRerun, computedAt: frozenBefore.computedAt });
  });
});
