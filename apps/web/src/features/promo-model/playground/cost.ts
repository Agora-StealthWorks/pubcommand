/**
 * Reader playground: the cost estimate shown before a run and the spending cap. Pure (the page and the server action
 * use the same function).
 *
 * How it is estimated: every request is built ahead of time with the real `buildBlindRequest` (system prompt + promo
 * text or excerpt + answer schema), so its size in characters is exact. Characters become tokens at 2.6 characters per
 * token (measured on Claude Opus 5.5's readings of these promos, Dec 2026: r1 averaged 25,210 input tokens; other
 * models' tokenizers count fewer, so this errs high). Each answer is counted at a fixed, generous output size per part
 * (Opus 5.5 averaged 473 / 535 / 71 tokens for r1 / r2 / opening; reasoning models write more). Tokens × the model's
 * OpenRouter price per token, × runs per promo. Prompt caching is ignored, so the real bill is usually lower.
 */
import { PLAYGROUND_PARTS, STORED, type PlaygroundModels, type PlaygroundPart } from "./models";

export const CHARS_PER_TOKEN = 2.6;
/** Output tokens counted per answer. */
export const OUTPUT_TOKENS: Record<PlaygroundPart, number> = { r1: 1500, r2: 1200, opening: 300, h2h: 2500 };

/** Default spending cap per run, in US dollars. A platform admin can raise it up to MAX_CAP_USD for one run. */
export const DEFAULT_CAP_USD = 50;
export const MAX_CAP_USD = 500;
/** Monthly playground budget (platform setting), on top of the per-run cap. A platform admin can raise it. */
export const DEFAULT_MONTHLY_BUDGET_USD = 50;
export const MAX_MONTHLY_BUDGET_USD = 2000;

/** One promo's request sizes in characters (system + input + schema), by part. */
export type PromoSize = { key: string; chars: Record<"r1" | "r2" | "opening", number> };
/** One head-to-head group: its members and its request size in characters. */
export type GroupSize = { id: number; members: string[]; chars: number };
export type Pricing = Record<string, { prompt: number; completion: number }>;

export type PartEstimate = { requests: number; inputTokens: number; outputTokens: number; usd: number };
export type CostEstimate = { usd: number; byPart: Record<PlaygroundPart, PartEstimate>; largestTokens: Record<PlaygroundPart, number>; missingPrice: string[] };

export const tokensFor = (chars: number) => Math.ceil(chars / CHARS_PER_TOKEN);

/** The head-to-head groups a sample needs: every group with at least one sampled promo. */
export function groupsFor(sample: readonly string[], groups: readonly GroupSize[]): GroupSize[] {
  const keys = new Set(sample);
  return groups.filter((g) => g.members.some((m) => keys.has(m)));
}

/** Estimated cost of a run: the sampled promos (and their head-to-head groups), the picks, runs per promo, prices. */
export function estimateCost(input: { promos: readonly PromoSize[]; groups: readonly GroupSize[]; models: PlaygroundModels; runs: number; pricing: Pricing }): CostEstimate {
  const runs = Math.max(1, Math.min(3, Math.round(input.runs)));
  const byPart = {} as Record<PlaygroundPart, PartEstimate>;
  const largestTokens = {} as Record<PlaygroundPart, number>;
  const missingPrice: string[] = [];
  let usd = 0;
  for (const part of PLAYGROUND_PARTS) {
    const sizes = part === "h2h" ? input.groups.map((g) => g.chars) : input.promos.map((p) => p.chars[part]);
    largestTokens[part] = sizes.length ? tokensFor(Math.max(...sizes)) : 0;
    const model = input.models[part];
    if (model === STORED) {
      byPart[part] = { requests: 0, inputTokens: 0, outputTokens: 0, usd: 0 };
      continue;
    }
    const requests = sizes.length * runs;
    const inputTokens = sizes.reduce((s, c) => s + tokensFor(c), 0) * runs;
    const outputTokens = requests * OUTPUT_TOKENS[part];
    const price = input.pricing[model];
    if (!price) missingPrice.push(model);
    const partUsd = price ? inputTokens * price.prompt + outputTokens * price.completion : 0;
    byPart[part] = { requests, inputTokens, outputTokens, usd: partUsd };
    usd += partUsd;
  }
  return { usd, byPart, largestTokens, missingPrice: [...new Set(missingPrice)] };
}

/** "$12.34" (under a dollar: "$0.42"; under a cent: "under $0.01"). */
export function formatUsd(usd: number): string {
  if (usd > 0 && usd < 0.01) return "under $0.01";
  return `$${usd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** The cap for a run: the default, or what a platform admin typed (between the default and MAX_CAP_USD). */
export function capFor(requested: number | null, isPlatformAdmin: boolean): number {
  if (!isPlatformAdmin || requested === null || !Number.isFinite(requested)) return DEFAULT_CAP_USD;
  return Math.min(MAX_CAP_USD, Math.max(1, Math.round(requested)));
}
