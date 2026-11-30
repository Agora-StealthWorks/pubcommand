/**
 * Promo Model v1 → same-list pull: how a promo sold compared with other promos sent to the same lists.
 * A port of the testbed's pull.py (MODEL_SPEC §2); parity is checked by pull.test.ts against
 * tools/promo-model-pull-check/make_fixture.py.
 *
 * - Unit: one (creative code, vendor/list) pair, summed over the pair's first 30 days.
 * - Measure: log(orders) for front-end, log(sales in USD) for back-end (values below 1 count as 1).
 * - Model: log(measure) = mean + list effect + promo effect, fitted by alternating shrinkage means (k = 2,
 *   40 rounds). Keeps vendors with at least 8 promos and promos with at least 3 lists (filtered 3 times).
 * - pull = the promo effect; pullRank = its percentile within the bucket (ties share the average rank).
 * Pure functions: no database. The nightly job (jobs/promo-model-pull.ts) feeds it from sales_records.
 */
import { normalizeCode } from "../../../../../modules/promo-studio/performance";

export type PullBucket = "front_end" | "back_end";

/** One sales row (Reporting's sales_records). Dates are YYYY-MM-DD. revenue is USD. */
export type PullSaleRow = {
  codeKey?: string;
  creativeCode: string;
  vendor: string;
  pubType: string;
  saleDate: string;
  orders: number;
  revenue: number;
  mailDate?: string | null;
};

/** One (code, vendor, bucket) pair summed over the pair's first 30 days. start = its first sale in that window. */
export type PullPair = {
  codeKey: string;
  creativeCode: string;
  vendor: string;
  bucket: PullBucket;
  orders: number;
  sales: number;
  start: string;
};

export type PullResult = {
  codeKey: string;
  creativeCode: string;
  bucket: PullBucket;
  pull: number;
  pullRank: number;
  lists: number;
  firstSale: string;
  mailMonth: string | null;
  isRerun: boolean;
  windowEnd: string;
};

export const PULL_WINDOW_DAYS = 30;
export const PULL_SHRINKAGE = 2;
export const PULL_ITERATIONS = 40;
export const PULL_MIN_PROMOS_PER_VENDOR = 8;
export const PULL_MIN_LISTS = 3;
export const PULL_RERUN_DAYS = 60;
/** pull.py ignores pairs that started on or before this day (the history starts in January 2022). */
export const PULL_START_AFTER = "2022-01-31";

const DAY = 86_400_000;
const dayNumber = (iso: string) => Math.round(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / DAY);
const isoDay = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);
export const addDays = (iso: string, days: number) => isoDay(dayNumber(iso) + days);
export const daysBetween = (from: string, to: string) => dayNumber(to) - dayNumber(from);

/** Reporting's pub type → bucket, ignoring case, dashes and spaces ("Front-End", "FRONTEND"…). Anything else: null. */
export function pullBucket(pubType: string): PullBucket | null {
  const key = pubType.toLowerCase().replace(/[^a-z]/g, "");
  if (key === "frontend") return "front_end";
  if (key === "backend") return "back_end";
  return null;
}

/** First day of the month, YYYY-MM-01. */
export function mailMonthOf(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

/** A re-run: first sale more than 60 days after the mail month (the month of the code's earliest mail date). */
export function isRerun(firstSale: string, mailMonth: string | null): boolean {
  return mailMonth !== null && daysBetween(mailMonth, firstSale) > PULL_RERUN_DAYS;
}

/**
 * A code's result is complete when 30 days have passed since the first sale on at least 3 lists.
 * `end` is the last sale day in the data.
 */
export function isComplete(pairStarts: string[], end: string): boolean {
  return pairStarts.filter((start) => daysBetween(start, end) >= PULL_WINDOW_DAYS).length >= PULL_MIN_LISTS;
}

function usableRow(row: PullSaleRow): { codeKey: string; bucket: PullBucket } | null {
  const bucket = pullBucket(row.pubType);
  const codeKey = row.codeKey ?? normalizeCode(row.creativeCode);
  if (!bucket || !codeKey || codeKey === "0" || !row.vendor.trim()) return null;
  return { codeKey, bucket };
}

/**
 * Sum each (code, vendor) pair's first 30 days, per bucket (the job does the same in SQL).
 * The 30 days start at the pair's first sale in any bucket, as pull.py does.
 */
export function aggregatePairs(rows: PullSaleRow[]): { pairs: PullPair[]; end: string | null; mailDates: Map<string, string> } {
  const first = new Map<string, string>();
  const usable: { row: PullSaleRow; codeKey: string; bucket: PullBucket }[] = [];
  const mailDates = new Map<string, string>();
  let end: string | null = null;
  for (const row of rows) {
    const use = usableRow(row);
    if (!use) continue;
    usable.push({ row, ...use });
    const pair = `${use.codeKey}\u0000${row.vendor}`;
    const day = row.saleDate.slice(0, 10);
    if (!first.has(pair) || day < first.get(pair)!) first.set(pair, day);
    if (end === null || day > end) end = day;
    if (row.mailDate) {
      const mail = row.mailDate.slice(0, 10);
      if (!mailDates.has(use.codeKey) || mail < mailDates.get(use.codeKey)!) mailDates.set(use.codeKey, mail);
    }
  }
  const grouped = new Map<string, PullPair>();
  for (const { row, codeKey, bucket } of usable) {
    const day = row.saleDate.slice(0, 10);
    if (daysBetween(first.get(`${codeKey}\u0000${row.vendor}`)!, day) >= PULL_WINDOW_DAYS) continue;
    const key = `${bucket}\u0000${codeKey}\u0000${row.vendor}`;
    const pair = grouped.get(key);
    if (!pair) {
      grouped.set(key, { codeKey, creativeCode: row.creativeCode, vendor: row.vendor, bucket, orders: row.orders, sales: row.revenue, start: day });
    } else {
      pair.orders += row.orders;
      pair.sales += row.revenue;
      if (day < pair.start) pair.start = day;
      if (row.creativeCode < pair.creativeCode) pair.creativeCode = row.creativeCode;
    }
  }
  return { pairs: [...grouped.values()], end, mailDates };
}

type Unit = { k: string; vendor: string; y: number };

/** Alternating shrinkage means: y = mu + promo effect + list effect. */
export function fitAdditive(units: Unit[], iterations = PULL_ITERATIONS, k = PULL_SHRINKAGE) {
  const mu = units.reduce((sum, unit) => sum + unit.y, 0) / (units.length || 1);
  const pe = new Map<string, number>();
  const le = new Map<string, number>();
  for (const unit of units) {
    pe.set(unit.k, 0);
    le.set(unit.vendor, 0);
  }
  const step = (key: (u: Unit) => string, other: (u: Unit) => number, into: Map<string, number>) => {
    const sums = new Map<string, number>();
    const counts = new Map<string, number>();
    for (const unit of units) {
      const id = key(unit);
      sums.set(id, (sums.get(id) ?? 0) + (unit.y - mu - other(unit)));
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    for (const [id, sum] of sums) into.set(id, sum / (counts.get(id)! + k));
  };
  for (let i = 0; i < iterations; i += 1) {
    step((u) => u.k, (u) => le.get(u.vendor)!, pe);
    step((u) => u.vendor, (u) => pe.get(u.k)!, le);
  }
  return { pe, le, mu };
}

/** Keep vendors with at least 8 promos, then promos with at least 3 lists; three rounds, as pull.py. */
export function filterPairs<T extends { codeKey: string; vendor: string }>(pairs: T[]): T[] {
  let kept = pairs;
  const distinct = (rows: T[], by: (r: T) => string, of: (r: T) => string) => {
    const sets = new Map<string, Set<string>>();
    for (const row of rows) {
      const set = sets.get(by(row)) ?? new Set<string>();
      set.add(of(row));
      sets.set(by(row), set);
    }
    return sets;
  };
  for (let round = 0; round < 3; round += 1) {
    const perVendor = distinct(kept, (r) => r.vendor, (r) => r.codeKey);
    kept = kept.filter((r) => perVendor.get(r.vendor)!.size >= PULL_MIN_PROMOS_PER_VENDOR);
    const perCode = distinct(kept, (r) => r.codeKey, (r) => r.vendor);
    kept = kept.filter((r) => perCode.get(r.codeKey)!.size >= PULL_MIN_LISTS);
  }
  return kept;
}

const measure = (pair: PullPair) => Math.log(Math.max(pair.bucket === "front_end" ? pair.orders : pair.sales, 1));

/** Percentile ranks (pandas rank(pct=True): ties get their average rank, divided by the count). */
export function percentileRanks(values: number[]): number[] {
  const order = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value);
  const ranks = new Array<number>(values.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]!.value === order[i]!.value) j += 1;
    const rank = (i + j + 2) / 2;
    for (let n = i; n <= j; n += 1) ranks[order[n]!.index] = rank / values.length;
    i = j + 1;
  }
  return ranks;
}

/** Pairs whose 30 days are over by `end` (and that started after PULL_START_AFTER), for one bucket. */
export function maturePairs(pairs: PullPair[], end: string, bucket: PullBucket, startAfter = PULL_START_AFTER): PullPair[] {
  return pairs.filter((p) => p.bucket === bucket && daysBetween(p.start, end) >= PULL_WINDOW_DAYS && p.start > startAfter);
}

/** Fit both buckets and return one result per code that has a pull. */
export function fitPulls(
  pairs: PullPair[],
  options: { end: string; mailDates?: Map<string, string>; startAfter?: string },
): PullResult[] {
  const results: PullResult[] = [];
  for (const bucket of ["front_end", "back_end"] as const) {
    const firstSale = new Map<string, string>();
    for (const pair of pairs) {
      if (pair.bucket !== bucket) continue;
      if (!firstSale.has(pair.codeKey) || pair.start < firstSale.get(pair.codeKey)!) firstSale.set(pair.codeKey, pair.start);
    }
    const kept = filterPairs(maturePairs(pairs, options.end, bucket, options.startAfter));
    if (!kept.length) continue;
    const { pe } = fitAdditive(kept.map((p) => ({ k: p.codeKey, vendor: p.vendor, y: measure(p) })));
    const byCode = new Map<string, PullPair[]>();
    for (const pair of kept) byCode.set(pair.codeKey, [...(byCode.get(pair.codeKey) ?? []), pair]);
    const codes = [...pe.keys()];
    const ranks = percentileRanks(codes.map((code) => pe.get(code)!));
    codes.forEach((codeKey, index) => {
      const own = byCode.get(codeKey)!;
      const mail = options.mailDates?.get(codeKey);
      const mailMonth = mail ? mailMonthOf(mail) : null;
      const first = firstSale.get(codeKey)!;
      const lastStart = own.reduce((max, p) => (p.start > max ? p.start : max), own[0]!.start);
      results.push({
        codeKey,
        creativeCode: own.reduce((min, p) => (p.creativeCode < min ? p.creativeCode : min), own[0]!.creativeCode),
        bucket,
        pull: pe.get(codeKey)!,
        pullRank: ranks[index]!,
        lists: new Set(own.map((p) => p.vendor)).size,
        firstSale: first,
        mailMonth,
        isRerun: isRerun(first, mailMonth),
        windowEnd: addDays(lastStart, PULL_WINDOW_DAYS - 1),
      });
    });
  }
  return results;
}

/** Sales rows in, pulls out. */
export function computePulls(rows: PullSaleRow[], options: { startAfter?: string } = {}): PullResult[] {
  const { pairs, end, mailDates } = aggregatePairs(rows);
  if (!end) return [];
  return fitPulls(pairs, { end, mailDates, startAfter: options.startAfter });
}

/** A small seeded random generator (mulberry32), so reliability is repeatable. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function spearman(a: number[], b: number[]): number {
  const ra = percentileRanks(a);
  const rb = percentileRanks(b);
  const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
  const ma = mean(ra);
  const mb = mean(rb);
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < ra.length; i += 1) {
    num += (ra[i]! - ma) * (rb[i]! - mb);
    da += (ra[i]! - ma) ** 2;
    db += (rb[i]! - mb) ** 2;
  }
  return da && db ? num / Math.sqrt(da * db) : Number.NaN;
}

/**
 * Reliability of the pull, as pull.py measures it: split each promo's lists at random into two halves, fit each
 * half, rank-correlate the two promo effects (promos with at least 2 lists in each half), apply Spearman–Brown,
 * and average over `splits` splits. pull.py's figure is about 0.85 front-end and 0.87 back-end.
 */
export function pullReliability(pairs: PullPair[], options: { end: string; bucket: PullBucket; splits?: number; seed?: number; startAfter?: string }): number | null {
  const kept = filterPairs(maturePairs(pairs, options.end, options.bucket, options.startAfter));
  const random = seeded(options.seed ?? 0);
  const values: number[] = [];
  for (let s = 0; s < (options.splits ?? 20); s += 1) {
    const halves: [PullPair[], PullPair[]] = [[], []];
    for (const pair of kept) halves[random() < 0.5 ? 0 : 1].push(pair);
    const fits = halves.map((half) => fitAdditive(half.map((p) => ({ k: p.codeKey, vendor: p.vendor, y: measure(p) }))).pe);
    const counts = halves.map((half) => {
      const n = new Map<string, number>();
      for (const p of half) n.set(p.codeKey, (n.get(p.codeKey) ?? 0) + 1);
      return n;
    });
    const codes = [...fits[0]!.keys()].filter((code) => fits[1]!.has(code) && (counts[0]!.get(code) ?? 0) >= 2 && (counts[1]!.get(code) ?? 0) >= 2);
    if (codes.length < 3) continue;
    const r = spearman(codes.map((c) => fits[0]!.get(c)!), codes.map((c) => fits[1]!.get(c)!));
    if (Number.isFinite(r)) values.push((2 * r) / (1 + r));
  }
  return values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;
}
