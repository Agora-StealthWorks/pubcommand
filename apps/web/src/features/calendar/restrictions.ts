import { rawPrisma, tenantDb, withOrgContext } from "@pubcommand/db";
import { DEFAULT_RESTRICTIONS, liveRestrictions, restrictionNames, type RestrictionEntry } from "../../../../../modules/editorial/restrictions";

/**
 * Content restrictions in the database: each brand's list (calendar_content_restrictions) and the restrictions of each
 * calendar item (calendar_issue_restrictions, by id). The list is edited in Settings → Calendar → Content restrictions
 * (features/promo-projects/restriction-settings-actions.ts); items pick from it on their form, quick add and the agent
 * tools. Names are always read from the list, never copied.
 */

export type Restriction = { id: string; brandId: string; name: string; sortOrder: number; deletedAt: Date | null };

const SELECT = { id: true, brandId: true, name: true, sortOrder: true, deletedAt: true } as const;

/**
 * A brand's whole list, removed entries included (they are needed to show an item's history). A brand that has never
 * had a list (one made after the list shipped) gets the starting list, Unlimited and Pro, the first time it is read.
 */
export async function loadRestrictions(organizationId: string, brandId: string): Promise<Restriction[]> {
  const rows = await tenantDb(organizationId).calendarContentRestriction.findMany({ where: { brandId }, select: SELECT, take: 500 });
  if (rows.length) return rows;
  await withOrgContext(rawPrisma(), organizationId, (tx) =>
    tx.calendarContentRestriction.createMany({
      data: DEFAULT_RESTRICTIONS.map((name, i) => ({ organizationId, brandId, name, sortOrder: i })),
      skipDuplicates: true,
    }),
  );
  return tenantDb(organizationId).calendarContentRestriction.findMany({ where: { brandId }, select: SELECT, take: 500 });
}

/** The live entries in order: what the pickers offer. */
export async function liveRestrictionList(organizationId: string, brandId: string): Promise<Restriction[]> {
  return liveRestrictions(await loadRestrictions(organizationId, brandId));
}

/** item id → its restriction ids. */
export async function issueRestrictionIds(organizationId: string, issueIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!issueIds.length) return out;
  const rows = await tenantDb(organizationId).calendarIssueRestriction.findMany({ where: { issueId: { in: issueIds } }, select: { issueId: true, restrictionId: true }, take: 20_000 });
  for (const r of rows) out.set(r.issueId, [...(out.get(r.issueId) ?? []), r.restrictionId]);
  return out;
}

/** item id → its restriction names, read from the lists now (in list order). Items of several brands are fine. */
export async function issueRestrictionNames(organizationId: string, issueIds: string[]): Promise<Map<string, string[]>> {
  const byIssue = await issueRestrictionIds(organizationId, issueIds);
  const all = [...new Set([...byIssue.values()].flat())];
  if (!all.length) return new Map();
  const entries: RestrictionEntry[] = await tenantDb(organizationId).calendarContentRestriction.findMany({ where: { id: { in: all } }, select: { id: true, name: true, sortOrder: true, deletedAt: true }, take: 2000 });
  return new Map([...byIssue].map(([issueId, ids]) => [issueId, restrictionNames(ids, entries)]));
}

/**
 * Set an item's restrictions to exactly these ids (already checked against its brand's list). Returns whether
 * anything changed, with the ids added and removed (for the audit log).
 */
export async function setIssueRestrictions(organizationId: string, issueId: string, ids: string[]): Promise<{ changed: boolean; added: string[]; removed: string[] }> {
  return withOrgContext(rawPrisma(), organizationId, async (tx) => {
    const current = (await tx.calendarIssueRestriction.findMany({ where: { issueId }, select: { restrictionId: true } })).map((r) => r.restrictionId);
    const added = ids.filter((id) => !current.includes(id));
    const removed = current.filter((id) => !ids.includes(id));
    if (removed.length) await tx.calendarIssueRestriction.deleteMany({ where: { issueId, restrictionId: { in: removed } } });
    if (added.length) await tx.calendarIssueRestriction.createMany({ data: added.map((restrictionId) => ({ issueId, restrictionId, organizationId })), skipDuplicates: true });
    return { changed: Boolean(added.length || removed.length), added, removed };
  });
}
