import { describe, expect, it } from "vitest";
import { withMessage } from "./guard";

describe("withMessage", () => {
  it("adds the message and keeps a #section at the end", () => {
    expect(withMessage("/rooms/r1#resources", "notice", "Resources saved.")).toBe("/rooms/r1?notice=Resources+saved.#resources");
    expect(withMessage("/rooms/r1/ctas?folder=f1&notice=old", "error", "No")).toBe("/rooms/r1/ctas?folder=f1&error=No");
  });
});
