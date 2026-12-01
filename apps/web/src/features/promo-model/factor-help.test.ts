import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { bookTraits } from "../../../../../modules/promo-studio/model";
import { loadTopThird, type TopThird } from "./artifacts";
import { buildFactors, FORMATTING_TRAITS, productTopThird } from "./factor-labels";
import { factorHelp, IN_THE_SCORE, readerQuestion, TRAIT_HELP } from "./factor-help";
import { QUESTIONS } from "./readers/rubrics";
import { RULES } from "./rules";
import { splitFactors } from "./ui/format";
import { GROUP_LABEL } from "./ui/format";

const HERE = dirname(fileURLToPath(import.meta.url));

/** A value for every reader question, so buildFactors returns every factor a promo can show. */
function everyAnswer(part: "r1" | "r2" | "opening"): Record<string, number | string> {
  const out: Record<string, number | string> = {};
  for (const q of QUESTIONS[part]) {
    if (q.kind === "int") out[q.key] = q.max;
    else if (q.kind === "enum") out[q.key] = q.values[0]!;
  }
  return out;
}

const TEXT = `My name is John Smith. Why do you need this right now? Because the crash is coming.\n\nHere's how it works: according to the data, 37 stocks could double. Click below to get started, risk-free.`;

function allFactors(bucket: "front_end" | "back_end") {
  return buildFactors({ answers: { r1: everyAnswer("r1"), r2: everyAnswer("r2"), opening: everyAnswer("opening") }, traits: bookTraits(TEXT, bucket === "back_end" ? "be" : "fe"), bucket });
}

const AUTHORS = /Halbert|Schwartz|Bencivenga|Sugarman|Cialdini|Hopkins|Ogilvy|Caples|Kennedy|Masterson|Makepeace|Carlton|Albuquerque|Pre-Suasion|\bFord\b|\bBrown\b|\bKern\b|Evaldo|\bbooks?\b/i;

describe("copy factor explanations (ⓘ)", () => {
  it("exist for every factor shown, front-end and back-end", () => {
    for (const bucket of ["front_end", "back_end"] as const) {
      const factors = allFactors(bucket);
      expect(factors.length).toBeGreaterThan(150);
      for (const f of factors) {
        expect(factorHelp(f.key, bucket), f.key).toBeTruthy();
        expect(f.help.length, f.key).toBeGreaterThan(40);
      }
    }
  });

  it("quote the reader's rubric question for reader answers", () => {
    expect(readerQuestion("r1.l_hook")).toMatch(/^Is there a hook/);
    expect(readerQuestion("opening.hook")).toMatch(/^Is there a hook/);
    expect(readerQuestion("r2.x_new_to_own")).toMatch(/charter launch/);
    expect(readerQuestion("traits.H_you_rate")).toBeNull();
  });

  it("give the evidence, never a weight or a promise", () => {
    expect(factorHelp("r1.l_hook", "front_end")).toContain("Held: +0.33 within the same product. More of it goes with better pull (on promos the model had not seen).");
    expect(factorHelp("r2.x_teach_method", "back_end")).toContain("Held: −0.42 among back-end promos. More of it goes with worse pull");
    expect(factorHelp("r2.x_teach_method", "front_end")).toContain("Held only on back-end promos");
    expect(factorHelp("r1.voice", "front_end")).toContain("Counts toward the score; not tested on its own.");
    expect(factorHelp("traits.Ci_scarcity", "front_end")).toContain(IN_THE_SCORE);
    expect(factorHelp("r1.guarantee", "front_end")).toContain("Did not hold");
    for (const bucket of ["front_end", "back_end"] as const) {
      for (const f of allFactors(bucket)) expect(f.help, f.key).not.toMatch(/weight|importan|will (improve|raise|increase)|improves? pull/i);
    }
  });

  it("every counted trait the model reads has a plain label and text", () => {
    const traits = Object.keys(bookTraits(TEXT, "fe")).filter((k) => k !== "is_backend" && k !== "log_words" && !FORMATTING_TRAITS.has(`traits.${k}`));
    for (const k of traits) expect(TRAIT_HELP[k], k).toBeDefined();
  });
});

describe("no book authors", () => {
  it("in factor labels, themes, explanations or group names", () => {
    for (const f of allFactors("back_end")) {
      expect(f.label, f.key).not.toMatch(AUTHORS);
      expect(f.help, f.key).not.toMatch(AUTHORS);
      expect(f.theme ?? "", f.key).not.toMatch(AUTHORS);
      expect(f).not.toHaveProperty("source");
    }
    for (const label of Object.values(GROUP_LABEL)) expect(label).not.toMatch(AUTHORS);
  });
});

describe("held factors vs all inputs", () => {
  it("shows only factors whose rule held (plus back-end rules on back-end promos)", () => {
    const heldRules = RULES.filter((r) => r.status === "held");
    expect(heldRules).toHaveLength(17);
    const fe = splitFactors(allFactors("front_end"));
    const be = splitFactors(allFactors("back_end"));
    // 12 rules that are not bucket-specific read 15 answers (hook, feels new and one idea are asked twice: lead and opening).
    expect(fe.held).toHaveLength(15);
    // Back-end promos add the 5 back-end rules.
    expect(be.held).toHaveLength(20);
    expect(fe.held.length + fe.rest.length).toBe(allFactors("front_end").length);
  });

  it("puts offer, guarantee, call to action, testimonials and track record under all inputs", () => {
    for (const bucket of ["front_end", "back_end"] as const) {
      const rest = splitFactors(allFactors(bucket)).rest.map((f) => f.key);
      for (const key of ["r1.offer_clarity", "r1.offer_value", "r1.guarantee", "r1.cta", "r1.testimonials", "r1.track_record"]) expect(rest, key).toContain(key);
    }
    // The one guarantee rule that held: a promised number of winning trades hurts back-end promos. It stays shown there.
    expect(splitFactors(allFactors("back_end")).held.map((f) => f.key)).toContain("r2.x_win_count_guarantee");
  });
});

describe("gaps need the product's own top third", () => {
  const t: TopThird = {
    minProductPromos: 3,
    byProduct: { "ABC:fe": { n: 5, top: 2, levels: { "opening.hook": 2 } }, "TWO:fe": { n: 2, top: 1, levels: { "opening.hook": 1 } } },
    byBucket: { fe: { n: 81, top: 27, levels: { "opening.hook": 2 } } },
  };
  it("hides gaps without a product baseline, with too few promos, or for a copy-only prediction", () => {
    expect(productTopThird(t, "ABC", "fe", "full")).toEqual({ levels: { "opening.hook": 2 }, n: 5 });
    expect(productTopThird(t, "ABC", "fe", null)).not.toBeNull();
    expect(productTopThird(t, "JA2", "fe", null)).toBeNull(); // never the bucket-wide levels
    expect(productTopThird(t, "TWO", "fe", "full")).toBeNull();
    expect(productTopThird(t, "ABC", "fe", "copy_only")).toBeNull();
    expect(productTopThird(t, null, "fe", null)).toBeNull();
  });
  it("on the real top-third file", async () => {
    const real = await loadTopThird();
    expect(productTopThird(real, "TPU", "fe", "full")).not.toBeNull();
    expect(productTopThird(real, "JA2", "fe", "copy_only")).toBeNull();
    expect(productTopThird(real, "JA2", "be", null)).toBeNull();
  });
  it("and no gap is marked when there is none", () => {
    const f = buildFactors({ answers: { opening: { hook: 0 } }, traits: null, bucket: "front_end", topThird: {} });
    expect(f[0]).toMatchObject({ status: "held", gap: false });
  });
});

describe("firewall", () => {
  it("no reader file imports the staff-facing explanations, ranges or provenance", () => {
    const dir = join(HERE, "readers");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".ts"))) {
      const src = readFileSync(join(dir, file), "utf8");
      expect(src, file).not.toMatch(/factor-help|factor-labels|copy-range|provenance|\/ui\//);
    }
  });
});
