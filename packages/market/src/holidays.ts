/**
 * US stock market (NYSE) full-day holidays, computed from the exchange's rules, so no list needs
 * updating each year. A "day" is an ISO string "YYYY-MM-DD" with no time zone (no Date math in local
 * time, so daylight-saving changes never move a day).
 *
 * Rules (NYSE Rule 7.2):
 * - New Year's Day, Juneteenth (from 2022), Independence Day and Christmas: on Saturday the market
 *   closes the Friday before, on Sunday the Monday after. Exception: when January 1 is a Saturday
 *   the market does not close on December 31.
 * - Martin Luther King Jr. Day (3rd Monday of January), Washington's Birthday (3rd Monday of
 *   February), Memorial Day (last Monday of May), Labor Day (1st Monday of September), Thanksgiving
 *   (4th Thursday of November).
 * - Good Friday (two days before Easter Sunday).
 * - One-off closures the exchange announced (national days of mourning, storms) are listed below.
 * Early closes (half days) are trading days and are not holidays here.
 */

export type MarketHoliday = { date: string; name: string };

/** Unscheduled full-day closures the exchange announced. */
const SPECIAL_CLOSURES: readonly MarketHoliday[] = [
  { date: "2012-10-29", name: "Hurricane Sandy" },
  { date: "2012-10-30", name: "Hurricane Sandy" },
  { date: "2018-12-05", name: "National Day of Mourning (George H. W. Bush)" },
  { date: "2025-01-09", name: "National Day of Mourning (Jimmy Carter)" },
];

function iso(year: number, month: number, day: number): string {
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
}

function weekdayOf(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** The nth (1-based) weekday of a month; n = -1 is the last one. */
function nthWeekday(year: number, month: number, weekday: number, n: number): string {
  if (n > 0) {
    const first = weekdayOf(year, month, 1);
    return iso(year, month, 1 + ((weekday - first + 7) % 7) + 7 * (n - 1));
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const last = weekdayOf(year, month, lastDay);
  return iso(year, month, lastDay - ((last - weekday + 7) % 7));
}

/** Easter Sunday (Gregorian; anonymous algorithm). */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(year, month, day);
}

/** A fixed-date holiday moved off the weekend: Saturday → Friday before, Sunday → Monday after. */
function observed(year: number, month: number, day: number): string {
  const wd = weekdayOf(year, month, day);
  if (wd === 6) return iso(year, month, day - 1);
  if (wd === 0) return iso(year, month, day + 1);
  return iso(year, month, day);
}

const cache = new Map<number, MarketHoliday[]>();

/** Every full-day market holiday in a year, in date order. */
export function marketHolidays(year: number): MarketHoliday[] {
  const hit = cache.get(year);
  if (hit) return hit;
  const list: MarketHoliday[] = [];
  // New Year's Day: a Saturday January 1 is not made up on December 31.
  if (weekdayOf(year, 1, 1) !== 6) list.push({ date: observed(year, 1, 1), name: "New Year's Day" });
  if (year >= 1998) list.push({ date: nthWeekday(year, 1, 1, 3), name: "Martin Luther King Jr. Day" });
  list.push({ date: nthWeekday(year, 2, 1, 3), name: "Washington's Birthday" });
  const easter = easterSunday(year);
  list.push({ date: new Date(Date.parse(`${easter}T00:00:00Z`) - 2 * 86_400_000).toISOString().slice(0, 10), name: "Good Friday" });
  list.push({ date: nthWeekday(year, 5, 1, -1), name: "Memorial Day" });
  if (year >= 2022) list.push({ date: observed(year, 6, 19), name: "Juneteenth" });
  list.push({ date: observed(year, 7, 4), name: "Independence Day" });
  list.push({ date: nthWeekday(year, 9, 1, 1), name: "Labor Day" });
  list.push({ date: nthWeekday(year, 11, 4, 4), name: "Thanksgiving Day" });
  list.push({ date: observed(year, 12, 25), name: "Christmas Day" });
  for (const special of SPECIAL_CLOSURES) if (special.date.startsWith(`${year}-`)) list.push(special);
  list.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
  cache.set(year, list);
  return list;
}

/** The holiday's name when the market is closed for one on this day, else null. Weekends are not holidays. */
export function marketHoliday(day: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  return marketHolidays(Number(day.slice(0, 4))).find((h) => h.date === day)?.name ?? null;
}

/** True on a weekday the market is open. */
export function isMarketDay(day: string): boolean {
  const wd = new Date(`${day}T00:00:00Z`).getUTCDay();
  return wd !== 0 && wd !== 6 && marketHoliday(day) === null;
}
