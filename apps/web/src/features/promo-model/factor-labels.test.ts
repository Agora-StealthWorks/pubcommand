import { describe, expect, it } from "vitest";
import { loadTopThird, topThirdLevels } from "./artifacts";
import { buildFactors, factorLabel, factorRule, isGap } from "./factor-labels";

describe("copy factors", () => {
  it("labels, groups and values every answer", () => {
    const f = buildFactors({ rule: () => ({ status: "unproven", direction: 0 }), answers: { opening: { hook: 2.5, type: "R", gut: 6 }, r2: { t_known: 1, x_effort: 0 } }, traits: { H_you_rate: 12.345, is_backend: 0 }, bucket: "front_end" });
    expect(f.find((x) => x.key === "opening.hook")).toMatchObject({ label: "Hook in the opening", group: "opening", value: { kind: "scale", level: 2.5, max: 3 }, status: "unproven", direction: 0, gap: false });
    expect(f.find((x) => x.key === "opening.type")!.value).toEqual({ kind: "category", label: "R" });
    expect(f.find((x) => x.key === "r2.t_known")!.value).toEqual({ kind: "yes_no", yes: true });
    expect(f.find((x) => x.key === "traits.H_you_rate")).toMatchObject({ group: "traits", label: "\"You\" per 1,000 words", theme: "Readability", value: { kind: "count", value: 12.35 } });
    expect(f.some((x) => x.key === "traits.is_backend")).toBe(false);
    expect(factorLabel("traits.Ci_scarcity")).toMatchObject({ label: "Scarcity", theme: "Persuasion" });
  });

  it("marks a gap on held factors below the product's top third", async () => {
    const top = topThirdLevels(await loadTopThird(), "TPU", "fe");
    expect(top["opening.hook"]).toBeTypeOf("number");
    const held = () => ({ status: "held" as const, direction: 1 as const });
    const f = buildFactors({ answers: { opening: { hook: 0 } }, traits: null, bucket: "front_end", topThird: { "opening.hook": 2 }, rule: held });
    expect(f[0]).toMatchObject({ status: "held", direction: 1, gap: true });
    expect(isGap({ status: "held", direction: -1 }, 3, 1)).toBe(true);
    expect(isGap({ status: "unproven", direction: 0 }, 0, 2)).toBe(false);
    expect(isGap({ status: "held", direction: 1 }, 2, 2)).toBe(false);
  });

  it("tags factors with what testing found (rules.ts)", () => {
    expect(factorRule("opening.hook", "front_end")).toEqual({ status: "held", direction: 1 });
    expect(factorRule("r1.l_hook", null)).toEqual({ status: "held", direction: 1 });
    expect(factorRule("r2.x_teach_method", "back_end")).toEqual({ status: "back_end_rule", direction: -1 });
    expect(factorRule("r2.x_teach_method", "front_end")).toEqual({ status: "unproven", direction: 0 });
    expect(factorRule("r1.proof_amount", "front_end")).toEqual({ status: "no_effect_in_product", direction: 0 });
    expect(factorRule("r2.x_scale_headline", "front_end")).toEqual({ status: "reversed", direction: -1 });
    expect(factorRule("r1.voice", "front_end")).toEqual({ status: "unproven", direction: 0 });
    expect(factorRule("traits.H_you_rate", "back_end")).toEqual({ status: "unproven", direction: 0 });
    const f = buildFactors({ answers: { opening: { hook: 0 }, r2: { x_teach_method: 1 } }, traits: null, bucket: "back_end", topThird: { "opening.hook": 2, "r2.x_teach_method": 0 } });
    expect(f.find((x) => x.key === "opening.hook")).toMatchObject({ status: "held", direction: 1, gap: true });
    expect(f.find((x) => x.key === "r2.x_teach_method")).toMatchObject({ status: "back_end_rule", direction: -1, gap: true });
  });
});

describe("formatting traits", () => {
  it("are hidden from the copy factors (promos are video transcripts)", () => {
    const f = buildFactors({ answers: {}, traits: { B_bullets: 4, B_ellipses: 9, B_allcaps: 3, H_you_rate: 12 }, bucket: "front_end" });
    expect(f.map((x) => x.key)).toEqual(["traits.H_you_rate"]);
  });
});
