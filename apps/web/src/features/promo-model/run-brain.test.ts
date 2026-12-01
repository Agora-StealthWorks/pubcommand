import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma } from "@pubcommand/db";
import { mainBrain } from "../main-brain/db";
import { CORRECTIONS_KEY, MODEL_CARD_KEY, PROMO_MODEL_FOLDER, ruleKey, trackingKey } from "./brain-notes";
import { RULES } from "./rules";
import { ensurePromoModelNotes, loadPastResults, loadTracking, runPromoModelBrain } from "./run-brain";

/**
 * The promo-model.brain job against the database: it writes the Promo model notes with stable keys, a rerun updates
 * instead of duplicating, and a note staff edited is kept. Creates its own predictions and readings.
 * Real promo-model:* Master Brain notes are moved aside first (their keys get a backup prefix, so ids, slugs and
 * attachments stay) and put back afterwards; only the notes this test wrote are removed.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const HASH = `run-brain-test-${suffix}`;
const NOW = new Date("2026-11-30T12:00:00Z");

const BACKUP = `run-brain-backup-${suffix}:`;

/** Move the real promo-model:* notes aside (raw SQL, so updated_at is untouched). */
async function backUpNotes() {
  await mainBrain((tx) => tx.$executeRaw`UPDATE main_brain_notes SET key = ${BACKUP} || key WHERE key LIKE 'promo-model:%'`);
}

/** Remove the notes this test wrote and put the real ones back. */
async function restoreNotes() {
  await mainBrain(async (tx) => {
    await tx.mainBrainNote.deleteMany({ where: { key: { startsWith: "promo-model:" } } });
    await tx.$executeRaw`UPDATE main_brain_notes SET key = substr(key, ${BACKUP.length + 1}::int) WHERE key LIKE ${`${BACKUP}%`}`;
  });
}

describe("promo-model.brain", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    await backUpNotes();
    await platformTx(async (tx) => {
      for (let i = 0; i < 8; i += 1) {
        const reading = await tx.promoReading.create({ data: { copyHash: `${HASH}-${i}`, part: "r1", rubricVersion: "r1-v1", readerModel: "test", answers: { l_hook: i % 4, strongest: "text" } } });
        await tx.promoPrediction.create({
          data: {
            codeKey: `RB${suffix}${i}`.toUpperCase(),
            creativeCode: `RB-${suffix}-${i}`,
            product: "RBT",
            bucket: i % 2 ? "back_end" : "front_end",
            scoredAt: new Date("2026-11-02T00:00:00Z"),
            mailMonth: new Date("2026-11-01T00:00:00Z"),
            copyHash: HASH,
            modelVersion: "v1",
            rubricVersions: {},
            readerModels: {},
            scoreFinal: i / 8,
            scoreCopy: i / 8,
            scoreProductAvg: 0.5,
            scoreH2h: 0,
            percentile: i / 8,
            band: i < 3 ? "low" : i < 6 ? "middle" : "high",
            parts: { context: "pre_mail" },
            late: i === 7,
            readingIds: [reading.id],
          },
        });
      }
      // Fill pull ranks the way the pull job does (the freeze trigger allows only these columns).
      await tx.$executeRaw`UPDATE promo_predictions SET pull_rank = 0.5, pull_measured_at = ${new Date("2026-11-25T00:00:00Z")} WHERE copy_hash = ${HASH} AND late = false`;
    });
  });

  afterAll(async () => {
    await restoreNotes();
    await platformTx(async (tx) => {
      await tx.promoPrediction.deleteMany({ where: { copyHash: HASH } });
      await tx.promoReading.deleteMany({ where: { copyHash: { startsWith: HASH } } });
    });
  });

  it("loads the live report without counting late predictions", async () => {
    const view = await loadTracking({ now: NOW });
    expect(view.report.month).toBe("2026-11");
    expect(view.report.measured).toBeGreaterThanOrEqual(7);
    expect(view.report.rolling.all.status === "not_enough" || view.report.measured >= 30).toBe(true);
    expect(view.evidence.get("hook")?.key).toBe("l_hook");
  });

  it("writes every note once, in the Promo model folder, and updates in place on a rerun", async () => {
    const first = await runPromoModelBrain({ now: NOW });
    const total = RULES.length + 3;
    expect(first.created + first.updated + first.unchanged + first.kept).toBe(total);
    expect(first.modelCardId).toBeTruthy();
    const notes = await mainBrain((tx) => tx.mainBrainNote.findMany({ where: { key: { startsWith: "promo-model:" } }, select: { key: true, folder: true, source: true, body: true } }));
    expect(notes).toHaveLength(total);
    expect(notes.every((note) => note.folder === PROMO_MODEL_FOLDER && note.source === "promo-model")).toBe(true);
    expect(notes.map((note) => note.key)).toEqual(expect.arrayContaining([MODEL_CARD_KEY, CORRECTIONS_KEY, ruleKey("hook"), trackingKey("2026-11")]));
    expect(notes.some((note) => note.body.includes("$"))).toBe(false);

    const second = await runPromoModelBrain({ now: NOW });
    expect(second.created).toBe(0);
    expect(second.unchanged + second.updated).toBe(total);
    expect(await mainBrain((tx) => tx.mainBrainNote.count({ where: { key: { startsWith: "promo-model:" } } }))).toBe(total);
  });

  it("keeps a note staff edited, and does not bring back an archived one", async () => {
    await mainBrain(async (tx) => {
      await tx.mainBrainNote.update({ where: { key: ruleKey("hook") }, data: { body: "Staff wording.", editedAt: new Date() } });
      await tx.mainBrainNote.update({ where: { key: CORRECTIONS_KEY }, data: { deletedAt: new Date() } });
    });
    const run = await runPromoModelBrain({ now: NOW });
    expect(run.kept).toBeGreaterThanOrEqual(2);
    const hook = await mainBrain((tx) => tx.mainBrainNote.findUnique({ where: { key: ruleKey("hook") } }));
    expect(hook?.body).toBe("Staff wording.");
    const corrections = await mainBrain((tx) => tx.mainBrainNote.findUnique({ where: { key: CORRECTIONS_KEY } }));
    expect(corrections?.deletedAt).not.toBeNull();
  });

  it("on boot writes the notes only when the model card is missing", async () => {
    expect(await ensurePromoModelNotes()).toBeNull();
  });
});

describe("Promo Backtest Data (loadPastResults)", () => {
  const S = randomBytes(4).toString("hex").toUpperCase();
  const PH = `past-results-test-${S}`;
  const VERSION = `past-test-${S}`;
  const key = (i: number) => `PR${S}X${i}`;
  // A sibling of a training-corpus code (TPUINDICATO-1): same stem, so it counts as used to build the model.
  const SIBLING = `TPUINDICATO9${String(Date.now()).slice(-7)}`;
  const TESTBED_COPY = `${PH}-testbed`;
  let promoId = "";
  const made = { plan: "", org: "" };

  type Seed = { code: string; parts: { context: string }; late: boolean; copyHash?: string; rerun?: boolean; rank: number; promo?: boolean };
  const seeds: Seed[] = [
    // 0-11: backtests with a 30-day result (the first from a VidRipper promo).
    ...Array.from({ length: 12 }, (_, i): Seed => ({ code: key(i), parts: { context: "backtest" }, late: true, rank: i / 13, promo: i === 0 })),
    { code: key(12), parts: { context: "backtest" }, late: true, rerun: true, rank: 0.5 },
    // On-time pre-mail: judged by the live report, not here.
    { code: key(13), parts: { context: "pre_mail" }, late: false, rank: 0.5 },
    // Pre-mail but scored late: counted here.
    { code: key(14), parts: { context: "pre_mail" }, late: true, rank: 0.9 },
    { code: SIBLING, parts: { context: "backtest" }, late: true, rank: 0.2 },
    // A testbed promo's copy under another code.
    { code: key(15), parts: { context: "backtest" }, late: true, rank: 0.3, copyHash: TESTBED_COPY },
  ];

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `pr-${S}`, name: "Past results test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `PR ${S}`, slug: `pr-${S.toLowerCase()}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Past Trader", slug: `pr-${S.toLowerCase()}`, niche: "finance" } });
    Object.assign(made, { plan: plan.id, org: org.id });
    await platformTx(async (tx) => {
      promoId = (await tx.promo.create({ data: { organizationId: org.id, brandId: brand.id, title: `Past results test ${S}`, inputType: "text", source: `intel-video:${S}` }, select: { id: true } })).id;
      await tx.promoReading.create({ data: { copyHash: TESTBED_COPY, part: "r1", rubricVersion: "r1-v1", readerModel: "claude-testbed", answers: {} } });
      for (const [i, seed] of seeds.entries()) {
        await tx.promoPull.create({
          data: { codeKey: seed.code, creativeCode: seed.code, bucket: "front_end", pull: i, pullRank: seed.rank, lists: 1, firstSale: new Date("2026-01-05T00:00:00Z"), windowEnd: new Date("2026-02-04T00:00:00Z"), kind: "frozen30", source: "reporting", isRerun: Boolean(seed.rerun) },
        });
        await tx.promoPrediction.create({
          data: {
            codeKey: seed.code, creativeCode: seed.code, product: "PRT", bucket: "front_end", scoredAt: new Date("2026-11-02T00:00:00Z"), copyHash: seed.copyHash ?? `${PH}-${i}`, modelVersion: VERSION,
            rubricVersions: {}, readerModels: {}, scoreFinal: seed.rank, scoreCopy: seed.rank, scoreProductAvg: 0.5, scoreH2h: 0, percentile: seed.rank, band: "middle",
            parts: seed.parts, late: seed.late, ...(seed.promo ? { promoId } : {}),
          },
        });
      }
    });
  });

  afterAll(async () => {
    await platformTx(async (tx) => {
      await tx.promoPrediction.deleteMany({ where: { modelVersion: VERSION } });
      await tx.promoPull.deleteMany({ where: { codeKey: { in: seeds.map((seed) => seed.code) } } });
      await tx.promoReading.deleteMany({ where: { copyHash: TESTBED_COPY } });
      await tx.promo.deleteMany({ where: { id: promoId } });
    });
    await rawPrisma().organization.deleteMany({ where: { id: made.org } });
    await rawPrisma().plan.deleteMany({ where: { id: made.plan } });
  });

  it("compares backtests and late scorings with their 30-day results, leaving out re-runs and on-time pre-mail predictions", async () => {
    const mine = (await loadPastResults()).find((v) => v.version === VERSION);
    expect(mine?.notTrained.n).toBe(13);
    expect(mine?.notTrained.all.status === "ok" && mine.notTrained.all.r).toBeCloseTo(1);
  });

  it("counts training codes, their siblings and testbed copies as used to build the model", async () => {
    const mine = (await loadPastResults()).find((v) => v.version === VERSION);
    expect(mine?.trained.n).toBe(2);
  });

  it("names where each promo came from", async () => {
    const mine = (await loadPastResults()).find((v) => v.version === VERSION);
    const video = mine?.notTrained.sources.find((s) => s.source === "video");
    expect(video?.n).toBe(1);
  });
});
