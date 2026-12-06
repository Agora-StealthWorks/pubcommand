import { describe, expect, it } from "vitest";
import { brandProfile } from "@pubcommand/core";
import { cleanPairs, googleExportUrl, scrubPersonal, splitForFaq } from "./faq-import";
import { gapDraftPrompt } from "./gap-draft";
import { adviceHits, renderGuide } from "./guide";
import { isStale } from "./records";
import { CATEGORIES, SOURCE_LABELS } from "./taxonomy";

describe("FAQ import", () => {
  it("cleans, dedupes and skips known questions", () => {
    const pairs = cleanPairs(
      [
        { question: "How do I log in", answer: "Use the email you joined with and click Forgot password.", category: "howto", audience: "member" },
        { question: "how do I log in?", answer: "Duplicate.", category: "faqs", audience: "public" },
        { question: "Can I get a refund?", answer: "Yes, within 30 days.", category: "pricing", audience: "nobody" },
        { question: "Where is my issue?", answer: "In your inbox.", category: "faqs", audience: "public" },
        { question: "x", answer: "too short" },
      ],
      new Set(["where is my issue"]),
    );
    expect(pairs.map((p) => p.question)).toEqual(["How do I log in?", "Can I get a refund?"]);
    expect(pairs[1]).toMatchObject({ category: "faqs", audience: "member" });
  });

  it("removes personal details", () => {
    expect(scrubPersonal("Email jane@example.com or call 555-123-4567, card 4111 1111 1111 1111")).toBe("Email [email removed] or call [number removed], card [number removed]");
  });

  it("splits long text at breaks and caps the parts", () => {
    const text = Array.from({ length: 50 }, (_, i) => `Paragraph ${i} ${"x".repeat(90)}`).join("\n\n");
    const { parts, truncated } = splitForFaq(text, 1000, 3);
    expect(parts).toHaveLength(3);
    expect(truncated).toBe(true);
    expect(parts.every((p) => p.length <= 1000 && p.startsWith("Paragraph"))).toBe(true);
  });

  it("turns only Google Doc and Sheet links into export links", () => {
    expect(googleExportUrl("https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUv/edit")).toBe("https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUv/export?format=txt");
    expect(googleExportUrl("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUv/edit#gid=0")).toBe("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUv/export?format=csv");
    expect(googleExportUrl("https://evil.example.com/document/d/1AbCdEfGhIjKlMnOpQrStUv")).toBeNull();
  });
});

describe("agent settings", () => {
  const brand = brandProfile({ name: "Acme", niche: "finance" });
  const base = { name: "Chat", personaName: "Merlin", surface: "chat", scope: { categories: ["faqs", "pricing"] as ("faqs" | "pricing")[], audiences: ["public"] as "public"[] }, instructions: "", escalation: "" };

  it("uses the tone, topics to avoid and pricing script", () => {
    const text = renderGuide({ profile: { ...base, tone: "calm", avoidTopics: "- Upcoming launches\nStaff names", pricingScript: "{service} is {price}." }, brand, tools: [] });
    expect(text).toContain("Be calm, patient");
    expect(text).toContain("Upcoming launches; Staff names");
    expect(text).toContain('"{service} is {price}."');
  });

  it("defaults to warm and leaves the pricing script out without the pricing category", () => {
    const text = renderGuide({ profile: { ...base, scope: { categories: ["faqs"], audiences: ["public"] }, pricingScript: "{price}" }, brand, tools: [] });
    expect(text).toContain("Be warm and friendly");
    expect(text).not.toContain("answer in this shape");
  });

  it("flags advice wording but not policy wording", () => {
    expect(adviceHits("You should buy this now", "It's risk-free")).toEqual(["you should buy", "risk-free"]);
    expect(adviceHits("Every membership has a 60-day money-back guarantee.")).toEqual([]);
  });
});

describe("misc", () => {
  it("marks records older than six months as needing a check", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    expect(isStale(new Date("2026-05-01T00:00:00Z"), now)).toBe(true);
    expect(isStale(new Date("2026-10-01T00:00:00Z"), now)).toBe(false);
  });

  it("has the promos category and new sources", () => {
    expect(CATEGORIES.promos.label).toBe("Promos & presentations");
    expect(SOURCE_LABELS["faq-import"]).toBe("FAQ import");
  });

  it("wraps gap sources as data", () => {
    expect(gapDraftPrompt("Acme", "Can I pause?", [{ kind: "record", title: 'Pause "policy"', text: "Yes, for 3 months." }])).toContain(`<source n="1" kind="record" title="Pause 'policy'">`);
  });
});
