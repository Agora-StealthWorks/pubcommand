import { describe, expect, it } from "vitest";
import { visibleBrandIds } from "./read";

const brands = [{ id: "a" }, { id: "b" }, { id: "c" }];

describe("visibleBrandIds", () => {
  it("gives an unrestricted member every brand", () => {
    expect(visibleBrandIds({ subject: { membershipBrandId: null }, brands })).toEqual(["a", "b", "c"]);
  });
  it("gives a brand-limited member only their brand", () => {
    expect(visibleBrandIds({ subject: { membershipBrandId: "b" }, brands })).toEqual(["b"]);
  });
  it("gives nothing when the member's brand no longer exists", () => {
    expect(visibleBrandIds({ subject: { membershipBrandId: "gone" }, brands })).toEqual([]);
  });
});
