/**
 * Promo Model: how the scores of promos that already ran match their real 30-day results.
 *
 * The live tracking report (tracking.ts) judges only predictions frozen before mailing. Most promos the model has
 * scored so far ran before they were scored (the testbed, copy imports, VidRipper captures, the score-unscored
 * backlog). Their readers never saw a result, so their scores can still be compared with the result rank, as long as
 * they are reported apart and split honestly:
 *
 * - "Not used to build the model": promos outside the training corpus. The fairest past-promo number.
 * - "Used to build the model": the training promos. The weights were fitted on them, so this number flatters the model.
 *
 * Copy score alone is shown as well: the final score's product average can include results of promos mailed later,
 * the copy score reads only the copy.
 *
 * Pure: no database. run-brain.ts (loadPastResults) feeds it; only the console's Promo Model page shows it.
 * Ranks and correlations only: never revenue.
 */
import { correlation, type BandAverage, type Correlation, type TrackedBand } from "./tracking";

/** Below this many promos a group shows "Not enough yet". Past promos are labelled as a small sample under 30. */
export const PAST_MIN = 10;

export type PastPrediction = {
  id: string;
  codeKey: string;
  bucket: string;
  modelVersion: string;
  scoredAt: Date;
  percentile: number;
  scoreCopy: number;
  band: string;
  /** The code's frozen 30-day result rank (0 worst, 1 best within front-end or back-end). */
  resultRank: number;
  /** The code is in the model's training corpus. */
  trained: boolean;
  /** Where the promo came from (pastSource). */
  source: PastSource;
};

export type PastSource = "video" | "email" | "ispy" | "reporting" | "import" | "upload" | "other";

export const PAST_SOURCE_LABELS: Record<PastSource, string> = {
  video: "VidRipper / video captures",
  email: "Promo emails (Intel)",
  ispy: "iSpy captures",
  reporting: "Created from Reporting",
  import: "Copy imports (testbed, OxfordHub, vault)",
  upload: "Uploaded",
  other: "Other",
};

/** promos.source → a group people recognise. */
export function pastSource(source: string | null | undefined): PastSource {
  const s = (source ?? "").toLowerCase();
  if (s.startsWith("intel-video:")) return "video";
  if (s.startsWith("intel-email:")) return "email";
  if (s.startsWith("ispy")) return "ispy";
  if (s === "results_records") return "reporting";
  // The same prefixes the pipeline treats as imports (pipeline.ts IMPORTED_SOURCE), plus the copy-import job's.
  if (/^(import|oxfordhub|vault|past-data)/.test(s) || s === "imported") return "import";
  if (s === "upload") return "upload";
  return "other";
}

export type PastGroup = {
  n: number;
  all: Correlation;
  frontEnd: Correlation;
  backEnd: Correlation;
  copyOnly: Correlation;
  bands: BandAverage[];
  sources: { source: PastSource; label: string; n: number }[];
};

/** Below this many promos a number is shown as a small sample. */
export const PAST_SMALL = 30;

export type PastVersionResults = { version: string; notTrained: PastGroup; trained: PastGroup };

const mean = (values: readonly number[]) => (values.length ? values.reduce((s, v) => s + v, 0) / values.length : null);

function group(rows: readonly PastPrediction[], seed: number): PastGroup {
  const opts = { min: PAST_MIN, seed };
  const corr = (members: readonly PastPrediction[], score: (row: PastPrediction) => number) => correlation(members.map(score), members.map((row) => row.resultRank), opts);
  const counts = new Map<PastSource, number>();
  for (const row of rows) counts.set(row.source, (counts.get(row.source) ?? 0) + 1);
  return {
    n: rows.length,
    all: corr(rows, (row) => row.percentile),
    frontEnd: corr(rows.filter((row) => row.bucket === "front_end"), (row) => row.percentile),
    backEnd: corr(rows.filter((row) => row.bucket === "back_end"), (row) => row.percentile),
    copyOnly: corr(rows, (row) => row.scoreCopy),
    bands: (["low", "middle", "high"] as const satisfies readonly TrackedBand[]).map((band) => {
      const members = rows.filter((row) => row.band === band);
      return { band, avgPullRank: mean(members.map((row) => row.resultRank)), n: members.length };
    }),
    sources: [...counts].sort((a, b) => b[1] - a[1]).map(([source, n]) => ({ source, label: PAST_SOURCE_LABELS[source], n })),
  };
}

/**
 * One row per model version (`versions` order first, then any other version that scored past promos), each with the
 * not-trained and trained groups. A code scored more than once by the same version counts once: its latest scoring (whatever its bucket).
 */
export function buildPastResults(rows: readonly PastPrediction[], versions: readonly string[] = []): PastVersionResults[] {
  // One per version and code (the latest scoring), even if two scorings put the code in different buckets.
  const latest = new Map<string, PastPrediction>();
  for (const row of rows) {
    const key = `${row.modelVersion}|${row.codeKey}`;
    const seen = latest.get(key);
    if (!seen || row.scoredAt > seen.scoredAt || (row.scoredAt.getTime() === seen.scoredAt.getTime() && row.id > seen.id)) latest.set(key, row);
  }
  const byVersion = new Map<string, PastPrediction[]>();
  for (const row of latest.values()) byVersion.set(row.modelVersion, [...(byVersion.get(row.modelVersion) ?? []), row]);
  const order = [...versions.filter((v) => byVersion.has(v)), ...[...byVersion.keys()].filter((v) => !versions.includes(v)).sort()];
  return order.map((version) => {
    // Stable order, so the bootstrap range does not move between page loads.
    const members = byVersion.get(version)!.sort((a, b) => (a.codeKey === b.codeKey ? a.bucket.localeCompare(b.bucket) : a.codeKey < b.codeKey ? -1 : 1));
    return { version, notTrained: group(members.filter((row) => !row.trained), 20261201), trained: group(members.filter((row) => row.trained), 20261202) };
  });
}
