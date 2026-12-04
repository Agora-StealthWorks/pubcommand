import { describe, expect, it } from "vitest";
import { easterSunday, isMarketDay, marketHoliday, marketHolidays } from "./holidays";

describe("market holidays", () => {
  it("matches the published NYSE calendar for 2026", () => {
    expect(marketHolidays(2026).map((h) => h.date)).toEqual([
      "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
    ]);
  });

  it("matches the published NYSE calendar for 2027", () => {
    expect(marketHolidays(2027).map((h) => h.date)).toEqual([
      "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
    ]);
  });

  it("does not close December 31 when New Year's Day is a Saturday (2022)", () => {
    expect(marketHoliday("2021-12-31")).toBeNull();
    expect(marketHolidays(2022).some((h) => h.name === "New Year's Day")).toBe(false);
  });

  it("knows Easter and one-off closures", () => {
    expect(easterSunday(2024)).toBe("2024-03-31");
    expect(easterSunday(2025)).toBe("2025-04-20");
    expect(marketHoliday("2025-01-09")).toMatch(/Carter/);
  });

  it("names holidays and treats weekends as closed but not holidays", () => {
    expect(marketHoliday("2027-01-18")).toBe("Martin Luther King Jr. Day");
    expect(marketHoliday("2027-01-16")).toBeNull();
    expect(isMarketDay("2027-01-16")).toBe(false);
    expect(isMarketDay("2027-01-18")).toBe(false);
    expect(isMarketDay("2027-01-19")).toBe(true);
    expect(marketHoliday("nonsense")).toBeNull();
  });
});
