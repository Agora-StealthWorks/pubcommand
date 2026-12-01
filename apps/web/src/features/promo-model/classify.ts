/**
 * Jev as a decision engine for the promo's bucket (front-end or back-end) when nobody set it and the promo type does
 * not say. Jev reads the opening (~2,000 words) and the close (~800 words), where the offer is pitched and priced.
 * Only a confident answer (≥ 0.8) is used; otherwise, or when Jev is not set up, the caller keeps today's behavior.
 */
import { askJev } from "@pubcommand/ai";
import type { PromoBucket } from "./view-types";

/** Below this confidence Jev's answer is not used. */
export const BUCKET_MIN_CONFIDENCE = 0.8;
const OPENING_WORDS = 2000;
const CLOSE_WORDS = 800;

const BUCKET_QUESTION = {
  bucket: {
    type: "choice" as const,
    instructions: "Is this financial-newsletter promo a front-end or a back-end offer?",
    criteria: {
      front_end: "Front-end: an acquisition offer to new buyers who are not yet subscribers, usually at a low entry price (a newsletter subscription, a trial, a small first purchase).",
      back_end: "Back-end: monetization of existing subscribers: upgrades, premium or high-ticket services, trading services, mega-bundles or lifetime packages, or a webinar selling a high-ticket service.",
    },
  },
};

/** The opening ~2,000 words and the close ~800 words of the copy (the whole copy when it is shorter). */
export function bucketExcerpt(copy: string): string {
  const words = copy.trim().split(/\s+/).filter(Boolean);
  if (words.length <= OPENING_WORDS + CLOSE_WORDS) return words.join(" ");
  return `${words.slice(0, OPENING_WORDS).join(" ")}\n\n[…]\n\n${words.slice(-CLOSE_WORDS).join(" ")}`;
}

/** Jev's bucket for the copy, or null when Jev is not available, the copy is empty or the answer is not confident. */
export async function classifyBucket(copy: string): Promise<{ bucket: PromoBucket; confidence: number } | null> {
  const excerpt = bucketExcerpt(copy);
  if (!excerpt) return null;
  const result = await askJev(excerpt, BUCKET_QUESTION, { timeoutMs: 5000 });
  const answer = result?.answers.bucket;
  if (!answer) return null;
  if (answer.choice !== "front_end" && answer.choice !== "back_end") return null;
  if (!(answer.confidence >= BUCKET_MIN_CONFIDENCE)) return null;
  return { bucket: answer.choice, confidence: answer.confidence };
}
