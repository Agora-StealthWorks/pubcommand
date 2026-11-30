import { describe, expect, it } from "vitest";
import { trainingGroupRows } from "./artifacts";
import { buildH2hGroup, h2hPosition, parseCorpusExcerpt, type CorpusPromo } from "./h2h-group";
import { buildBlindRequest } from "./readers/firewall";

const copy = (word: string) => `${word} `.repeat(400);
const excerptFile = (opening: string, closing = "") =>
  `LAUNCH MONTH: August 2025\nOFFER TYPE: front-end (low-price entry offer to new readers)\n\n--- OPENING (first ~1800 words) ---\n${opening}\n\n--- CLOSING (last ~900 words) ---\n${closing}\n`;
const row = (key: string, launchMonth: string, extra: Partial<CorpusPromo> = {}): CorpusPromo => ({ key, product: "TPU", bucket: "fe", launchMonth, excerpt: excerptFile(`opening of ${key}`, `close of ${key}`), ...extra });
const self = { cleanCopy: copy("mine"), launchMonth: "2026-01", bucket: "fe" as const, codeKey: "TPUNEW1", product: "TPU" };

describe("corpus excerpts", () => {
  it("splits the stored excerpt file back into opening and closing", () => {
    expect(parseCorpusExcerpt(excerptFile("Dear reader, hello.", "Click below."))).toEqual({ opening: "Dear reader, hello.", closing: "Click below." });
    expect(parseCorpusExcerpt(excerptFile("Only an opening."))).toEqual({ opening: "Only an opening.", closing: "" });
  });
});

describe("head-to-head group", () => {
  it("takes the product's earlier promos in the bucket, most recent first, capped at 14 others", () => {
    const corpus = [
      ...Array.from({ length: 20 }, (_, i) => row(`TPUA${i}`, `2024-${String((i % 12) + 1).padStart(2, "0")}`)),
      row("TPULATER", "2026-03"),
      row("BRKX", "2025-01", { product: "BRK" }),
      row("TPUBE", "2025-01", { bucket: "be" }),
      row("TPUNEW-1", "2025-02"),
    ];
    const g = buildH2hGroup({ self, corpus, own: [{ id: "p1", codeKey: "TPUOWN", launchMonth: "2025-12", bucket: "fe", cleanCopy: copy("own") }] })!;
    expect(g.others).toBe(14);
    expect(g.items[0]!.label).toBe("self");
    const labels = g.items.slice(1).map((i) => i.label);
    expect(labels[0]).toBe("promo:p1");
    expect(labels).not.toContain("corpus:TPULATER"); // launched after this promo
    expect(labels).not.toContain("corpus:BRKX");
    expect(labels).not.toContain("corpus:TPUBE");
    expect(labels).not.toContain("corpus:TPUNEW-1"); // the promo's own code
    const months = g.items.slice(1).map((i) => i.launchMonth ?? "");
    expect([...months].sort().reverse()).toEqual(months);
  });

  it("with no launch month, every earlier promo of the product counts", () => {
    const g = buildH2hGroup({ self: { ...self, launchMonth: null }, corpus: [row("TPU1", "2026-05"), row("TPU2", "2026-06")], own: [] })!;
    expect(g.others).toBe(2);
    expect(g.items[0]!.launchMonth).toBeUndefined();
  });

  it("is off with fewer than two others or no product", () => {
    expect(buildH2hGroup({ self, corpus: [row("TPU1", "2025-01")], own: [] })).toBeNull();
    expect(buildH2hGroup({ self: { ...self, product: "" }, corpus: [row("TPU1", "2025-01"), row("TPU2", "2025-02")], own: [] })).toBeNull();
  });

  it("never carries pullRank into the judge's request (real training corpus)", async () => {
    const corpus = await trainingGroupRows();
    for (const r of corpus) expect(Object.keys(r).sort()).toEqual(["bucket", "excerpt", "key", "launchMonth", "product"]);
    // Even if a caller hands rows that still hold results, the group items are picked field by field.
    const leaky = corpus.map((r) => ({ ...r, pullRank: 0.987654321, pull: -3.21 }));
    const g = buildH2hGroup({ self: { ...self, launchMonth: "2027-01" }, corpus: leaky, own: [] })!;
    expect(g.others).toBe(14);
    for (const item of g.items) expect(Object.keys(item).sort()).toEqual(expect.arrayContaining(["excerpt", "label", "offerType"]));
    expect(JSON.stringify(g.items)).not.toMatch(/pullRank|0\.987654321|-3\.21/);
    const request = buildBlindRequest("h2h", { items: g.items, shuffleSeed: 1 });
    const sent = JSON.stringify({ system: request.system, input: request.input });
    expect(sent).not.toMatch(/pullRank|pull_rank|0\.987654321|corpus:[A-Z0-9]/);
    expect(request.order).toHaveLength(15);
  });

  it("averages the promo's position over the judge's runs", () => {
    expect(h2hPosition([["a", "self", "b"], ["self", "a", "b"]])).toEqual({ position: 0.5, groupSize: 3 });
    expect(h2hPosition([["a", "b"]])).toBeNull();
  });
});
