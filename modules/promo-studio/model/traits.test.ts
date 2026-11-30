import { describe, expect, it } from "vitest";
import fixture from "./fixtures/traits-parity.json";
import { bookTraits, lessons } from "./traits";
import type { Bucket } from "./traits";

type Case = { bucket: Bucket; text: string; traits: Record<string, number | null> };
const cases = (fixture as { cases: Case[] }).cases;

describe("book traits (port of lessons.py)", () => {
  it("has the parity fixture", () => {
    expect(cases.length).toBe(15);
  });

  it.each(cases.map((c, i) => [i, c] as const))("matches Python on promo excerpt %i", (_i, c) => {
    const got = lessons(c.text, c.bucket);
    expect(Object.keys(got).sort()).toEqual(Object.keys(c.traits).sort());
    for (const [key, want] of Object.entries(c.traits)) {
      const value = got[key]!;
      if (want === null) expect(Number.isFinite(value), key).toBe(false);
      else expect(Math.abs(value - want), `${key}: ${value} vs ${want}`).toBeLessThan(1e-6 * Math.max(1, Math.abs(want)));
    }
  });

  it("counts Unicode words, apostrophes and line starts the Python way", () => {
    const text = "Café owners don't panic.\n\n## A Subhead Line That Is Long Enough\n- 3 ways to win 😀\nYou’ll see 10,000 readers join.";
    const f = lessons(text, "fe");
    expect(f.H_contractions).toBeGreaterThan(0);
    expect(f.B_subheads).toBeGreaterThan(0);
    expect(f.is_backend).toBe(0);
    expect(bookTraits("", "be").is_backend).toBe(1);
    expect(Object.values(bookTraits("", "be")).every(Number.isFinite)).toBe(true);
  });
});
