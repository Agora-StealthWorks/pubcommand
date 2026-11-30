import { describe, expect, it } from "vitest";
import fixture from "./fixtures/clean-parity.json";
import { cleanCopy, leakTokens, metadataTokens, stripTokens } from "./clean";

const cases = (fixture as { cases: { raw: string; text: string; guru: string }[] }).cases;

describe("cleanCopy (port of copymodel.py clean())", () => {
  it.each(cases.map((c, i) => [i, c] as const))("matches Python on synthetic note %i", (_i, c) => {
    expect(cleanCopy(c.raw)).toEqual({ text: c.text, guru: c.guru });
  });

  it("keeps the longest file of a catalog note and drops its header lines", () => {
    const { text } = cleanCopy(cases[0]!.raw);
    expect(text).toContain("Weird Indicator");
    expect(text).not.toContain("Short draft");
    expect(text).not.toContain("Writer:");
    expect(text).not.toMatch(/https?:|<p|chart\.png|\[\[/);
  });

  it("leaves no promo code, file name or title token from the metadata in cleaned copy", () => {
    const meta = { promoCode: "TPUINDICATO-1", fileName: "Copy/TPU/TPUINDICATO-1_Indicator_Final_v4.docx", title: "TPU Indicator Promo" };
    const tokens = metadataTokens(meta);
    expect(tokens).toEqual(expect.arrayContaining(["TPUINDICATO-1", "TPUINDICATO", "TPUINDICATO-1_Indicator_Final_v4.docx", "Indicator"]));
    const { text } = cleanCopy(cases[0]!.raw);
    // "Indicator" is a title word that also appears in the copy itself: reported, so the caller can strip it.
    expect(leakTokens(text, tokens)).toEqual(["Indicator"]);
    const stripped = stripTokens(text, leakTokens(text, tokens));
    expect(leakTokens(stripped, tokens)).toEqual([]);
    expect(leakTokens(cleanCopy(cases[1]!.raw).text, metadataTokens({ promoCode: "PSUMONDAY-1", fileName: "PSUMONDAY-1.md" }))).toEqual([]);
  });

  it("finds a code that slipped into the body, whole-token and case-insensitive", () => {
    expect(leakTokens("Order code tpuindicato-1 today", ["TPUINDICATO-1"])).toEqual(["TPUINDICATO-1"]);
    expect(leakTokens("XTPUINDICATO-12 is different", ["TPUINDICATO-1"])).toEqual([]);
  });
});
