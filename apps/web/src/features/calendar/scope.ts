import type { AccessSubject } from "@pubcommand/core";
import { cookies } from "next/headers";
import { readableCalendarBrands } from "./brand-scope";

/**
 * The Calendar opens on the current brand; "All brands in this organization" (a switch above the tabs) shows every
 * brand's events, issues and promo projects in the list, calendar, timeline and Promo projects views, each item with
 * its brand. The choice is kept in a cookie so every tab and link keeps it. Only brands the person may read
 * (`editorial.read` for that brand: brand-scoped roles and exclusions count) are ever included.
 */
export const ALL_BRANDS_COOKIE = "pc_cal_all";

type Ctx = { brand: { id: string; name: string }; brands: { id: string; name: string }[]; subject: AccessSubject; resolved: { id: string } };

export type CalendarBrands = {
  /** "All brands" is on. */
  all: boolean;
  /** The switch is offered (more than one readable brand). */
  canAll: boolean;
  brands: { id: string; name: string }[];
  brandIds: string[];
  nameOf: (brandId: string) => string;
};

export async function calendarBrands(ctx: Ctx): Promise<CalendarBrands> {
  const readable = readableCalendarBrands(ctx.subject, ctx.resolved.id, { id: ctx.brand.id, name: ctx.brand.name }, ctx.brands.map((b) => ({ id: b.id, name: b.name })));
  const all = readable.canAll && (await cookies()).get(ALL_BRANDS_COOKIE)?.value === "1";
  const brands = all ? readable.brands : [readable.brands[0]!];
  const names = new Map(readable.brands.map((b) => [b.id, b.name]));
  return { all, canAll: readable.canAll, brands, brandIds: brands.map((b) => b.id), nameOf: (id) => names.get(id) ?? "" };
}

/** Where an item opens: its own page in the current brand, else through /editorial/open (switches brand first). */
export function itemHref(kind: "event" | "issue" | "project", id: string, brandId: string, currentBrandId: string): string {
  if (brandId === currentBrandId) return kind === "project" ? `/editorial/promos/${id}` : `/editorial/${kind}s/${id}`;
  return `/editorial/open?kind=${kind}&id=${id}`;
}
