import { can, type AccessScope, type AccessSubject } from "@pubcommand/core";

/**
 * The Calendar settings rule (promo project stages, publishing schedules): Owner and Admin (settings.manage) or
 * Calendar settings (editorial.settings), org-wide (not limited to one brand), with the Calendar app turned on.
 * Settings → Calendar, the Editorial planner's "edit the schedule" links and the set_publishing_schedule agent tool
 * all use it. Kept free of request code so agent tools can import it.
 */
export function canCalendarSettings(subject: AccessSubject, organizationId: string): boolean {
  if (subject.membershipBrandId) return false;
  if (!subject.entitledModuleIds.includes("editorial")) return false;
  const orgScope = { organizationId, brandId: null };
  return can(subject, "settings.manage", orgScope) || can(subject, "editorial.settings", orgScope);
}

/**
 * The Calendar setup tabs of Settings → Calendar (publications and channels, needs linking, dropdown choices, CUB
 * emails, trash), moved from the Calendar's old Setup tab with the same rule: the Calendar app turned on and
 * `editorial.read` in the brand to see them (`editorial.write` to change anything), brand-scoped members included.
 * With `write`, only Calendar writers: the Settings link in the sidebar for people who have no other Settings page.
 */
export function canCalendarSetup(subject: AccessSubject, scope: AccessScope, write = false): boolean {
  if (!subject.entitledModuleIds.includes("editorial")) return false;
  return can(subject, write ? "editorial.write" : "editorial.read", scope);
}
