/**
 * Reader playground: the plain-language words the Playground page shows (part names, reader descriptions, the
 * High / Medium / Low agreement bands) and how it finds the "yardstick" row (the current production reader screened
 * against its own stored answers). Pure: no database, no React.
 */
import { NOISE_LINE } from "./stats";
import { PART_LABELS, PLAYGROUND_PARTS, PRODUCTION_READER, READER_CHOICES, STORED, type PlaygroundModels, type PlaygroundPart } from "./models";

/** Short names used in table cells. */
export const PART_SHORT: Record<PlaygroundPart, string> = { r1: "Full", r2: "Second", opening: "Opening", h2h: "Judge" };

/** Full names used in tooltips and the legend. */
export const PART_NAMES: Record<PlaygroundPart, string> = PART_LABELS;

/** One line per part for a legend or a tooltip. */
export const PART_LEGEND = PLAYGROUND_PARTS.map((p) => `${PART_SHORT[p]} = ${PART_NAMES[p]}`).join(". ") + ".";

/** A model id in plain words ("Claude Opus 5.5"); "Stored answers" for parts that kept production's answers. */
export function readerName(id: string): string {
  if (id === STORED) return "Stored answers";
  return READER_CHOICES.find((c) => c.id === id)?.label.replace(/ \(.*\)$/, "") ?? id;
}

/** "Full, Second: DeepSeek V4 Pro · Opening, Judge: Claude Opus 5.5", or "All readings: Claude Opus 5.5". */
export function describeReaders(models: PlaygroundModels): string {
  const groups = new Map<string, PlaygroundPart[]>();
  for (const part of PLAYGROUND_PARTS) groups.set(models[part], [...(groups.get(models[part]) ?? []), part]);
  if (groups.size === 1) return `All readings: ${readerName(models.r1)}`;
  return [...groups.entries()].map(([id, parts]) => `${parts.map((p) => PART_SHORT[p]).join(", ")}: ${readerName(id)}`).join(" · ");
}

/** True when every part uses the current production reader: screening it measures the noise floor. */
export const isYardstick = (models: PlaygroundModels) => PLAYGROUND_PARTS.every((p) => models[p] === PRODUCTION_READER);

/**
 * The yardstick among screening runs: the newest finished run whose readers equal the current production readers.
 * Rows are newest first (as the page lists them). Null when none has been run.
 */
export function findYardstick<T extends { config: { models: PlaygroundModels }; metrics: { status: string; results?: unknown } }>(rows: readonly T[]): T | null {
  return rows.find((r) => isYardstick(r.config.models) && r.metrics.status === "done" && Boolean(r.metrics.results)) ?? null;
}

export type Band = "high" | "medium" | "low";
export const BAND_WORD: Record<Band, string> = { high: "High", medium: "Medium", low: "Low" };

/** How far below the yardstick still counts as "Medium" (beyond it: "Low"). */
export const MEDIUM_GAP = 0.2;

/**
 * Band an agreement number. With a yardstick (the current reader's own number for the same part): High when within
 * 0.05 of it or above, Medium when up to 0.20 below, Low beyond. Without one, fixed lines: 0.6 and 0.4.
 */
export function agreementBand(value: number | null | undefined, yardstick?: number | null): Band | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  if (yardstick !== null && yardstick !== undefined && Number.isFinite(yardstick)) {
    const gap = yardstick - value;
    if (gap < NOISE_LINE) return "high";
    return gap <= MEDIUM_GAP ? "medium" : "low";
  }
  return value >= 0.6 ? "high" : value >= 0.4 ? "medium" : "low";
}

/** Relative wording for a row compared with the yardstick: "similar" within 0.05, otherwise "lower" or "higher". */
export function versusYardstick(value: number | null | undefined, yardstick: number | null | undefined): "similar" | "lower" | "higher" | null {
  if (value === null || value === undefined || yardstick === null || yardstick === undefined) return null;
  const d = value - yardstick;
  if (Math.abs(d) < NOISE_LINE) return "similar";
  return d < 0 ? "lower" : "higher";
}

/** "+0.65" / "−0.12" / "—". */
export const signed = (r: number | null | undefined) => (r === null || r === undefined ? "—" : `${r < 0 ? "−" : "+"}${Math.abs(r).toFixed(2)}`);

/** The leaderboard's main number, named the same everywhere (full test rows and the leaderboard). */
export const PREDICTS_LABEL = "Predicts real results (five-period test)";

/** The screening column's caution, shown under the table and in its ⓘ. */
export const REAL_RESULTS_NOTE =
  "Rough: 20 promos is too few to trust, and these promos helped train the model, so numbers run high. Use it to spot a clearly worse reader, not to pick a winner. The Full test is the real measure.";

const plain = (r: number) => `${r < 0 ? "−" : ""}${Math.abs(r).toFixed(2)}`;

/** "0.41 (n=18)", or "—" when there is no number. */
export function realResultsValue(r: number | null | undefined, n: number): string {
  return r === null || r === undefined || !Number.isFinite(r) ? "—" : `${plain(r)} (n=${n})`;
}

/** "90% range 0.12 to 0.66" (the bootstrap interval), or "" when there is none. */
export function realResultsRange(side: { low: number | null; high: number | null } | null | undefined): string {
  return side && side.low !== null && side.high !== null ? `90% range ${plain(side.low)} to ${plain(side.high)}` : "";
}

/** "Full reading: High (0.65), 71% identical answers". */
export function agreementSentence(part: PlaygroundPart, value: number | null, exact: number | null | undefined, yardstick?: number | null): string {
  const band = agreementBand(value, yardstick);
  const head = `${PART_NAMES[part].replace(/ \(.*\)$/, "")}: ${band ? `${BAND_WORD[band]} (${value!.toFixed(2)})` : "—"}`;
  return exact === null || exact === undefined ? head : `${head}, ${Math.round(exact * 100)}% identical answers`;
}
