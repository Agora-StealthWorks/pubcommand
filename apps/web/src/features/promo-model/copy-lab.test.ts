import { describe, expect, it } from "vitest";
import { buildLabGroup, copyLabNewHref, h2hBand, heldFactors, mergeRankings, separatingAnswers, variantLabel, variantOrder, type VariantAnswers } from "./copy-lab";
import type { CorpusPromo } from "./h2h-group";
import { buildBlindRequest } from "./readers/firewall";

const v = variantLabel;

describe("mergeRankings and too close to call", () => {
  it("orders variants by average group position and agrees when both runs pick the same top", () => {
    const run1 = { ranking: [v("B"), "corpus:X1", v("A"), v("C"), "corpus:X2"] };
    const run2 = { ranking: ["corpus:X1", v("B"), v("C"), v("A"), "corpus:X2"] };
    const m = mergeRankings([run1, run2]);
    expect(m.order).toEqual(["B", "A", "C"]);
    expect(m.tooClose).toBe(false);
    expect(m.positions).toEqual({ B: 0.5, A: 2.5, C: 2.5 });
    expect(m.groupSize).toBe(5);
    expect(variantOrder(run2.ranking)).toEqual(["B", "C", "A"]);
  });

  it("is too close to call when the runs' top variants differ, or only one run answered", () => {
    const m = mergeRankings([{ ranking: [v("A"), v("B")] }, { ranking: [v("B"), v("A")] }]);
    expect(m.tooClose).toBe(true);
    expect(m.order).toEqual(["A", "B"]); // tie keeps run 1's order
    expect(mergeRankings([{ ranking: [v("A"), v("B")] }]).tooClose).toBe(true);
    // A past promo on top in one run does not make it too close: only the variants' order counts.
    expect(mergeRankings([{ ranking: ["corpus:Z", v("A"), v("B")] }, { ranking: [v("A"), "corpus:Z", v("B")] }]).tooClose).toBe(false);
  });

  it("h2h band in thirds", () => {
    expect(h2hBand(0, 10).band).toBe("high");
    expect(h2hBand(4.5, 10).band).toBe("middle");
    expect(h2hBand(9, 10).band).toBe("low");
  });
});

describe("separating answers", () => {
  const answers: VariantAnswers[] = [
    { key: "A", lead: { hook: 3, new: 3, one: 2, spec: 3, gut: 8 }, r2: { x_new_to_own: 1, x_scale_headline: 0, proof: 3, t_rising: 3 } },
    { key: "B", lead: { hook: 1, new: 1, one: 2, spec: 0, gut: 5 }, r2: { x_new_to_own: 1, x_scale_headline: 3, proof: 0, t_rising: 0 } },
    { key: "C", lead: { hook: 1, new: 2, one: 0, spec: 1, gut: 4 }, r2: { x_new_to_own: 0, x_scale_headline: 0, proof: 1, t_rising: 0 } },
  ];

  it("uses held (and reversed) rules only, and drops timing answers without a mail month", () => {
    const keys = heldFactors(answers, "front_end", false).map((f) => f.factor);
    expect(keys).toContain("lead.hook");
    expect(keys).toContain("r2.x_scale_headline"); // reversed: a money-pool headline did worse
    expect(keys).not.toContain("lead.spec"); // no rule
    expect(keys).not.toContain("lead.gut");
    expect(keys).not.toContain("r2.t_rising");
    expect(heldFactors(answers, "front_end", true).map((f) => f.factor)).toContain("r2.t_rising");
  });

  it("picks the three largest differences, signed by the rule's direction", () => {
    const s = separatingAnswers(answers, "front_end", false);
    expect(s.A!.map((x) => x.factor)).toEqual(["lead.hook", "lead.new", "r2.x_scale_headline"]); // no money-pool headline counts in its favour
    expect(s.A![0]).toMatchObject({ value: 3, othersMean: 1, edge: 2 });
    expect(s.A!.every((x) => x.edge > 0)).toBe(true);
    // B's money-pool headline is a reversed rule: more of it hurts.
    const b = s.B!.find((x) => x.factor === "r2.x_scale_headline")!;
    expect(b.edge).toBeLessThan(0);
    expect(s.B![0]!.factor).toBe("r2.x_scale_headline");
    expect(s.C!.length).toBeLessThanOrEqual(3);
    expect(s.A![0]!.label).toMatch(/lead/i);
  });
});

describe("the judge request (firewall)", () => {
  const COPY = (word: string) => `Dear Reader, ${`${word} is the quiet trade that changes everything this winter. `.repeat(60)}`;
  const corpus = [
    { key: "TPUSECRET1", product: "TPU", bucket: "fe", launchMonth: "2025-03", excerpt: `LAUNCH MONTH: March 2025\n\n--- OPENING (first ~1800 words) ---\n${COPY("Copper")}\n\n--- CLOSING (last ~900 words) ---\nJoin now.`, pullRank: 0.987654 },
    { key: "TPUSECRET2", product: "TPU", bucket: "fe", launchMonth: "2025-06", excerpt: COPY("Uranium"), pullRank: 0.123456 },
    { key: "TPUSECRET3", product: "TPU", bucket: "fe", launchMonth: "2025-08", excerpt: COPY("Lithium"), pullRank: 0.555555 },
    { key: "AWNOTHER1", product: "AWN", bucket: "fe", launchMonth: "2025-08", excerpt: COPY("Gold"), pullRank: 0.5 },
  ] as unknown as CorpusPromo[];

  it("holds the variants plus up to 10 past promos of the product, and never pull ranks, codes, labels or titles", () => {
    const group = buildLabGroup({
      variants: [{ key: "A", cleanCopy: COPY("Silver") }, { key: "B", cleanCopy: COPY("Nickel") }],
      product: "TPU",
      bucket: "fe",
      launchMonth: "2026-12",
      corpus,
      own: [],
    });
    expect(group.pastPromos).toBe(3);
    expect(group.items.map((i) => i.label).slice(0, 2)).toEqual(["variant:A", "variant:B"]);
    for (const seed of [1, 2]) {
      const request = buildBlindRequest("h2h", { items: group.items, shuffleSeed: seed });
      const sent = JSON.stringify({ system: request.system, input: request.input, schema: request.schema });
      expect(sent).not.toMatch(/pullRank|pull_rank|0\.987654|0\.123456|TPUSECRET|AWNOTHER|variant:|corpus:|The 3:58 trade/);
      expect(sent).toContain("Silver");
      expect(sent).not.toContain("Gold"); // another product
      expect(request.order).toHaveLength(5);
    }
    // The two runs see different orders.
    expect(buildBlindRequest("h2h", { items: group.items, shuffleSeed: 1 }).order).not.toEqual(buildBlindRequest("h2h", { items: group.items, shuffleSeed: 2 }).order);
  });

  it("caps past promos at 10 and leaves them out without a product", () => {
    const many = Array.from({ length: 14 }, (_, i) => ({ key: `TPU${i}`, product: "TPU", bucket: "fe", launchMonth: `2024-${String((i % 12) + 1).padStart(2, "0")}`, excerpt: COPY(`W${i}`) }));
    const variants = [{ key: "A", cleanCopy: COPY("Silver") }, { key: "B", cleanCopy: COPY("Nickel") }];
    expect(buildLabGroup({ variants, product: "TPU", bucket: "fe", launchMonth: null, corpus: many, own: [] }).pastPromos).toBe(10);
    expect(buildLabGroup({ variants, product: "", bucket: "fe", launchMonth: null, corpus: many, own: [] }).items).toHaveLength(2);
  });
});

describe("copyLabNewHref", () => {
  it("pre-fills the promo and the draft", () => {
    expect(copyLabNewHref("p 1", "v2")).toBe("/promo-studio/copy-lab?new=1&promo=p%201&version=v2");
  });
});
