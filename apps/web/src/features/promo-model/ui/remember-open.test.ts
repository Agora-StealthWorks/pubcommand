import { describe, expect, it } from "vitest";
import { startsOpen } from "./remember-open";

describe("How the model works: open on the first visit only", () => {
  it("starts open when nothing is stored, closed once seen, and open when storage fails", () => {
    expect(startsOpen(() => null)).toBe(true);
    expect(startsOpen(() => "1")).toBe(false);
    expect(
      startsOpen(() => {
        throw new Error("SecurityError: storage blocked");
      }),
    ).toBe(true);
  });
});
