/**
 * Publication track-record statistics, worked out only from stored trades.
 *
 * - A period holds the trades CLOSED in it (New York calendar). "This Week" is Monday to today, "Last Week" the
 *   whole week before, then month to date, year to date and since inception.
 * - Winner = return above zero. Win rate = winners / closed trades.
 * - Average return = plain mean. Weighted average = Σ(return × weight) / Σ weight.
 * - Trades opened = trades opened in the period, open or since closed.
 * - Never shown, by rule: the number of losers and the worst trade.
 * Pure.
 */

export type StatInput = {
  returnPct: number | null;
  weight: number;
  holdDays: number | null;
  openDate: string;
  closeDate: string | null;
  status: string;
  name: string;
  symbol: string;
  editor?: string | null;
  portfolio?: string;
  benchReturnPct?: number | null;
};

export type PeriodKey = "week" | "lastWeek" | "month" | "year" | "inception";
export const PERIODS: PeriodKey[] = ["week", "lastWeek", "month", "year", "inception"];
export const PERIOD_LABELS: Record<PeriodKey, string> = {
  week: "This Week",
  lastWeek: "Last Week",
  month: "Month to Date",
  year: "Year to Date",
  inception: "Since Inception",
};

export type Stats = {
  opened: number;
  closed: number;
  winners: number;
  winRate: number | null;
  avgReturn: number | null;
  weightedAvgReturn: number | null;
  avgDaysHeld: number | null;
  /** Average benchmark return over the same days, for trades that have one. */
  benchAvgReturn: number | null;
  best: { name: string; symbol: string; returnPct: number; days: number | null } | null;
};

export function todayNY(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function shiftDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function periodRange(key: PeriodKey, today: string): { start: string; end: string } {
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  const monday = shiftDays(today, -((weekday + 6) % 7));
  switch (key) {
    case "week":
      return { start: monday, end: today };
    case "lastWeek":
      return { start: shiftDays(monday, -7), end: shiftDays(monday, -1) };
    case "month":
      return { start: `${today.slice(0, 7)}-01`, end: today };
    case "year":
      return { start: `${today.slice(0, 4)}-01-01`, end: today };
    case "inception":
      return { start: "1900-01-01", end: today };
  }
}

function average(values: readonly number[]): number | null {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

/** Stats over trades already chosen (closed ones count; `opened` is filled by statsByPeriod). */
export function computeStats(trades: readonly StatInput[]): Stats {
  const closed = trades.filter((t) => t.status === "CLOSED" && t.returnPct !== null);
  const returns = closed.map((t) => t.returnPct as number);
  const winners = returns.filter((r) => r > 0).length;
  const weightSum = closed.reduce((a, t) => a + t.weight, 0);
  let best: Stats["best"] = null;
  for (const t of closed) {
    if (!best || (t.returnPct as number) > best.returnPct) best = { name: t.name, symbol: t.symbol, returnPct: t.returnPct as number, days: t.holdDays };
  }
  const bench = closed.map((t) => t.benchReturnPct).filter((v): v is number => typeof v === "number");
  return {
    opened: 0,
    closed: closed.length,
    winners,
    winRate: closed.length ? winners / closed.length : null,
    avgReturn: average(returns),
    weightedAvgReturn: weightSum > 0 ? closed.reduce((a, t) => a + (t.returnPct as number) * t.weight, 0) / weightSum : null,
    avgDaysHeld: average(closed.map((t) => t.holdDays).filter((h): h is number => h !== null)),
    benchAvgReturn: average(bench),
    best,
  };
}

export function statsByPeriod(trades: readonly StatInput[], today: string = todayNY()): Record<PeriodKey, Stats> {
  const out = {} as Record<PeriodKey, Stats>;
  for (const key of PERIODS) {
    const { start, end } = periodRange(key, today);
    const stats = computeStats(trades.filter((t) => t.closeDate !== null && t.closeDate >= start && t.closeDate <= end));
    stats.opened = trades.filter((t) => t.openDate >= start && t.openDate <= end).length;
    out[key] = stats;
  }
  return out;
}

/** Stats per group (editor or portfolio) for one period, biggest group first. Blank groups are left out. */
export function statsByGroup(trades: readonly StatInput[], groupOf: (t: StatInput) => string | null | undefined, key: PeriodKey, today: string = todayNY()): { group: string; stats: Stats }[] {
  const { start, end } = periodRange(key, today);
  const groups = new Map<string, StatInput[]>();
  for (const t of trades) {
    const g = groupOf(t)?.trim();
    if (!g) continue;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(t);
  }
  return [...groups.entries()]
    .map(([group, list]) => ({ group, stats: computeStats(list.filter((t) => t.closeDate !== null && t.closeDate >= start && t.closeDate <= end)) }))
    .sort((a, b) => b.stats.closed - a.stats.closed || a.group.localeCompare(b.group));
}

export type Bar = { date: string; close: number };

/** The last close on or before a date (bars sorted by date). */
export function closeOn(bars: readonly Bar[], date: string): number | null {
  let lo = 0;
  let hi = bars.length - 1;
  let found: number | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid]!.date <= date) {
      found = bars[mid]!.close;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/** Benchmark close-to-close over a trade's open → close days. Null when either close is missing. */
export function benchmarkReturn(bars: readonly Bar[], openDate: string, closeDate: string | null): number | null {
  if (!closeDate || !bars.length || openDate < bars[0]!.date) return null;
  const a = closeOn(bars, openDate);
  const b = closeOn(bars, closeDate);
  return a && b ? b / a - 1 : null;
}

/** A market strip row: last close and change over the week, month and year to date. */
export function marketChanges(bars: readonly Bar[], today: string): { last: number | null; week: number | null; month: number | null; year: number | null } {
  const last = bars.length ? bars[bars.length - 1]!.close : null;
  const since = (key: PeriodKey) => {
    const base = closeOn(bars, shiftDays(periodRange(key, today).start, -1));
    return base && last ? last / base - 1 : null;
  };
  return { last, week: since("week"), month: since("month"), year: since("year") };
}

/** The Brain note for one publication's record: aggregates only (no symbols lists, no loser count). */
export function recordBrainNote(input: { publication: string; code: string; kind: string; weighted: boolean; stats: Record<PeriodKey, Stats>; editors: { group: string; stats: Stats }[]; today: string }): { title: string; body: string } {
  const p = (v: number | null) => (v == null ? "n/a" : `${(v * 100).toFixed(1)}%`);
  const line = (key: PeriodKey) => {
    const s = input.stats[key];
    const avg = input.weighted ? s.weightedAvgReturn : s.avgReturn;
    return `- ${PERIOD_LABELS[key]}: ${s.closed} closed trades, win rate ${p(s.winRate)}, ${input.weighted ? "weighted " : ""}average return ${p(avg)}, average hold ${s.avgDaysHeld == null ? "n/a" : `${Math.round(s.avgDaysHeld)} days`}.`;
  };
  const lines = [
    `Track record of ${input.publication} (${input.code}), a ${input.kind.toLowerCase()} publication, as of ${input.today}. Numbers come from the publication's own source (Airtable or its sheet), recalculated by PubCommand.`,
    "",
    ...PERIODS.map(line),
  ];
  if (input.editors.length > 1) {
    lines.push("", "By editor (since inception):");
    for (const e of input.editors) lines.push(`- ${e.group}: ${e.stats.closed} closed, win rate ${p(e.stats.winRate)}, average return ${p(input.weighted ? e.stats.weightedAvgReturn : e.stats.avgReturn)}.`);
  }
  return { title: `Track record: ${input.publication}`, body: lines.join("\n") };
}
