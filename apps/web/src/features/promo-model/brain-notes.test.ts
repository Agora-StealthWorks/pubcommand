import { describe, expect, it } from "vitest";
import { assertNoMoney, correctionsNote, MODEL_CARD_KEY, modelCardNote, ruleKey, ruleNote, ruleNotes, trackingKey, trackingNote } from "./brain-notes";
import { ruleById, RULES, ruleStatusNow } from "./rules";
import { buildTrackingReport, ruleEvidence, type TrackedPrediction } from "./tracking";

const rows: TrackedPrediction[] = Array.from({ length: 12 }, (_, i) => ({
  id: `p${i}`,
  codeKey: `C${i}`,
  creativeCode: `C-${i}`,
  product: "AAA",
  bucket: "front_end",
  scoredAt: new Date("2026-11-01T00:00:00Z"),
  mailMonth: new Date("2026-11-01T00:00:00Z"),
  scoreFinal: i / 12,
  scoreCopy: i / 12,
  scoreProductAvg: 0.5,
  scoreH2h: 0,
  percentile: i / 12,
  band: i < 4 ? "low" : i < 8 ? "middle" : "high",
  late: false,
  pullRank: (11 - i) / 12,
  pullMeasuredAt: new Date("2026-11-20T00:00:00Z"),
  isRerun: false,
  preMail: true,
  modelVersion: "v1",
}));

describe("promo model Brain notes", () => {
  it("writes the model card with the honest numbers and caveats", () => {
    const card = modelCardNote(null, null);
    expect(card.key).toBe(MODEL_CARD_KEY);
    expect(card.body).toContain("+0.62");
    expect(card.body).toContain("+0.50 to +0.55");
    expect(card.body).toContain("40 variants");
    expect(card.body).toContain("0.85");
    expect(card.body).toContain("unverified, outcome-derived");
    expect(card.body).toContain("none promoted yet");
    const v1 = modelCardNote({ id: "v1", trainedThrough: new Date("2026-11-27"), promotedAt: new Date("2026-11-30") }, null);
    expect(v1.body).toContain("Production version: **v1**");
  });

  it("writes one keyed note per rule with status and evidence", () => {
    const notes = ruleNotes(new Map(), new Map(), ruleStatusNow);
    expect(notes).toHaveLength(RULES.length);
    expect(new Set(notes.map((note) => note.key)).size).toBe(RULES.length);
    const hook = notes.find((note) => note.key === ruleKey("hook"))!;
    expect(hook.body).toContain("**Status: Held**");
    expect(hook.body).toContain("r = +0.33 on 128 promos");
    expect(hook.body).toContain("`l_hook`");
    const evidence = ruleEvidence(ruleById("hook")!, []);
    const retired = ruleNote(ruleById("hook")!, "retired", evidence, [{ month: "2027-06", r: 0.01, n: 40 }]);
    expect(retired.body).toContain("**Status: Retired**");
    expect(retired.body).toContain("| 2027-06 | +0.01 | 40 |");
    expect(retired.meta).toMatchObject({ ruleId: "hook", status: "retired" });
  });

  it("records the corrections", () => {
    const note = correctionsNote();
    expect(note.body).toContain("+0.46");
    expect(note.body).toContain("+0.24");
    expect(note.body).toMatch(/Mail month/);
    expect(note.body).toMatch(/Market direction alone/);
  });

  it("writes the monthly tracking report, with not enough yet below 30", () => {
    const report = buildTrackingReport({ predictions: rows, month: "2026-11", samples: 200 });
    const note = trackingNote(report);
    expect(note.key).toBe(trackingKey("2026-11"));
    expect(note.title).toBe("Promo model tracking: November 2026");
    expect(note.body).toContain("Not enough yet");
    expect(note.body).toContain("Low: ");
    expect(note.body).toContain("Biggest misses");
    expect(note.meta).toMatchObject({ report: { month: "2026-11", measured: 12 } });
  });

  it("never carries revenue figures", () => {
    expect(() => assertNoMoney("Sold $4.1M in four days")).toThrow();
    expect(() => assertNoMoney("r = +0.62 on 158 promos")).not.toThrow();
    for (const note of [modelCardNote(null, null), correctionsNote(), ...ruleNotes(new Map(), new Map(), ruleStatusNow)]) expect(note.body).not.toMatch(/\$/);
  });
});
