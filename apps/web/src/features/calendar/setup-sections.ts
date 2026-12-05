/**
 * The Calendar's setup (publications, channels and rooms, needs linking, field options, emails, trash) lives in
 * organization Settings → Calendar, as sections next to the publishing schedules and stages. The old Calendar
 * "Setup" tab (/editorial/setup?tab=…) redirects here. Kept free of request code so tests can import it.
 */
export const CALENDAR_SETUP_SECTIONS = [
  ["publications", "Publications and channels"],
  ["links", "Needs linking"],
  ["options", "Dropdown choices"],
  ["emails", "CUB emails"],
  ["trash", "Trash"],
] as const;
export type CalendarSetupSection = (typeof CALENDAR_SETUP_SECTIONS)[number][0];

export function isCalendarSetupSection(value: unknown): value is CalendarSetupSection {
  return typeof value === "string" && CALENDAR_SETUP_SECTIONS.some(([key]) => key === value);
}

/** "/settings/calendar?section=trash", with an optional #fragment. */
export function calendarSetupHref(section: CalendarSetupSection, hash?: string): string {
  return `/settings/calendar?section=${section}${hash ? `#${hash}` : ""}`;
}

/** The old /editorial/setup address (its ?tab=, and any message) → the matching Settings → Calendar section. */
export function setupRedirect(query: { tab?: string | null; error?: string | null; notice?: string | null }): string {
  const tab = query.tab === "general" || !query.tab ? "publications" : query.tab;
  const section: CalendarSetupSection = isCalendarSetupSection(tab) ? tab : "publications";
  const qs = new URLSearchParams({ section });
  if (query.error) qs.set("error", query.error);
  if (query.notice) qs.set("notice", query.notice);
  return `/settings/calendar?${qs.toString()}`;
}
