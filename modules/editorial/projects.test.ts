import { describe, expect, it } from "vitest";
import { boardSections, checkStageList, effectiveStages, filterRows, mapStagesByName, parseSort, projectDate, projectSchedulable, type BoardRow, type StageRow } from "./projects";

const stage = (id: string, name: string, sortOrder: number, extra: Partial<StageRow> = {}): StageRow => ({
  id,
  brandId: null,
  name,
  color: "#000000",
  sortOrder,
  isLaunch: false,
  opensCopy: false,
  isClosed: false,
  autoAnalyze: false,
  ...extra,
});

const list = [
  stage("idea", "Idea", 0),
  stage("writing", "Writing", 1),
  stage("complete", "Complete", 2, { isLaunch: true, isClosed: true }),
  stage("tabled", "Tabled", 3, { isClosed: true }),
  stage("cancelled", "Cancelled", 4, { isClosed: true }),
];

const row = (id: string, s: StageRow, extra: Partial<BoardRow> = {}): BoardRow => ({
  id,
  title: id,
  pubCode: "XAI",
  pubName: "Innovation",
  typeKey: "front_end",
  stage: s,
  stageList: list,
  format: null,
  launchDate: null,
  targetedDate: null,
  launchEstimated: false,
  copywriters: [],
  gurus: [],
  brandName: "B",
  ...extra,
});

describe("promo project stage lists", () => {
  it("uses a brand's own list, else the organization default, never mixed", () => {
    const rows = [stage("a", "A", 1), stage("b", "B", 0), stage("c", "C", 0, { brandId: "brand1" })];
    expect(effectiveStages(rows, "brand1").map((s) => s.id)).toEqual(["c"]);
    expect(effectiveStages(rows, "brand2").map((s) => s.id)).toEqual(["b", "a"]);
    expect(effectiveStages(rows, null).map((s) => s.id)).toEqual(["b", "a"]);
  });

  it("checks a saved list", () => {
    expect(checkStageList([])).toMatch(/at least one/);
    expect(checkStageList([{ name: "A", isLaunch: false, isClosed: false }, { name: "a", isLaunch: false, isClosed: false }])).toMatch(/Two stages/);
    expect(checkStageList([{ name: "A", isLaunch: true, isClosed: false }, { name: "B", isLaunch: true, isClosed: false }])).toMatch(/one stage can launch/);
    expect(checkStageList([{ name: "A", isLaunch: false, isClosed: true }])).toMatch(/open stage/);
    expect(checkStageList([{ name: "A", isLaunch: false, isClosed: false }])).toBeNull();
  });

  it("maps stages by name, or by the person's choice", () => {
    const map = mapStagesByName([stage("1", "Idea", 0), stage("2", "Legal", 1), stage("3", "Odd", 2)], [stage("x", "idea", 0), stage("y", "Review", 1)], { "2": "y", "3": "nope" });
    expect(Object.fromEntries(map)).toEqual({ "1": "x", "2": "y", "3": null });
  });

  it("schedules the launch event past the Idea stage, while open or at launch", () => {
    expect(projectSchedulable(list[0]!, list)).toBe(false);
    expect(projectSchedulable(list[1]!, list)).toBe(true);
    expect(projectSchedulable(list[2]!, list)).toBe(true);
    expect(projectSchedulable(list[4]!, list)).toBe(false);
  });

  it("shows the launch date, else the targeted date as an estimate", () => {
    expect(projectDate({ launchDate: "2027-01-02", targetedDate: "2027-02-01", launchEstimated: false })).toEqual({ day: "2027-01-02", estimated: false });
    expect(projectDate({ launchDate: null, targetedDate: "2027-02-01", launchEstimated: false })).toEqual({ day: "2027-02-01", estimated: true });
    expect(projectDate({ launchDate: null, targetedDate: null, launchEstimated: false })).toEqual({ day: null, estimated: false });
  });
});

describe("the Promo projects board", () => {
  const types = [
    { key: "front_end", label: "Front-end" },
    { key: "back_end", label: "Back-end" },
  ];
  const rows = [
    row("fe-late", list[1]!, { launchDate: "2027-03-01" }),
    row("fe-early", list[1]!, { launchDate: "2027-01-01" }),
    row("be", list[1]!, { typeKey: "back_end" }),
    row("none", list[1]!, { typeKey: null, pubCode: null }),
    row("relead", list[1]!, { format: "Re-lead" }),
    row("done", list[2]!),
    row("idea", list[0]!),
    row("tabled", list[3]!),
  ];

  it("groups by publication type, then Other and Planned re-leads, with the Idea backlog after", () => {
    const { pipeline, backlog } = boardSections(rows, types, { upcomingOnly: true, sort: parseSort(undefined, undefined) });
    expect(pipeline.map((s) => [s.label, s.rows.map((r) => r.id)])).toEqual([
      ["Front-end", ["fe-early", "fe-late"]],
      ["Back-end", ["be"]],
      ["Other", ["none"]],
      ["Planned re-leads", ["relead"]],
    ]);
    expect(backlog.map((s) => [s.label, s.rows.map((r) => r.id)])).toEqual([["Front-end ideas", ["idea"]]]);
  });

  it("shows closed stages and Tabled ideas when Upcoming only is off", () => {
    const { pipeline, backlog } = boardSections(rows, types, { upcomingOnly: false, sort: parseSort("date", "desc") });
    expect(pipeline[0]!.rows.map((r) => r.id)).toEqual(["fe-late", "fe-early", "done"]);
    expect(backlog[0]!.rows.map((r) => r.id).sort()).toEqual(["idea", "tabled"]);
  });

  it("searches titles, copywriters and gurus and filters by publication", () => {
    const some = [row("a", list[1]!, { copywriters: ["Jenna Ortiz"] }), row("b", list[1]!, { pubCode: "WAR", gurus: ["Bryan"] })];
    expect(filterRows(some, "jenna", undefined).map((r) => r.id)).toEqual(["a"]);
    expect(filterRows(some, "", "WAR").map((r) => r.id)).toEqual(["b"]);
  });
});
