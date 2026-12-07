import { MarketError, createMarket, isoDate, parseBarsCsv, periodRange, resample, type Bar, type MarketCache, type Series } from "@pubcommand/market";
import { rawPrisma, type Prisma } from "@pubcommand/db";
import type { DataSpec } from "../../../../../modules/charts/spec";

/** Postgres-backed cache for market responses (public prices; shared by every tenant). */
const pgCache: MarketCache = {
  async get(key) {
    const row = await rawPrisma().marketCache.findUnique({ where: { key } });
    if (!row || row.expiresAt.getTime() < Date.now()) return null;
    return row.value;
  },
  async set(key, value, ttlMs) {
    const expiresAt = new Date(Date.now() + ttlMs);
    const json = value as Prisma.InputJsonValue;
    await rawPrisma().marketCache.upsert({ where: { key }, create: { key, value: json, expiresAt }, update: { value: json, expiresAt } });
    if (Math.random() < 0.02) await rawPrisma().marketCache.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  },
};

export function market() {
  return createMarket({
    massiveKey: process.env.MASSIVE_API_KEY || null,
    massiveBaseUrl: process.env.MASSIVE_BASE_URL || undefined,
    tiingoKey: process.env.TIINGO_API_KEY || null,
    cache: pgCache,
  });
}

export function marketStatus() {
  return { massive: Boolean(process.env.MASSIVE_API_KEY), tiingo: Boolean(process.env.TIINGO_API_KEY) };
}

export function todayIso(): string {
  return isoDate(Date.now());
}

/** A compare line as loaded (and stored with the chart): its own bars, drawn rebased. */
export type CompareSeries = { symbol: string; label: string; color: string; name: string; source: string; bars: Bar[] };

export type LoadedSeries = {
  symbol: string;
  name: string;
  source: string;
  unit: "$" | "";
  warnings: string[];
  from: string;
  to: string;
  bars: Bar[];
  /** Present when the spec has compare lines (the ones that loaded). */
  compare?: CompareSeries[];
};

export type SeriesResult = { ok: true; series: LoadedSeries } | { ok: false; error: string; code: string };

/** The dates a DataSpec covers (period chips resolve against today). */
export function rangeOf(data: Pick<DataSpec, "period" | "from" | "to">, today = todayIso()): { from: string; to: string } {
  if (data.period === "CUSTOM") return { from: data.from, to: data.to };
  // 1D: the last few days, cut to the latest session after loading (covers weekends and holidays).
  return periodRange(data.period === "1D" ? "5D" : data.period, today);
}

const ET_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });

/** 1D on intraday bars: only the latest session. (1D on daily bars keeps the last few days so there is a line.) */
function oneSession(data: Pick<DataSpec, "period" | "interval">): boolean {
  return data.period === "1D" && (data.interval === "hour" || data.interval === "5min");
}

/** Only the bars of the latest New York trading day (the 1D period). */
export function lastSession<T extends { t: number }>(bars: readonly T[]): T[] {
  const last = bars[bars.length - 1];
  if (!last) return [];
  const day = ET_DATE.format(last.t);
  return bars.filter((bar) => ET_DATE.format(bar.t) === day);
}

const MAX_BARS = 12_000;

/** Load the bars a chart draws (and its compare lines). CSV comes from the spec; the rest from @pubcommand/market. */
export async function loadSeries(data: DataSpec): Promise<SeriesResult> {
  const main = await loadMain(data);
  if (!main.ok || !data.compare?.length) return main;
  const { from, to } = rangeOf(data);
  const warnings = [...main.series.warnings];
  const compare: CompareSeries[] = [];
  const loaded = await Promise.all(
    data.compare.map(async (line) => {
      try {
        const m = market();
        const series =
          data.interval === "hour" || data.interval === "5min"
            ? await m.intradayBars(line.symbol, from, to, { interval: data.interval, extended: data.extended })
            : await m.dailyBars(line.symbol, from, to, { adjust: data.adjust, interval: data.interval });
        return { line, series, error: null };
      } catch (error) {
        return { line, series: null, error: error instanceof MarketError ? error.message : "the request failed" };
      }
    }),
  );
  for (const { line, series, error } of loaded) {
    if (!series) {
      warnings.push(`Compare line ${line.symbol} was left out: ${error}`);
      continue;
    }
    for (const warning of series.warnings) if (!warnings.includes(warning)) warnings.push(warning);
    const lineBars = oneSession(data) ? lastSession(series.bars) : series.bars;
    compare.push({ symbol: series.symbol, label: line.label || series.name || series.symbol, color: line.color, name: series.name, source: series.source, bars: lineBars.slice(-MAX_BARS) });
  }
  const sources = [...new Set([main.series.source, ...compare.map((line) => line.source)])];
  return { ok: true, series: { ...main.series, source: sources.join(" + "), warnings, compare } };
}

const NY_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
const NY_TIME = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });

/**
 * Daily charts with pre/post-market on: add the latest extended-hours price as the last point. After-hours on the
 * last bar's day sits just after that bar; pre-market (or after-hours of a newer day) gets its own day.
 */
export function withExtendedPoint(bars: Bar[], quote: { price: number; at: number; session: "pre" | "post" } | null): { bars: Bar[]; note: string | null } {
  const last = bars.at(-1);
  if (!quote || !last || !(quote.price > 0)) return { bars, note: null };
  const quoteDay = NY_DATE.format(quote.at);
  const lastDay = isoDate(last.t);
  if (quoteDay < lastDay) return { bars, note: null };
  const t = quoteDay === lastDay ? last.t + 12 * 3_600_000 : Date.parse(`${quoteDay}T00:00:00Z`);
  const point: Bar = { t, o: last.c, h: Math.max(last.c, quote.price), l: Math.min(last.c, quote.price), c: quote.price };
  const label = quote.session === "pre" ? "pre-market" : "after-hours";
  return { bars: [...bars, point], note: `The last point is the ${label} price at ${NY_TIME.format(quote.at)} New York time.` };
}

async function loadMain(data: DataSpec): Promise<SeriesResult> {
  const { from, to } = rangeOf(data);
  try {
    if (data.symbol.trim().toUpperCase() === "CSV") {
      const parsed = parseBarsCsv(data.csv);
      const f = Date.parse(`${from}T00:00:00Z`);
      const t = Date.parse(`${to}T23:59:59Z`);
      const inRange = data.period === "MAX" ? parsed.bars : parsed.bars.filter((bar) => bar.t >= f && bar.t <= t);
      const bars = inRange.length >= 2 ? inRange : parsed.bars;
      const warnings = inRange.length >= 2 ? [] : ["The period does not match the pasted data, so the chart shows all of it."];
      if (parsed.skipped) warnings.push(`${parsed.skipped} row${parsed.skipped === 1 ? "" : "s"} without a date and number were skipped.`);
      const shaped = data.interval === "week" || data.interval === "month" ? resample(bars, data.interval) : bars;
      return {
        ok: true,
        series: { symbol: parsed.valueLabel.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12) || "DATA", name: parsed.valueLabel.replace(/^./, (c) => c.toUpperCase()), source: "Uploaded data", unit: "", warnings, from: isoDate(shaped[0]!.t), to: isoDate(shaped.at(-1)!.t), bars: shaped.slice(-MAX_BARS) },
      };
    }
    const m = market();
    let series: Series;
    if (data.interval === "hour" || data.interval === "5min") {
      series = await m.intradayBars(data.symbol, from, to, { interval: data.interval, extended: Boolean(data.extended) });
    } else {
      series = await m.dailyBars(data.symbol, from, to, { adjust: data.adjust, interval: data.interval });
    }
    let bars = (oneSession(data) ? lastSession(series.bars) : series.bars).slice(-MAX_BARS);
    const warnings = [...series.warnings];
    if (data.extended && data.interval === "day" && to >= todayIso()) {
      try {
        const extended = withExtendedPoint(bars, await m.extendedQuote(data.symbol));
        bars = extended.bars;
        if (extended.note) warnings.push(extended.note);
      } catch (error) {
        console.warn("[charts] extended-hours price failed", error);
        warnings.push("The pre-market / after-hours price could not be loaded, so the chart ends at the last close.");
      }
    }
    if (series.bars.length > MAX_BARS) warnings.push(`Showing the last ${MAX_BARS.toLocaleString("en-US")} bars; pick a longer timeframe for the full range.`);
    return { ok: true, series: { symbol: series.symbol, name: series.name, source: series.source, unit: series.unit, warnings, from, to, bars } };
  } catch (error) {
    if (error instanceof MarketError) return { ok: false, error: error.message, code: error.code };
    console.error("[charts] series failed", error);
    return { ok: false, error: "The market data request failed. Try again, or paste CSV data.", code: "unavailable" };
  }
}

/** Compact bars for storage: [[t, o, h, l, c], ...]. */
export function packBars(bars: readonly Bar[]): number[][] {
  return bars.map((bar) => [bar.t, bar.o, bar.h, bar.l, bar.c]);
}

export function unpackBars(value: unknown): Bar[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((row): row is number[] => Array.isArray(row) && row.length >= 5 && row.every((n) => typeof n === "number"))
    .map(([t, o, h, l, c]) => ({ t: t as number, o: o as number, h: h as number, l: l as number, c: c as number }));
}

/** Compare lines for storage: bars packed like the main series. */
export function packCompare(lines: readonly CompareSeries[] | undefined): Array<Omit<CompareSeries, "bars"> & { bars: number[][] }> | null {
  if (!lines?.length) return null;
  return lines.map((line) => ({ ...line, bars: packBars(line.bars) }));
}

export function unpackCompare(value: unknown): CompareSeries[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (typeof row.symbol !== "string") return [];
    const text = (key: string) => (typeof row[key] === "string" ? (row[key] as string) : "");
    return [{ symbol: row.symbol, label: text("label") || row.symbol, color: text("color") || "#f97316", name: text("name"), source: text("source"), bars: unpackBars(row.bars) }];
  });
}

/** Cached provider symbol search (stocks, ETFs, crypto) plus built-in index and coin names. */
export async function searchSymbols(query: string) {
  try {
    return await market().searchSymbols(query, 10);
  } catch {
    return [];
  }
}
