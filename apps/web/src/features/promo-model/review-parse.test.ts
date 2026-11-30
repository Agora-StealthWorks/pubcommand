import { describe, expect, it } from "vitest";
import { SAMPLE_ANSWER } from "../../../../../modules/promo-studio/fixtures";
import { sectionTexts, splitSections } from "../../../../../modules/promo-studio/sections";
import { breakdownFromSections, headlineFromSections, readBreakdown } from "./review-parse";

const sections = sectionTexts(splitSections(SAMPLE_ANSWER, true));

describe("headline from the review", () => {
  it("reads eyebrow, headline and subhead; 'None' is null", () => {
    expect(headlineFromSections(sections)).toEqual({
      eyebrow: null,
      headline: "The 4-Minute Morning Habit",
      subhead: "Why one forgotten kitchen spice may matter more for your joints than anything in your medicine cabinet",
    });
  });

  it("is empty for a missing or garbled section", () => {
    expect(headlineFromSections(null)).toEqual({ eyebrow: null, headline: null, subhead: null });
    expect(headlineFromSections({ HEADLINE: "nothing labelled here" })).toEqual({ eyebrow: null, headline: null, subhead: null });
  });
});

describe("breakdown from the review", () => {
  it("fills the offer, expert, mechanism and tease", () => {
    const b = breakdownFromSections(sections)!;
    expect(b).toMatchObject({
      about: "Less morning stiffness",
      bigIdea: expect.stringContaining("forgotten kitchen spice"),
      mechanism: "A morning spice ritual",
      expert: "Dr. Alan Reyes",
      product: "Vital Gazette Letter",
      price: "$99 a year regular; $39 today",
      payment: "Yearly",
      premiums: ["The Morning Ritual Guide", "The Joint Kitchen"],
      guarantee: "90-day money-back, no questions",
      urgency: "Offer ends at midnight",
      teased: { what: "an ingredient (a kitchen spice)", guess: "Turmeric", confidence: "high" },
      editedByStaff: false,
    });
  });

  it("works on a review without INTEL and with no tease", () => {
    const b = breakdownFromSections({ OFFER: "Product: Daily Edge\nWhat it is: Trading service\nPrices: $49\nGuarantee: None", TEASE: "NONE" })!;
    expect(b).toMatchObject({ product: "Daily Edge", about: "Daily Edge: Trading service", price: "$49", guarantee: null, teased: null, expert: null });
  });

  it("is null when the review has none of OFFER, TEASE or INTEL", () => {
    expect(breakdownFromSections({ HEADLINE: "Headline: x" })).toBeNull();
    expect(breakdownFromSections(undefined)).toBeNull();
  });

  it("reads a stored breakdown back, keeping the staff flag", () => {
    const b = breakdownFromSections(sections)!;
    expect(readBreakdown({ ...b, editedByStaff: true })).toEqual({ ...b, editedByStaff: true });
    expect(readBreakdown("nope")).toBeNull();
    expect(readBreakdown({ premiums: [1, "A"], teased: { what: "" } })).toMatchObject({ premiums: ["A"], teased: null, editedByStaff: false });
  });
});
