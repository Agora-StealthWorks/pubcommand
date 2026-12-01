/** The current same-list pull of each creative code (pure): shared by the directory, the collection and AI agents. */
import type { DirectoryPull } from "./directory-core";
import type { PromoBucket } from "./view-types";

export type PullRow = { codeKey: string; bucket: string; pullRank: number; lists: number; windowEnd: Date; source: string; mailMonth: Date | null };
export const PULL_SELECT = { codeKey: true, bucket: true, pullRank: true, lists: true, windowEnd: true, source: true, mailMonth: true } as const;

/** The current pull of each code in each bucket, keyed "codeKey|bucket"; Reporting's pull wins over the testbed's. */
export function currentPullMap(pulls: readonly PullRow[]): Map<string, PullRow> {
  const out = new Map<string, PullRow>();
  for (const p of pulls) {
    const k = `${p.codeKey}|${p.bucket}`;
    const had = out.get(k);
    if (!had || (had.source !== "reporting" && p.source === "reporting")) out.set(k, p);
  }
  return out;
}

/** The pull of a code in the promo's bucket (no bucket: front-end, then back-end), as a DirectoryPull. */
export function pullFor(map: ReadonlyMap<string, PullRow>, codeKey: string | null | undefined, bucket: PromoBucket | null | undefined): DirectoryPull | null {
  if (!codeKey) return null;
  const p = bucket ? map.get(`${codeKey}|${bucket}`) : (map.get(`${codeKey}|front_end`) ?? map.get(`${codeKey}|back_end`));
  if (!p) return null;
  return { rank: p.pullRank, bucket: p.bucket === "back_end" ? "back_end" : "front_end", lists: p.lists, measured: p.windowEnd.toISOString().slice(0, 10) };
}
