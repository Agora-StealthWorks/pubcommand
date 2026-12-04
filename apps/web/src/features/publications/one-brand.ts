import { randomUUID } from "node:crypto";
import { ispyDb, type IspyTx } from "../ispy/db";

/**
 * One brand record (docs/DATA-MODEL.md "One brand record"). A brand that belongs to an organization is one record
 * with one id: its registry row (ispy_brands: publisher, aliases, publications) and its organization row (brands: the
 * tenant data that 80-odd tables hang off) share that id. The registry row's linked_brand_id equals its own id, and a
 * unique index allows one live registry brand per organization brand (migration 20261202230000_one_brand_record).
 * Brands of publishers that are not on PubCommand (competitors, affiliates) are registry rows only.
 *
 * - New pairs are made with the shared id (ensureIspyBrand, ensureOrgBrandForRegistryBrand).
 * - Linking an existing registry brand to an existing organization brand gives the registry row the organization
 *   brand's id (reidentifyBrand): its publications follow (ON UPDATE CASCADE), its Brain note key and remembered
 *   choices are renamed, and the change is audited `ispy.brand.id_changed` { from } (the audit log is append-only,
 *   so readers map old ids through these rows: brandIdRedirects).
 * - The nightly registry sync runs unifyBrandIds, so a pair that drifted is put back.
 */

export const ID_CHANGED = "ispy.brand.id_changed";

/** Give registry brand `fromId` the id `toId` (its organization brand's). False when `toId` is already a registry brand's id. */
export async function reidentifyBrand(tx: IspyTx, fromId: string, toId: string, actorId: string | null): Promise<boolean> {
  if (fromId === toId) return true;
  // One at a time per organization brand: two saves at once must not both move the same row (the second would find
  // it gone). After the lock, a row another save already moved is simply there under its new id.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`brand-reid:${toId}`}))`;
  if (!(await tx.ispyBrand.findUnique({ where: { id: fromId }, select: { id: true } }))) {
    return Boolean(await tx.ispyBrand.findFirst({ where: { id: toId, deletedAt: null }, select: { id: true } }));
  }
  const holder = await tx.ispyBrand.findUnique({ where: { id: toId }, select: { id: true, deletedAt: true } });
  if (holder && !holder.deletedAt) return false;
  // A removed registry brand (merged or folded away) still holds the id: it steps aside to a new id (audited), so the
  // live brand can take it. Its old id redirects to the live brand, the one people mean.
  if (holder) {
    const aside = randomUUID();
    await tx.ispyBrand.update({ where: { id: toId }, data: { id: aside } });
    await tx.platformAuditLog.create({ data: { actorId, action: "ispy.brand.id_moved_aside", targetType: "ispy_brand", targetId: aside, metadata: { from: toId } } });
  }
  await tx.ispyBrand.update({ where: { id: fromId }, data: { id: toId } });
  const oldKey = `registry:brand:${fromId}`;
  const newKey = `registry:brand:${toId}`;
  if (!(await tx.mainBrainNote.findUnique({ where: { key: newKey }, select: { id: true } }))) await tx.mainBrainNote.updateMany({ where: { key: oldKey }, data: { key: newKey } });
  await tx.mainBrainNote.updateMany({ where: { originSourceRef: oldKey }, data: { originSourceRef: newKey } });
  await tx.ispySetting.updateMany({ where: { key: `brand-unlinked:${fromId}` }, data: { key: `brand-unlinked:${toId}` } });
  // Written in the transaction (appendPlatformAudit uses its own connection): the id change and its record commit together.
  await tx.platformAuditLog.create({ data: { actorId, action: ID_CHANGED, targetType: "ispy_brand", targetId: toId, metadata: { from: fromId } } });
  return true;
}

/** Every live linked registry brand whose id is not its organization brand's id takes it (or only `ids`). Returns the changes. */
export async function unifyBrandIds(tx: IspyTx, actorId: string | null, ids?: readonly string[]): Promise<{ from: string; to: string }[]> {
  const rows = await tx.ispyBrand.findMany({ where: { deletedAt: null, linkedBrandId: { not: null }, ...(ids ? { id: { in: [...ids] } } : {}) }, select: { id: true, linkedBrandId: true } });
  const changed: { from: string; to: string }[] = [];
  for (const r of rows) {
    if (!r.linkedBrandId || r.id === r.linkedBrandId) continue;
    if (await reidentifyBrand(tx, r.id, r.linkedBrandId, actorId)) changed.push({ from: r.id, to: r.linkedBrandId });
  }
  return changed;
}

/** Old registry brand id → current id, following chains (from the `ispy.brand.id_changed` audits). */
export async function brandIdRedirects(tx: IspyTx): Promise<Map<string, string>> {
  const rows = await tx.platformAuditLog.findMany({ where: { action: ID_CHANGED }, orderBy: { createdAt: "asc" }, select: { targetId: true, metadata: true } });
  const next = new Map<string, string>();
  for (const r of rows) {
    const from = (r.metadata as { from?: unknown } | null)?.from;
    if (typeof from === "string" && r.targetId) next.set(from, r.targetId);
  }
  const out = new Map<string, string>();
  for (const from of next.keys()) {
    let to = next.get(from)!;
    for (let i = 0; i < 20 && next.has(to); i += 1) to = next.get(to)!;
    out.set(from, to);
  }
  return out;
}

/** The current id of a registry brand id that may be an old one (null when it never changed). */
export async function currentBrandId(id: string): Promise<string | null> {
  return ispyDb(async (tx) => (await brandIdRedirects(tx)).get(id) ?? null);
}

/**
 * Tables whose rows an organization brand can drop when it is folded into another: set-up made with the brand, or
 * derived data that is rebuilt. Everything else counts as the brand's own data and blocks a fold (orgBrandLeftovers).
 * Brain notes and editors are moved by the fold, so they are not listed.
 */
const DROPPABLE = new Set([
  "workspaces",
  "pubsetup_brand_branding",
  "pubsetup_categories",
  "support_settings",
  "support_agent_profiles",
  "intel_settings",
  "track_report_settings",
  "calendar_field_options",
  // A brand's own promo project stage list (its projects follow their promos, which block a fold).
  "promo_project_stages",
  "calendar_channels",
  "main_brain_push_targets",
  "main_brain_conflicts",
  "main_brain_conflict_checks",
  "main_brain_notes",
  "knowledge_pages",
  "pubsetup_editors",
]);

/**
 * Rows that still belong to an organization brand, by table, outside DROPPABLE (table names from the catalog only).
 * Copy tools: copy_ideas and copy_platforms are listed here (they have a brand foreign key, ON DELETE CASCADE); a fold
 * moves big ideas and unsent platforms to the kept brand rather than counting them (move-brand.ts
 * withoutCopyFollowers). promo_projects and promo_drafts have no brand foreign key: a project follows its promo's brand
 * (composite key to promos, ON UPDATE CASCADE) and promos block a fold, so neither is ever orphaned.
 */
export async function orgBrandLeftovers(tx: IspyTx, brandId: string): Promise<{ table: string; rows: number }[]> {
  const tables = await tx.$queryRaw<{ table_name: string; column_name: string }[]>`
    SELECT con.conrelid::regclass::text AS table_name, att.attname AS column_name
    FROM pg_constraint con
    JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
    WHERE con.contype = 'f' AND con.confrelid = 'brands'::regclass`;
  const out: { table: string; rows: number }[] = [];
  for (const t of tables) {
    if (DROPPABLE.has(t.table_name)) continue;
    if (!/^[a-z_][a-z0-9_]*$/.test(t.table_name) || !/^[a-z_][a-z0-9_]*$/.test(t.column_name)) continue;
    const [row] = await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT COUNT(*)::bigint AS n FROM "${t.table_name}" WHERE "${t.column_name}" = $1::uuid`, brandId);
    const n = Number(row?.n ?? 0);
    if (n) out.push({ table: t.table_name, rows: n });
  }
  return out.sort((a, b) => b.rows - a.rows || a.table.localeCompare(b.table));
}

/** Linked pairs that are not one record yet: different ids (the id is taken) or different names. For the nightly log. */
export async function brandDrift(): Promise<{ registryId: string; brandId: string; problem: string }[]> {
  return ispyDb(async (tx) => {
    const rows = await tx.ispyBrand.findMany({ where: { deletedAt: null, linkedBrandId: { not: null } }, select: { id: true, name: true, linkedBrandId: true } });
    const orgBrands = new Map((await tx.brand.findMany({ where: { id: { in: rows.map((r) => r.linkedBrandId!) } }, select: { id: true, name: true } })).map((b) => [b.id, b.name]));
    const out: { registryId: string; brandId: string; problem: string }[] = [];
    for (const r of rows) {
      const name = orgBrands.get(r.linkedBrandId!);
      if (r.id !== r.linkedBrandId) out.push({ registryId: r.id, brandId: r.linkedBrandId!, problem: `"${r.name}" has its own id (another registry brand holds the organization brand's id: merge them in console → Publications)` });
      if (name !== undefined && name !== r.name) out.push({ registryId: r.id, brandId: r.linkedBrandId!, problem: `names differ: registry "${r.name}", organization "${name}"` });
    }
    return out;
  });
}
