import { describe, expect, it } from "vitest";
import { SAMPLE_FACTORS, SAMPLE_VIEW } from "./sample-view";
import {
  emptyView,
  factorStrength,
  filterFactors,
  rangeLine,
  resultLine,
  splitFactors,
  groupFactors,
  heatStrip,
  legacyTabHref,
  lifecycle,
  MORE_SECTIONS,
  monthLabel,
  movedBy,
  needsScore,
  ordinal,
  parseFactorFilter,
  percentileLine,
  pullRankLabel,
  RECORD_TABS,
  resolveRecordTab,
  shortDate,
  toPercentile,
  versionNote,
  letterGrade,
  rankGrade,
  viewedVersion,
} from "./format";

describe("percent and band wording", () => {
  it("formats ordinals", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 81, 100].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "81st", "100th"]);
  });
  it("reads 0..1 and 0..100 percentiles", () => {
    expect(toPercentile(0.81)).toBe(81);
    expect(toPercentile(74)).toBe(74);
    expect(toPercentile(1.4e-3)).toBe(0);
    expect(toPercentile(1)).toBe(100);
    expect(percentileLine(0.81, "front_end")).toBe("81st percentile · front-end");
    expect(percentileLine(0.42, "back_end")).toBe("42nd percentile · back-end");
  });
  it("formats dates, months and pull rank in UTC", () => {
    expect(shortDate("2026-11-30T23:30:00.000Z")).toBe("30 Nov 2026");
    expect(monthLabel("2027-02")).toBe("Feb 2027");
    expect(monthLabel("2025-03-01T00:00:00Z")).toBe("Mar 2025");
    expect(monthLabel(null)).toBeNull();
    expect(pullRankLabel(0.9312)).toBe("0.93");
  });
});

describe("copy factors", () => {
  it("groups in display order and drops empty groups", () => {
    const groups = groupFactors(SAMPLE_FACTORS);
    expect(groups.map((g) => g.group)).toEqual(["opening", "lead", "idea", "construction", "timing", "proof_offer_close", "traits"]);
    expect(groups[0]!.label).toBe("Opening (first ~170 words)");
    expect(groups.reduce((n, g) => n + g.factors.length, 0)).toBe(SAMPLE_FACTORS.length);
  });
  it("splits held factors from all other inputs, and filters gaps", () => {
    const { held, rest } = splitFactors(SAMPLE_FACTORS);
    expect(held.every((f) => f.status === "held" || f.status === "back_end_rule")).toBe(true);
    expect(rest.some((f) => f.status === "held" || f.status === "back_end_rule")).toBe(false);
    expect(held.length + rest.length).toBe(SAMPLE_FACTORS.length);
    // Reversed rules and offer/guarantee scores are inputs, not held factors.
    expect(rest.map((f) => f.key)).toEqual(expect.arrayContaining(["money_pool", "guarantee", "offer_value", "proof_amount", "you_rate"]));
    expect(filterFactors(SAMPLE_FACTORS, "gaps").map((f) => f.key)).toEqual(["feels_new", "one_idea_opening", "counted_picks", "interest_rising"]);
    expect(filterFactors(SAMPLE_FACTORS, "all")).toHaveLength(SAMPLE_FACTORS.length);
  });
  it("shows an actual result like the prediction and a copy-only range", () => {
    expect(resultLine(0.55)).toBe("B · 55th percentile");
    expect(resultLine(0.93)).toBe("A · 93rd percentile");
    expect(resultLine(0.08)).toBe("D · 8th percentile");
    expect(rangeLine({ low: 0.62, high: 0.97 })).toBe("likely 62nd–97th percentile");
  });
  it("parses the filter param", () => {
    expect(parseFactorFilter("held")).toBe("all");
    expect(parseFactorFilter("gaps")).toBe("gaps");
    expect(parseFactorFilter("nonsense")).toBe("all");
    expect(parseFactorFilter(undefined)).toBe("all");
  });
  it("scales strength to 0..3", () => {
    const base = SAMPLE_FACTORS[0]!;
    expect(factorStrength({ ...base, value: { kind: "scale", level: 2, max: 3 } })).toBe(2);
    expect(factorStrength({ ...base, value: { kind: "scale", level: 5, max: 5 } })).toBe(3);
    expect(factorStrength({ ...base, value: { kind: "yes_no", yes: true } })).toBe(3);
    expect(factorStrength({ ...base, value: { kind: "count", value: 9 } })).toBeNull();
  });
  it("builds the heat strip and marks rules that hurt", () => {
    const rows = heatStrip(SAMPLE_FACTORS);
    expect(rows.map((r) => r.label)).toEqual(["Opening and lead", "Idea and belief", "Construction", "Timing", "Proof, offer, close"]);
    const construction = rows.find((r) => r.label === "Construction")!;
    expect(construction.cells.find((c) => c.key === "two_ideas")?.hurts).toBe(true);
    // A reversed rule that is absent (strength 0) does not hurt.
    expect(construction.cells.find((c) => c.key === "money_pool")?.hurts).toBe(false);
    expect(rows.every((r) => r.cells.length <= 8)).toBe(true);
  });
  it("lists what moved it: helps first, only present rules", () => {
    const moved = movedBy(SAMPLE_FACTORS, 50);
    expect(moved.at(-1)!.key).toBe("two_ideas");
    expect(moved.some((f) => f.key === "money_pool")).toBe(false);
    expect(moved.every((f) => f.status !== "unproven")).toBe(true);
    const four = movedBy(SAMPLE_FACTORS, 4);
    expect(four).toHaveLength(4);
    expect(four.at(-1)!.key).toBe("two_ideas");
  });
});

describe("versions", () => {
  it("orders the lifecycle oldest first", () => {
    expect(lifecycle(SAMPLE_VIEW.versions).map((v) => v.label)).toEqual(["Draft v1", "Legal final", "Alt lead test", "New draft"]);
  });
  it("picks the viewed version: asked, else primary", () => {
    expect(viewedVersion(SAMPLE_VIEW.versions, "v-alt")?.id).toBe("v-alt");
    expect(viewedVersion(SAMPLE_VIEW.versions, "missing")?.id).toBe("v-legal");
    expect(viewedVersion(SAMPLE_VIEW.versions.map((v) => ({ ...v, isPrimary: false })))?.id).toBe("v-new");
    expect(viewedVersion([])).toBeNull();
  });
  it("writes the strip note", () => {
    const legal = SAMPLE_VIEW.versions.find((v) => v.id === "v-legal")!;
    expect(versionNote(legal, false)).toBe("Mar 2025 · primary · High band");
    const draft = SAMPLE_VIEW.versions.find((v) => v.id === "v-new")!;
    expect(versionNote(draft, true)).toBe("Feb 2027 · scoring");
  });
});

describe("score now", () => {
  it("hides while running and when not configured", () => {
    expect(needsScore(SAMPLE_VIEW)).toBe(false);
    expect(needsScore({ ...SAMPLE_VIEW, scoring: { state: "none" }, canScore: false })).toBe(false);
  });
  it("shows with no prediction or an unscored newest version", () => {
    expect(needsScore({ ...SAMPLE_VIEW, scoring: { state: "done" } })).toBe(true);
    expect(needsScore({ ...emptyView("p"), canScore: true })).toBe(true);
    const scored = SAMPLE_VIEW.versions.map((v) => ({ ...v, predictionBand: "high" as const }));
    expect(needsScore({ ...SAMPLE_VIEW, versions: scored, scoring: { state: "done" } })).toBe(false);
  });
});

describe("tabs", () => {
  it("has at most six tabs", () => {
    expect(RECORD_TABS.map((t) => t.id)).toEqual(["breakdown", "factors", "review", "versions", "results", "more"]);
  });

  it("maps old analyzer keys into Review", () => {
    expect(resolveRecordTab(undefined)).toEqual({ tab: "breakdown", section: null, anchor: null });
    expect(resolveRecordTab("summary")).toEqual({ tab: "review", section: "summary", anchor: null });
    expect(resolveRecordTab("cub")).toEqual({ tab: "review", section: "cub", anchor: null });
    expect(resolveRecordTab("review", "outline")).toEqual({ tab: "review", section: "outline", anchor: null });
    expect(resolveRecordTab("bogus")).toEqual({ tab: "breakdown", section: null, anchor: null });
    expect(resolveRecordTab("results")).toEqual({ tab: "results", section: null, anchor: null });
    expect(resolveRecordTab("more")).toEqual({ tab: "more", section: null, anchor: null });
  });

  it("maps every old tab id that moved into More to its section", () => {
    for (const id of ["files", "package", "copy", "details", "training", "history"]) {
      expect(resolveRecordTab(id)).toEqual({ tab: "more", section: null, anchor: id });
    }
    expect(MORE_SECTIONS.map((s) => s.id)).toEqual(["files", "package", "copy", "details", "training", "history"]);
  });

  it("sends old ?tab= links to More at the section's anchor, keeping the other parameters", () => {
    expect(legacyTabHref("/promo-studio/p1", { tab: "details", notice: "Saved." })).toBe("/promo-studio/p1?notice=Saved.&tab=more#details");
    expect(legacyTabHref("/promo-studio/p1", { tab: "history", version: "v2" })).toBe("/promo-studio/p1?version=v2&tab=more#history");
    expect(legacyTabHref("/promo-studio/p1", { tab: "more" })).toBeNull();
    expect(legacyTabHref("/promo-studio/p1", { tab: "summary" })).toBeNull();
    expect(legacyTabHref("/promo-studio/p1", {})).toBeNull();
  });
});

describe("letterGrade", () => {
  it("follows the band and steps by percentile", () => {
    expect(letterGrade("high", 0.97)).toBe("A+");
    expect(letterGrade("high", 0.9)).toBe("A");
    expect(letterGrade("high", 0.7)).toBe("A-");
    expect(letterGrade("middle", 0.6)).toBe("B+");
    expect(letterGrade("middle", 0.5)).toBe("B");
    expect(letterGrade("middle", 0.35)).toBe("B-");
    expect(letterGrade("low", 0.3)).toBe("C+");
    expect(letterGrade("low", 0.15)).toBe("C");
    expect(letterGrade("low", 0.07)).toBe("D");
  });
  it("grades an actual result by thirds of its pull rank", () => {
    expect(rankGrade(0.93)).toBe("A");
    expect(rankGrade(0.5)).toBe("B");
    expect(rankGrade(0.05)).toBe("D");
    expect(rankGrade(null)).toBeNull();
  });
});
