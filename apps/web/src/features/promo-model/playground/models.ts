/**
 * Reader playground: which reader models staff can pick for each reading part, and the checks a pick must pass
 * against OpenRouter's live model list when a run starts. Pure.
 */
import type { OpenRouterModel } from "@pubcommand/ai";

/** The four reading parts a playground run can swap. */
export const PLAYGROUND_PARTS = ["r1", "r2", "opening", "h2h"] as const;
export type PlaygroundPart = (typeof PLAYGROUND_PARTS)[number];

export const PART_LABELS: Record<PlaygroundPart, string> = {
  r1: "Full reading (50 questions)",
  r2: "Second reading (learned questions and timing)",
  opening: "Opening reading (first ~170 words)",
  h2h: "Head-to-head judge",
};

/** Keep the production readers' stored answers for this part: nothing is read again, no cost. */
export const STORED = "stored";

/**
 * Production's reader on OpenRouter. Production calls Anthropic directly with `claude-opus-5-5` (packages/ai
 * DEFAULT_MODEL); this is the same model through OpenRouter.
 */
export const PRODUCTION_READER = "anthropic/claude-opus-5.5";

/** The picks offered (OpenRouter ids, checked against the live list on 2026-12-01). Missing ones are hidden. */
export const READER_CHOICES: { id: string; label: string }[] = [
  { id: PRODUCTION_READER, label: "Claude Opus 5.5 (production reader)" },
  { id: "anthropic/claude-sonnet-5.5", label: "Claude Sonnet 5.5" },
  { id: "anthropic/claude-fable-5.2", label: "Claude Fable 5.2" },
  { id: "anthropic/claude-haiku-5.5", label: "Claude Haiku 5.5" },
  { id: "google/gemini-4-carbon", label: "Gemini 4 Carbon (tested Dec 2026)" },
  { id: "google/gemini-4-neon", label: "Gemini 4 Neon" },
  { id: "google/gemini-4-hydrogen", label: "Gemini 4 Hydrogen" },
  { id: "openai/gpt-6.2-astra", label: "GPT-6.2 Astra" },
  { id: "openai/gpt-6.2-sol", label: "GPT-6.2 Sol" },
  { id: "openai/gpt-5.5", label: "GPT-5.5" },
  { id: "deepseek/deepseek-v4-pro", label: "DeepSeek V4 Pro" },
  { id: "deepseek/deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash" },
];

/** Model families the new-model watch reports (plus any other maker's model with a large context). */
export const WATCHED_FAMILIES = ["anthropic/", "google/", "openai/", "deepseek/"] as const;
/** "Large context": enough for a full promo reading (the biggest head-to-head group is about 150,000 tokens). */
export const LARGE_CONTEXT = 200_000;

export type PlaygroundModels = Record<PlaygroundPart, string>;

/** The default pick: production's reader for every part. */
export const DEFAULT_MODELS: PlaygroundModels = { r1: PRODUCTION_READER, r2: PRODUCTION_READER, opening: PRODUCTION_READER, h2h: PRODUCTION_READER };

/** An OpenRouter id as typed (letters, digits, `/`, `.`, `-`, `_`, `:`, `~`). */
export const isModelId = (value: string) => /^~?[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._:-]*$/i.test(value);

/** Read the four picks from form fields `model_<part>`; anything not a model id or `stored` is an error. */
export function parseModels(get: (key: string) => string | null): { models: PlaygroundModels } | { error: string } {
  const models = { ...DEFAULT_MODELS };
  for (const part of PLAYGROUND_PARTS) {
    const value = (get(`model_${part}`) ?? "").trim() || PRODUCTION_READER;
    if (value !== STORED && !isModelId(value)) return { error: `"${value.slice(0, 60)}" is not an OpenRouter model id.` };
    models[part] = value;
  }
  if (PLAYGROUND_PARTS.every((part) => models[part] === STORED)) return { error: "Pick a reader for at least one part (all four keep the stored answers)." };
  return { models };
}

/**
 * Check every pick against OpenRouter's live list: the model must exist, take a strict JSON schema and have room for
 * the part's largest request. Returns the problems (empty when all pass).
 */
export function checkModels(models: PlaygroundModels, available: readonly OpenRouterModel[], largestTokens: Record<PlaygroundPart, number>): string[] {
  const byId = new Map(available.map((m) => [m.id, m]));
  const problems: string[] = [];
  for (const part of PLAYGROUND_PARTS) {
    const id = models[part];
    if (id === STORED) continue;
    const m = byId.get(id);
    if (!m) problems.push(`${PART_LABELS[part]}: OpenRouter has no model "${id}".`);
    else if (!m.structured) problems.push(`${PART_LABELS[part]}: ${id} cannot answer to a strict JSON schema.`);
    else if (m.contextLength && m.contextLength < largestTokens[part] * 1.1) problems.push(`${PART_LABELS[part]}: ${id} reads at most ${m.contextLength.toLocaleString("en-US")} tokens; the largest request is about ${largestTokens[part].toLocaleString("en-US")}.`);
  }
  return problems;
}

/** A short description of a run's readers, e.g. "r1 Gemini 4 Carbon · r2, opening, h2h stored". */
export function describeModels(models: PlaygroundModels): string {
  const label = (id: string) => (id === STORED ? "stored answers" : (READER_CHOICES.find((c) => c.id === id)?.label.replace(/ \(.*\)$/, "") ?? id));
  const groups = new Map<string, PlaygroundPart[]>();
  for (const part of PLAYGROUND_PARTS) groups.set(models[part], [...(groups.get(models[part]) ?? []), part]);
  return [...groups.entries()].map(([id, parts]) => `${parts.join(", ")}: ${label(id)}`).join(" · ");
}
