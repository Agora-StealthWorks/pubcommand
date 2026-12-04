import { platformTx } from "@pubcommand/db";
import { retireDraftCalendarPromoNotes } from "./brain";

/**
 * At boot: finish the switch-over from calendar promos to promo projects. A calendar promo made after the migration
 * ran (the deploy window, while the old server still answered) becomes a project here, through the same database
 * function (`promo_projects_from_calendar`, idempotent). Then the old calendar promo Brain notes of draft promos are
 * retired once. Cheap when there is nothing to do: one query finds the organizations with work left.
 */
export async function ensurePromoProjectsSwitchedOver(): Promise<{ projects: number; notesRetired: number }> {
  const pending = await platformTx((tx) =>
    tx.$queryRaw<{ organization_id: string }[]>`
      SELECT DISTINCT c.organization_id FROM calendar_promos c
      WHERE c.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM promo_projects pp WHERE pp.legacy_calendar_promo_id = c.id)`,
  );
  let projects = 0;
  for (const { organization_id: org } of pending) {
    const made = await platformTx((tx) => tx.$queryRaw<{ n: number }[]>`SELECT public.promo_projects_from_calendar(${org}::uuid) AS n`);
    projects += Number(made[0]?.n ?? 0);
  }
  // draft-promos: finds old notes of promos that are still drafts, to take them out of the Brain.
  const withNotes = await platformTx((tx) =>
    tx.$queryRaw<{ organization_id: string }[]>`
      SELECT DISTINCT k.organization_id FROM knowledge_pages k
      JOIN promo_projects pp ON pp.organization_id = k.organization_id AND k.source_ref = 'calendar-promo:' || pp.legacy_calendar_promo_id::text
      JOIN promos p ON p.id = pp.promo_id
      WHERE k.deleted_at IS NULL AND p.lifecycle = 'draft'`,
  );
  let notesRetired = 0;
  for (const { organization_id: org } of withNotes) notesRetired += await retireDraftCalendarPromoNotes(org);
  return { projects, notesRetired };
}
