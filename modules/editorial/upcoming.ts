/**
 * Calendar → Upcoming editorial: the editorial items (issues, updates and livestreams, scheduled or not) from today
 * on, grouped by mail date. Promo launches are sales events: they are on the List, not here. Pure.
 */
import { itemTypeOf, type ItemCategory } from "./categories";

export type UpcomingItem = { id: string; title: string; publicationCode: string; mailDate: string | null; issueType: string | null };

export function upcomingEditorial<T extends UpcomingItem>(items: readonly T[], options: { today: string; category?: ItemCategory | null }): { date: string; items: T[] }[] {
  const byDay = new Map<string, T[]>();
  for (const item of items) {
    const type = itemTypeOf(item.issueType);
    if (!item.mailDate || item.mailDate < options.today || type === "promo_launch") continue;
    if (options.category && type !== options.category) continue;
    byDay.set(item.mailDate, [...(byDay.get(item.mailDate) ?? []), item]);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, list]) => ({ date, items: list.sort((a, b) => a.publicationCode.localeCompare(b.publicationCode) || a.title.localeCompare(b.title)) }));
}
