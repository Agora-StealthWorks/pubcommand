import { describe, expect, it } from "vitest";
import { withExtendedPoint } from "./market";

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const bars = [
  { t: day("2026-11-12"), o: 99, h: 101, l: 98, c: 100 },
  { t: day("2026-11-13"), o: 100, h: 104, l: 99, c: 103 },
];

describe("daily chart with pre/post-market on", () => {
  it("adds after-hours right after the last close, same day", () => {
    const out = withExtendedPoint(bars, { price: 105, at: Date.UTC(2026, 10, 13, 23, 40), session: "post" });
    expect(out.bars).toHaveLength(3);
    expect(out.bars[2]).toMatchObject({ t: day("2026-11-13") + 12 * 3_600_000, o: 103, c: 105 });
    expect(out.note).toMatch(/after-hours price at 6:40 PM New York time/);
  });

  it("gives pre-market on a new day its own day", () => {
    const out = withExtendedPoint(bars, { price: 101, at: Date.UTC(2026, 10, 16, 13, 15), session: "pre" });
    expect(out.bars[2]).toMatchObject({ t: day("2026-11-16"), c: 101, l: 101, h: 103 });
    expect(out.note).toMatch(/pre-market/);
  });

  it("ignores no price and stale prices", () => {
    expect(withExtendedPoint(bars, null).bars).toHaveLength(2);
    expect(withExtendedPoint(bars, { price: 90, at: Date.UTC(2026, 10, 12, 23, 0), session: "post" }).bars).toHaveLength(2);
  });
});
