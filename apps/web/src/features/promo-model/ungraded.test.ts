import { describe, expect, it } from "vitest";
import { isUngradedPromo, isUngradedRow, withoutUngraded } from "./ungraded";

/** The ungraded-promo filter (Pro): pure parts. With no ungraded promos nothing changes. */
describe("ungraded promos", () => {
  it("marks a promo stored with no bucket by its publication as ungraded", () => {
    expect(isUngradedPromo({ bucket: null, bucketSource: "publication" })).toBe(true);
    expect(isUngradedPromo({ bucket: null, bucketSource: null })).toBe(false);
    expect(isUngradedPromo({ bucket: "front_end", bucketSource: "publication" })).toBe(false);
    expect(isUngradedPromo({ bucket: null, bucketSource: "staff" })).toBe(false);
  });

  it("drops rows of ungraded promos by promo id or code, and keeps everything when there are none", () => {
    const set = { promoIds: new Set(["p1"]), codeKeys: new Set(["PRO1"]) };
    const rows = [
      { id: 1, promoId: "p1", codeKey: "X1" },
      { id: 2, promoId: null, codeKey: "PRO1" },
      { id: 3, promoId: "p2", codeKey: "FE1" },
      { id: 4, codeKey: null },
    ];
    expect(withoutUngraded(set, rows).map((r) => r.id)).toEqual([3, 4]);
    expect(isUngradedRow(set, { promoId: null, codeKey: null })).toBe(false);
    const none = { promoIds: new Set<string>(), codeKeys: new Set<string>() };
    expect(withoutUngraded(none, rows)).toBe(rows);
  });
});
