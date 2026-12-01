/**
 * Letter grades (A+ … D) for the Promo Model's prediction and for a promo's actual results, only to make them easier to
 * read: the model and the pull are unchanged. The band picks the letter (high → A, middle → B, low → C or D), so a
 * grade always agrees with its band; the percentile within the bucket picks the step:
 * high A+ (95th+), A (85th+), A-; middle B+ (56th+), B (45th+), B-; low C+ (22nd+), C (11th+), D.
 */
import type { PromoBand } from "./view-types";

const whole = (v: number) => Math.max(0, Math.min(100, Math.round(v > 1 ? v : v * 100)));

/** The grade of a prediction: its band and its percentile (0..1) within the bucket. */
export function letterGrade(band: PromoBand, percentile: number): string {
  const pct = whole(percentile);
  if (band === "high") return pct >= 95 ? "A+" : pct >= 85 ? "A" : "A-";
  if (band === "middle") return pct >= 56 ? "B+" : pct >= 45 ? "B" : "B-";
  return pct >= 22 ? "C+" : pct >= 11 ? "C" : "D";
}

/** The grade of an actual result: the same-list pull rank (0..1 within its bucket), banded by thirds. */
export function rankGrade(rank: number | null | undefined): string | null {
  if (typeof rank !== "number" || !Number.isFinite(rank)) return null;
  const band: PromoBand = rank < 1 / 3 ? "low" : rank < 2 / 3 ? "middle" : "high";
  return letterGrade(band, rank);
}
