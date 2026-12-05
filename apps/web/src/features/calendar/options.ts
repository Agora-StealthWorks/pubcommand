import { tenantDb } from "@pubcommand/db";
import { resolveOptions, type OptionLists } from "../../../../../modules/editorial/options";
import { projectPicks, type ProjectPick } from "../promo-projects/data";
import { showsTickers } from "./tickers";
import { loadCalendarRegistry } from "./registry-links";
import { loadRestrictions, type Restriction } from "./restrictions";
import type { CalendarRegistry } from "./registry-links-core";

/** The brand's dropdown options for every field (built-in defaults where the brand has none). */
export async function loadOptions(organizationId: string, brandId: string): Promise<OptionLists> {
  const rows = await tenantDb(organizationId).calendarFieldOption.findMany({
    where: { brandId },
    select: { field: true, value: true, sortOrder: true },
    take: 2000,
  });
  return resolveOptions(rows);
}

export type FormExtras = { options: OptionLists; promos: ProjectPick[]; tickers: boolean; registry: CalendarRegistry; restrictions: Restriction[] };

/** What the event and issue forms need beyond the record: option lists, promo projects to link, whether tickers show,
 * the organization's own registry records for the publication, guru and list pickers, and the brand's content
 * restrictions (removed ones included, so an item that has one still shows it). */
export async function loadFormExtras(organizationId: string, brand: { id: string; name: string; niche?: string | null }): Promise<FormExtras> {
  const [options, promos, registry, restrictions] = await Promise.all([loadOptions(organizationId, brand.id), projectPicks(organizationId, brand), loadCalendarRegistry(organizationId, brand.id), loadRestrictions(organizationId, brand.id)]);
  return { options, promos, tickers: showsTickers(brand), registry, restrictions };
}
