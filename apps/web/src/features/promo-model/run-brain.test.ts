import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx } from "@pubcommand/db";
import { mainBrain } from "../main-brain/db";
import { CORRECTIONS_KEY, MODEL_CARD_KEY, PROMO_MODEL_FOLDER, ruleKey, trackingKey } from "./brain-notes";
import { RULES } from "./rules";
import { ensurePromoModelNotes, loadTracking, runPromoModelBrain } from "./run-brain";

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
  const key = (i: number) => `PR${S}${i}`;

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    await platformTx(async (tx) => {
      // 0-11: backtests with a 30-day result; 12: a re-run; 13: a pre-mail prediction (judged by the live report instead).
      for (let i = 0; i < 14; i += 1) {
        await tx.promoPull.create({
          data: { codeKey: key(i), creativeCode: key(i), bucket: "front_end", pull: i, pullRank: i / 13, lists: 1, firstSale: new Date("2026-01-05T00:00:00Z"), windowEnd: new Date("2026-02-04T00:00:00Z"), kind: "frozen30", source: "reporting", isRerun: i === 12 },
        });
        await tx.promoPrediction.create({
          data: {
            codeKey: key(i), creativeCode: key(i), product: "PRT", bucket: "front_end", scoredAt: new Date("2026-11-02T00:00:00Z"), copyHash: PH, modelVersion: `past-test-${S}`,
            rubricVersions: {}, readerModels: {}, scoreFinal: i, scoreCopy: i, scoreProductAvg: 0.5, scoreH2h: 0, percentile: i / 13, band: i < 5 ? "low" : i < 9 ? "middle" : "high",
            parts: { context: i === 13 ? "pre_mail" : "backtest" }, late: i !== 13,
          },
        });
      }
    });
  });

  afterAll(async () => {
    await platformTx(async (tx) => {
      await tx.promoPrediction.deleteMany({ where: { copyHash: PH } });
      await tx.promoPull.deleteMany({ where: { codeKey: { startsWith: `PR${S}` } } });
    });
  });

  it("compares backtests with their 30-day results, leaving out re-runs and pre-mail predictions", async () => {
    const view = await loadTracking({ now: NOW });
    const mine = view.past.find((v) => v.version === `past-test-${S}`);
    expect(mine?.notTrained.n).toBe(12);
    expect(mine?.trained.n).toBe(0);
    expect(mine?.notTrained.all.status === "ok" && mine.notTrained.all.r).toBeCloseTo(1);
  });
});
