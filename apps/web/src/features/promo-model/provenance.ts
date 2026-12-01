/**
 * Which models produced an analysis, in plain names: the Promo Analyzer model (the prediction's modelVersion, e.g.
 * "Promo Model v1") and the LLMs per reading part (promo_readings.reader_model / promo_predictions.reader_models).
 * The one place a model id becomes a display name. Pure.
 */

/** What each reading part is, in words. */
export const PART_ROLE: Record<string, string> = {
  r1: "readers",
  r2: "readers",
  opening: "readers",
  lead: "readers",
  h2h: "head-to-head judge",
  transcribe: "vision transcription",
  transcript: "vision transcription",
  review: "written review",
};

const FAMILY: Record<string, string> = { opus: "Opus", sonnet: "Sonnet", haiku: "Haiku", fable: "Fable" };

/** A version written with dashes ("5-5", "4-5-20250929") → "5.5", "4.5" (a trailing date is dropped). */
function dotted(parts: string[]): string {
  const nums = parts.filter((p) => /^\d{1,2}$/.test(p));
  return nums.join(".");
}

/**
 * A model id → its display name: "claude-opus-5-5" → "Claude Opus 5.5", "claude-3-5-sonnet-20241022" →
 * "Claude Sonnet 3.5", "anthropic/claude-sonnet-4.5" → "Claude Sonnet 4.5", "google/gemini-2.5-pro" → "Gemini 2.5 Pro",
 * "openai/gpt-5" → "GPT-5", "claude-testbed" → "Claude (testbed readings)". Unknown ids are returned as they are.
 */
export function modelDisplayName(id: string | null | undefined): string {
  const raw = (id ?? "").trim();
  if (!raw || raw === "default") return "Default model";
  const bare = raw.replace(/^[a-z0-9-]+\//i, "").replace(/^(us|eu|apac|global)\.anthropic\./i, "").replace(/\[.*\]$/, "").replace(/-v\d+:\d+$/, "");
  const lower = bare.toLowerCase();
  if (lower === "claude-testbed") return "Claude (testbed readings)";
  if (lower.startsWith("claude")) {
    const parts = lower.replace(/\./g, "-").split("-").slice(1);
    const family = parts.find((p) => FAMILY[p]);
    if (!family) return "Claude";
    const version = dotted(parts.filter((p) => p !== family));
    return `Claude ${FAMILY[family]}${version ? ` ${version}` : ""}`;
  }
  if (lower.startsWith("gemini")) return bare.split("-").map((w, i) => (i === 0 ? "Gemini" : /^\d/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
  if (lower.startsWith("gpt")) return bare.toUpperCase().replace(/^GPT-?/, "GPT-");
  return raw;
}

export type LlmUse = { model: string; name: string; parts: string[]; roles: string };

const PART_ORDER = ["r1", "r2", "opening", "lead", "h2h", "transcribe", "transcript", "review"];

/**
 * Reading part → model id, grouped by display name in the pipeline's order: "Claude Opus 5.5 (readers, head-to-head
 * judge)", "Claude Opus 5.5 (vision transcription)" when the transcription used another id. Empty ids are skipped.
 */
export function llmUses(models: Record<string, string | null | undefined>): LlmUse[] {
  const byName = new Map<string, LlmUse>();
  const parts = Object.keys(models).sort((a, b) => (PART_ORDER.indexOf(a) + 1 || 99) - (PART_ORDER.indexOf(b) + 1 || 99));
  for (const part of parts) {
    const id = models[part];
    if (!id) continue;
    const name = modelDisplayName(id);
    const use = byName.get(name) ?? { model: id, name, parts: [], roles: "" };
    use.parts.push(part);
    byName.set(name, use);
  }
  return [...byName.values()].map((use) => ({ ...use, roles: [...new Set(use.parts.map((p) => PART_ROLE[p] ?? p))].join(", ") }));
}

/** "Claude Opus 5.5 (readers, head-to-head judge), Claude Opus 5.5 (vision transcription)". */
export function llmLine(uses: readonly LlmUse[]): string {
  return uses.map((u) => `${u.name} (${u.roles})`).join(", ");
}

/** "v1" → "Promo Model v1", "v1.1" → "Promo Model v1.1"; never assumes a version. */
export function promoModelName(modelVersion: string | null | undefined): string {
  const v = (modelVersion ?? "").trim();
  if (!v) return "Promo Model (version unknown)";
  return `Promo Model ${/^\d/.test(v) ? `v${v}` : v}`;
}
