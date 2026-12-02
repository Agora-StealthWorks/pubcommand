import { describe, expect, it } from "vitest";
import { reviewLinkHints } from "./pipeline";

/** After a review: the detected (code-matched) details lead the registry hints; they are never written as promo text. */
describe("reviewLinkHints", () => {
  const offer = { publisher: "Banyan Hill", publisherInferred: false };

  it("puts the detected publisher, product and gurus before the review's own", () => {
    const hints = reviewLinkHints(offer, { product: "Sovereign Investor", expert: "Ted Bauman" }, { publisher: "The Oxford Club", publisherInferred: false, gurus: ["Alexander Green", " "], product: "TPU" });
    expect(hints).toEqual({ publisher: ["The Oxford Club", "Banyan Hill"], product: ["TPU", "Sovereign Investor"], experts: ["Alexander Green", "Ted Bauman"] });
  });

  it("never uses an inferred publisher, and works without detected details", () => {
    const inferred = { publisher: "Guessed House", publisherInferred: true };
    expect(reviewLinkHints(inferred, null, { publisher: "Also Guessed", publisherInferred: true, gurus: [], product: "" })).toEqual({ publisher: [], product: [], experts: [] });
    expect(reviewLinkHints(offer, { product: "Letter", expert: null })).toEqual({ publisher: ["Banyan Hill"], product: ["Letter"], experts: [] });
  });
});
