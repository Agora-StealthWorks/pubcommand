import type { Prisma } from "@pubcommand/db";

/**
 * Content restrictions when calendar items change brand (same organization). Each brand has its own list
 * (calendar_content_restrictions), so an item that moves takes its restrictions along by name: the kept brand's entry
 * of the same name (case ignored), else a new entry there. Used by the Publication Setup record move
 * (features/publications/setup-record-move.ts) and the brand fold (move-brand.ts). Runs inside the caller's
 * transaction (row-level security bypassed by the caller).
 */

type Tx = Prisma.TransactionClient;
type Entry = { id: string; organizationId: string; brandId: string; name: string; sortOrder: number; deletedAt: Date | null };

/** The kept brand's entry for this one: same name (case ignored), else a new one (removed when the source was). */
async function targetEntry(tx: Tx, source: Entry, toBrandId: string): Promise<string> {
  const same = await tx.calendarContentRestriction.findFirst({ where: { brandId: toBrandId, name: { equals: source.name, mode: "insensitive" } }, select: { id: true } });
  if (same) return same.id;
  const last = await tx.calendarContentRestriction.findFirst({ where: { brandId: toBrandId }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
  const made = await tx.calendarContentRestriction.create({
    data: { organizationId: source.organizationId, brandId: toBrandId, name: source.name, sortOrder: (last?.sortOrder ?? -1) + 1, deletedAt: source.deletedAt },
    select: { id: true },
  });
  return made.id;
}

/** Move one item's link from one entry to another; an item that already has the target keeps one link. */
async function relink(tx: Tx, issueIds: string[] | null, fromId: string, toId: string): Promise<void> {
  if (fromId === toId) return;
  const where = { restrictionId: fromId, ...(issueIds ? { issueId: { in: issueIds } } : {}) };
  const links = await tx.calendarIssueRestriction.findMany({ where, select: { issueId: true } });
  if (!links.length) return;
  const already = new Set((await tx.calendarIssueRestriction.findMany({ where: { restrictionId: toId, issueId: { in: links.map((l) => l.issueId) } }, select: { issueId: true } })).map((l) => l.issueId));
  if (already.size) await tx.calendarIssueRestriction.deleteMany({ where: { restrictionId: fromId, issueId: { in: [...already] } } });
  const rest = links.map((l) => l.issueId).filter((id) => !already.has(id));
  if (rest.length) await tx.calendarIssueRestriction.updateMany({ where: { restrictionId: fromId, issueId: { in: rest } }, data: { restrictionId: toId } });
}

/**
 * Items that now belong to `toBrandId`: each link to an entry of another brand points at the kept brand's entry of the
 * same name (made when missing). Returns how many links changed.
 */
export async function repointIssueRestrictions(tx: Tx, issueIds: string[], toBrandId: string): Promise<number> {
  if (!issueIds.length) return 0;
  const links = await tx.calendarIssueRestriction.findMany({ where: { issueId: { in: issueIds } }, select: { restrictionId: true } });
  const sourceIds = [...new Set(links.map((l) => l.restrictionId))];
  if (!sourceIds.length) return 0;
  const sources = await tx.calendarContentRestriction.findMany({ where: { id: { in: sourceIds }, NOT: { brandId: toBrandId } } });
  let changed = 0;
  for (const source of sources) {
    const to = await targetEntry(tx, source, toBrandId);
    changed += links.filter((l) => l.restrictionId === source.id).length;
    await relink(tx, issueIds, source.id, to);
  }
  return changed;
}

/**
 * A brand folded into another: each of its entries merges onto the kept brand's entry of the same name (its links move
 * there and it is deleted), or moves to the kept brand as it is (after the kept brand's list). Nothing is left on the
 * folded brand, and no item loses a restriction.
 */
export async function foldRestrictions(tx: Tx, fromBrandId: string, toBrandId: string): Promise<{ merged: number; moved: number }> {
  const entries = await tx.calendarContentRestriction.findMany({ where: { brandId: fromBrandId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  let merged = 0;
  let moved = 0;
  for (const entry of entries) {
    const same = await tx.calendarContentRestriction.findFirst({ where: { brandId: toBrandId, name: { equals: entry.name, mode: "insensitive" } }, select: { id: true, deletedAt: true } });
    if (same) {
      await relink(tx, null, entry.id, same.id);
      // A live entry merging onto a removed one brings it back, so the kept list still offers it.
      if (same.deletedAt && !entry.deletedAt) await tx.calendarContentRestriction.update({ where: { id: same.id }, data: { deletedAt: null } });
      await tx.calendarContentRestriction.delete({ where: { id: entry.id } });
      merged += 1;
    } else {
      const last = await tx.calendarContentRestriction.findFirst({ where: { brandId: toBrandId }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
      await tx.calendarContentRestriction.update({ where: { id: entry.id }, data: { brandId: toBrandId, sortOrder: (last?.sortOrder ?? -1) + 1 } });
      moved += 1;
    }
  }
  return { merged, moved };
}
