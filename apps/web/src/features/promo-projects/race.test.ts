import { describe, expect, it } from "vitest";
import { withRaceMessage } from "./race";

describe("promo project saves that race", () => {
  it("answer a unique or foreign key race with a plain message and throw anything else", async () => {
    const fail = (code: string) => () => Promise.reject(Object.assign(new Error("db"), { code }));
    expect(await withRaceMessage(fail("P2002"))).toEqual({ ok: false, error: "Someone else just saved the same thing. Reload the page to see it." });
    expect(await withRaceMessage(fail("P2003"))).toEqual({ ok: false, error: "Something this links to was just removed. Reload the page and try again." });
    await expect(withRaceMessage(fail("P1001"))).rejects.toThrow("db");
    expect(await withRaceMessage(async () => ({ ok: true }))).toEqual({ ok: true });
  });
});
