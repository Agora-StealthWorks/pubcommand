import { can, type AccessSubject } from "@pubcommand/core";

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
