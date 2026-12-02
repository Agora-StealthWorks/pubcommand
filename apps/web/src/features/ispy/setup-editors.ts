import { appendOrgAudit, appendPlatformAudit, Prisma, rawPrisma, withOrgContext } from "@pubcommand/db";
import { normalizeName } from "../promo-model/registry-core";
import { isContributorOnly } from "../publications/guru-roles";
import { EDITOR_SOURCE_REGISTRY, slugify, uniqueSlug } from "../../../../../modules/pubsetup/fields";
import { ispyDb } from "./db";

/**
 * Registry gurus → Publication Setup editors (docs/DATA-MODEL.md, "Editors are registry gurus").
 *
 * The other direction (setup-sync.ts linkEditorInTx) links a Setup editor to the registry guru its name names. This one
 * brings the registry's editors into Publication Setup. A guru is an EDITOR here when it has an editor link
 * (ispy_guru_publications role "editor") to a live publication, or it is one of the publisher's own gurus with no
 * publication links at all. Contributor-only gurus (support staff seen in mail) and ignored gurus never become Setup
 * editors.
 *
 * - For a Setup record (ensureSetupEditorsForRecord): every editor guru of its registry publication gets an editor in
 *   the record's brand (editors are per brand), linked to the record. When the record had no editors, the first new
 *   one (alphabetical by name) is the lead and the others co-editors; otherwise they are co-editors (modules/pubsetup
 *   EDITOR_ROLES). Existing links are never changed or removed.
 * - For an organization (ensureSetupEditorsForOrganization): every editor guru of every publisher linked to it (and
 *   every guru that edits one of their publications) gets an editor. Gurus that edit a publication with a Setup
 *   record go through the record (its brand, linked to it). The others get an editor with no publication link, in the
 *   first of: the registry brand of a publication they edit (its linked brand), the organization brand named like a
 *   linked publisher, the organization's first brand — unless the guru already has a live editor anywhere in the
 *   organization (then nothing is made).
 * - The editor in a brand: the one already linked to the guru (pubsetup_editors.ispy_guru_id), else the one unlinked
 *   editor whose name or slug matches the guru's name or an alias (then linked to the guru), else the guru's
 *   registry-made editor with no links in another brand of the organization (moved into this brand: one editor per
 *   guru, not a second one), else a new one (the guru's name, a slug unique in the brand, status active, source
 *   "publications_registry"). The registry guru has no bio or title fields, so those stay for staff to write in
 *   Publication Setup. Brand websites leave a registry-made editor out until it has a short bio (websites/editors.ts).
 * - Staff decisions win: an archived editor of the guru (or an archived namesake) stays archived and nothing is made
 *   for that guru in that brand; an editor staff unlinked from a record (org audit pubsetup.editor.unlinked) is not
 *   linked to it again; several same-name unlinked editors (ambiguous) are left for staff; a staff-made editor is
 *   never moved.
 * - Only into the organization the registry publication's publisher is linked to: an organization never gets another
 *   publisher's gurus.
 *
 * Writes go through the organization's tenant transaction (row-level security, 30 s timeout, brand passes in chunks
 * of 50 gurus), audited as a staff-made editor (pubsetup.editor.created, pubsetup.editor.guru_linked,
 * pubsetup.editor.moved, pubsetup.editor.linked). The Brain notes and the brand websites are refreshed once per
 * editor, record and brand at the end of a pass. Idempotent: a run with nothing to do writes and audits nothing.
 * Never throws.
 */

const NAME_MAX = 120;
/** Safety bounds: editor gurus per publication, gurus per organization. */
const GURUS_MAX = 200;
const PUBLISHER_GURUS_MAX = 3000;
/** Gurus per brand-pass transaction, and the transaction timeout (the 5 s default is too short for big publishers). */
const CHUNK = 50;
const TX = { timeout: 30_000, maxWait: 10_000 };

export type SetupEditorsSkip = { guruId: string; name: string; reason: "archived" | "ambiguous" | "unlinked_by_staff" };

export type SetupEditorsResult = {
  /** New Setup editors made from registry gurus. */
  created: number;
  /** Existing same-name editors now linked to their registry guru. */
  matched: number;
  /** Editor ↔ record links made. */
  linked: number;
  skipped: SetupEditorsSkip[];
};

export type OrganizationEditorsResult = SetupEditorsResult & {
  /** Editor gurus of the publisher looked at (each has, or now has, a Setup editor unless skipped). */
  editorGurus: number;
  /** Of those, gurus that edit no publication with a Setup record (their editor has no publication link yet). */
  withoutRecord: number;
  /** Contributor-only gurus of the publisher: never made Setup editors. */
  contributors: number;
};

const empty = (): SetupEditorsResult => ({ created: 0, matched: 0, linked: 0, skipped: [] });
export const emptyOrganizationEditors = (): OrganizationEditorsResult => ({ ...empty(), editorGurus: 0, withoutRecord: 0, contributors: 0 });

type Guru = { id: string; name: string; aliases: string[] };
type Change = { editorId: string; guruId: string; created: boolean; matched: boolean; movedFrom: string | null; linkedRole: string | null };
type Pass = { brandId: string; changes: Change[]; skipped: SetupEditorsSkip[] };
type BrandEditors = { id: string; name: string; slug: string; ispyGuruId: string | null; deletedAt: Date | null }[];
/** Live editors of the pass's gurus in the organization's other brands. */
type Elsewhere = Map<string, { id: string; brandId: string; name: string; slug: string; source: string | null; links: number }[]>;
type Resolved = { editorId: string; created: boolean; matched: boolean; movedFrom: string | null } | { skip: SetupEditorsSkip["reason"] };
type Where = { organizationId: string; brandId: string };

/** What to refresh once an organization (or record) pass is done: Brain notes per editor and record, websites per brand. */
type Refresh = { organizationId: string; editors: Map<string, string>; records: Map<string, string>; brands: Set<string> };
const newRefresh = (organizationId: string): Refresh => ({ organizationId, editors: new Map(), records: new Map(), brands: new Set() });

const isUniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

/** The record, its organization and brand, and the editor gurus of its registry publication (null: nothing to do). */
async function readSource(calendarPublicationId: string, onlyGuruIds?: readonly string[]) {
  return ispyDb(async (tx) => {
    const record = await tx.calendarPublication.findFirst({ where: { id: calendarPublicationId, deletedAt: null }, select: { id: true, organizationId: true, brandId: true } });
    if (!record) return null;
    const pub = await tx.ispyPublication.findFirst({
      where: { linkedCalendarPublicationId: record.id, deletedAt: null },
      select: { id: true, publisher: { select: { linkedOrganizationId: true, deletedAt: true } } },
    });
    if (!pub || pub.publisher.deletedAt || pub.publisher.linkedOrganizationId !== record.organizationId) return null;
    const links = await tx.ispyGuruPublication.findMany({
      where: { publicationId: pub.id, role: "editor", guru: { isIgnored: false }, ...(onlyGuruIds ? { guruId: { in: [...onlyGuruIds] } } : {}) },
      select: { guru: { select: { id: true, name: true, aliases: true } } },
      orderBy: [{ guru: { name: "asc" } }, { guruId: "asc" }],
      take: GURUS_MAX,
    });
    return { record, ispyPublicationId: pub.id, gurus: links.map((l) => l.guru) as Guru[] };
  });
}

const brandEditors = (tx: Prisma.TransactionClient, brandId: string): Promise<BrandEditors> =>
  tx.pubEditor.findMany({ where: { brandId }, select: { id: true, name: true, slug: true, ispyGuruId: true, deletedAt: true } });

async function elsewhereEditors(tx: Prisma.TransactionClient, where: Where, gurus: Guru[]): Promise<Elsewhere> {
  const rows = await tx.pubEditor.findMany({
    where: { organizationId: where.organizationId, brandId: { not: where.brandId }, deletedAt: null, ispyGuruId: { in: gurus.map((g) => g.id) } },
    select: { id: true, brandId: true, name: true, slug: true, source: true, ispyGuruId: true, _count: { select: { publicationLinks: true, calendarPromoLinks: true } } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const map: Elsewhere = new Map();
  for (const r of rows) map.set(r.ispyGuruId!, [...(map.get(r.ispyGuruId!) ?? []), { id: r.id, brandId: r.brandId, name: r.name, slug: r.slug, source: r.source, links: r._count.publicationLinks + r._count.calendarPromoLinks }]);
  return map;
}

/**
 * Inside the organization's tenant transaction: the brand's editor for this guru (see the file comment). `editors` and
 * `slugs` are the brand's, kept up to date as editors are made, matched or moved in. `mode` "brand" (no record) makes
 * nothing for a guru that already has a live editor in another brand of the organization.
 */
async function resolveEditor(
  tx: Prisma.TransactionClient,
  where: Where,
  editors: BrandEditors,
  slugs: Set<string>,
  elsewhere: Elsewhere,
  guru: Guru,
  actorId: string | null,
  mode: "record" | "brand",
): Promise<Resolved | null> {
  const own = editors.filter((e) => e.ispyGuruId === guru.id);
  const liveOwn = own.find((e) => !e.deletedAt);
  if (liveOwn) return { editorId: liveOwn.id, created: false, matched: false, movedFrom: null };
  if (own.length) return { skip: "archived" };
  const names = new Set([guru.name, ...guru.aliases].map(normalizeName).filter(Boolean));
  const nameSlugs = new Set([guru.name, ...guru.aliases].map(slugify).filter(Boolean));
  const same = editors.filter((e) => !e.ispyGuruId && (names.has(normalizeName(e.name)) || nameSlugs.has(e.slug)));
  const live = same.filter((e) => !e.deletedAt);
  if (live.length > 1) return { skip: "ambiguous" };
  if (live.length === 1) {
    const editor = live[0]!;
    const { count } = await tx.pubEditor.updateMany({ where: { id: editor.id, ispyGuruId: null }, data: { ispyGuruId: guru.id } });
    if (count !== 1) {
      // A concurrent save linked it first: already linked to this guru (no second audit), or to another one (left for staff).
      const now = await tx.pubEditor.findFirst({ where: { id: editor.id }, select: { ispyGuruId: true } });
      editor.ispyGuruId = now?.ispyGuruId ?? null;
      return now?.ispyGuruId === guru.id ? { editorId: editor.id, created: false, matched: false, movedFrom: null } : { skip: "ambiguous" };
    }
    editor.ispyGuruId = guru.id;
    return { editorId: editor.id, created: false, matched: true, movedFrom: null };
  }
  // Only an archived namesake: staff archived this person in this brand.
  if (same.length) return { skip: "archived" };
  const others = elsewhere.get(guru.id) ?? [];
  // No record to link: the guru's editor elsewhere in the organization is enough.
  if (mode === "brand" && others.length) return null;
  const name = guru.name.trim().slice(0, NAME_MAX).trim();
  // One editor per guru: a registry-made editor with no links in another brand moves here instead of a second one.
  const movable = others.find((e) => e.source === EDITOR_SOURCE_REGISTRY && e.links === 0);
  if (movable) {
    const slug = slugs.has(movable.slug) ? uniqueSlug(slugify(movable.name) || "editor", slugs) : movable.slug;
    const { count } = await tx.pubEditor.updateMany({ where: { id: movable.id, brandId: movable.brandId, ispyGuruId: guru.id, deletedAt: null }, data: { brandId: where.brandId, slug, updatedById: actorId } });
    if (count === 1) {
      slugs.add(slug);
      editors.push({ id: movable.id, name: movable.name, slug, ispyGuruId: guru.id, deletedAt: null });
      elsewhere.set(guru.id, others.filter((e) => e.id !== movable.id));
      return { editorId: movable.id, created: false, matched: false, movedFrom: movable.brandId };
    }
  }
  const slug = uniqueSlug(slugify(name) || "editor", slugs);
  slugs.add(slug);
  const made = await tx.pubEditor.create({
    data: { organizationId: where.organizationId, brandId: where.brandId, name, slug, status: "active", source: EDITOR_SOURCE_REGISTRY, ispyGuruId: guru.id, createdById: actorId, updatedById: actorId },
    select: { id: true },
  });
  editors.push({ id: made.id, name, slug, ispyGuruId: guru.id, deletedAt: null });
  return { editorId: made.id, created: true, matched: false, movedFrom: null };
}

/** One pass for a record: an editor per guru in the record's brand, linked to the record. */
async function applyToRecord(record: { id: string; organizationId: string; brandId: string }, gurus: Guru[], actorId: string | null): Promise<Pass> {
  return withOrgContext(
    rawPrisma(),
    record.organizationId,
    async (tx) => {
      const changes: Change[] = [];
      const skipped: SetupEditorsSkip[] = [];
      const editors = await brandEditors(tx, record.brandId);
      const elsewhere = await elsewhereEditors(tx, record, gurus);
      const links = await tx.pubPublicationEditor.findMany({ where: { publicationId: record.id }, select: { editorId: true } });
      const linkedHere = new Set(links.map((l) => l.editorId));
      const slugs = new Set(editors.map((e) => e.slug));
      const resolved: { guru: Guru; change: Change }[] = [];
      for (const guru of gurus) {
        const r = await resolveEditor(tx, record, editors, slugs, elsewhere, guru, actorId, "record");
        if (!r) continue;
        if ("skip" in r) {
          skipped.push({ guruId: guru.id, name: guru.name, reason: r.skip });
          continue;
        }
        resolved.push({ guru, change: { editorId: r.editorId, guruId: guru.id, created: r.created, matched: r.matched, movedFrom: r.movedFrom, linkedRole: null } });
      }
      const candidates = resolved.filter((x) => !linkedHere.has(x.change.editorId));
      // Editors staff took off this record are never linked again by this sync (read only when there is something to link).
      const unlinkedByStaff = candidates.length
        ? new Set(
            (await tx.auditLog.findMany({ where: { organizationId: record.organizationId, action: "pubsetup.editor.unlinked", targetId: record.id }, select: { metadata: true } }))
              .map((a) => (a.metadata as { editorId?: string } | null)?.editorId)
              .filter((id): id is string => Boolean(id)),
          )
        : new Set<string>();
      const toLink: Change[] = [];
      for (const { guru, change } of candidates) {
        if (linkedHere.has(change.editorId)) continue;
        if (unlinkedByStaff.has(change.editorId)) skipped.push({ guruId: guru.id, name: guru.name, reason: "unlinked_by_staff" });
        else {
          linkedHere.add(change.editorId);
          toLink.push(change);
        }
      }
      // A record with no editors: the first new one (gurus come alphabetical by name) leads; everyone else co-edits.
      for (const [i, change] of toLink.entries()) {
        change.linkedRole = links.length === 0 && i === 0 ? "lead" : "co-editor";
        await tx.pubPublicationEditor.create({ data: { organizationId: record.organizationId, publicationId: record.id, editorId: change.editorId, role: change.linkedRole, sortOrder: links.length + i } });
      }
      for (const { change } of resolved) if (change.created || change.matched || change.movedFrom || change.linkedRole) changes.push(change);
      return { brandId: record.brandId, changes, skipped };
    },
    TX,
  );
}

/** Editors in a brand for gurus that edit no publication with a Setup record: made (or matched), never linked. */
async function applyToBrand(where: Where, gurus: Guru[], actorId: string | null): Promise<Pass> {
  return withOrgContext(
    rawPrisma(),
    where.organizationId,
    async (tx) => {
      const changes: Change[] = [];
      const skipped: SetupEditorsSkip[] = [];
      const editors = await brandEditors(tx, where.brandId);
      const elsewhere = await elsewhereEditors(tx, where, gurus);
      const slugs = new Set(editors.map((e) => e.slug));
      for (const guru of gurus) {
        const r = await resolveEditor(tx, where, editors, slugs, elsewhere, guru, actorId, "brand");
        if (!r) continue;
        if ("skip" in r) skipped.push({ guruId: guru.id, name: guru.name, reason: r.skip });
        else if (r.created || r.matched || r.movedFrom) changes.push({ editorId: r.editorId, guruId: guru.id, created: r.created, matched: r.matched, movedFrom: r.movedFrom, linkedRole: null });
      }
      return { brandId: where.brandId, changes, skipped };
    },
    TX,
  );
}

/** A pass, once more after a unique violation (a concurrent save made the same editor or link first). */
export async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (isUniqueViolation(error)) return fn();
    throw error;
  }
}

/** Audits a pass on the organization (as a staff-made editor), counts it, and notes what to refresh. */
async function record(
  where: { organizationId: string; calendarPublicationId: string | null; ispyPublicationId: string | null },
  done: Pass,
  actorId: string | null,
  reason: string,
  refresh: Refresh,
): Promise<SetupEditorsResult> {
  const result: SetupEditorsResult = { created: 0, matched: 0, linked: 0, skipped: done.skipped };
  if (!done.changes.length) return result;
  const audit = (action: string, targetType: string, targetId: string, metadata: Prisma.InputJsonValue) =>
    appendOrgAudit(where.organizationId, { actorId, action, targetType, targetId, metadata }).catch((error: unknown) => console.error("[setup-editors] audit failed", error));
  const via = "publications_registry";
  for (const c of done.changes) {
    if (c.created) {
      result.created++;
      await audit("pubsetup.editor.created", "pubsetup_editor", c.editorId, { via, reason, guruId: c.guruId, calendarPublicationId: where.calendarPublicationId });
    }
    if (c.matched) {
      result.matched++;
      await audit("pubsetup.editor.guru_linked", "pubsetup_editor", c.editorId, { guruId: c.guruId, newLink: true, guruPublicationsAdded: 0, reason, via });
    }
    if (c.movedFrom) {
      await audit("pubsetup.editor.moved", "pubsetup_editor", c.editorId, { guruId: c.guruId, fromBrandId: c.movedFrom, toBrandId: done.brandId, reason, via });
      refresh.brands.add(c.movedFrom);
    }
    if (c.linkedRole && where.calendarPublicationId) {
      result.linked++;
      await audit("pubsetup.editor.linked", "calendar_publication", where.calendarPublicationId, { editorId: c.editorId, role: c.linkedRole, via, reason, guruId: c.guruId });
    }
    refresh.editors.set(c.editorId, done.brandId);
  }
  if (where.calendarPublicationId) refresh.records.set(where.calendarPublicationId, done.brandId);
  refresh.brands.add(done.brandId);
  if (where.ispyPublicationId) {
    await appendPlatformAudit({
      actorId,
      action: "ispy.publication.setup_editors_added",
      targetType: "ispy_publication",
      targetId: where.ispyPublicationId,
      metadata: { reason, organizationId: where.organizationId, calendarPublicationId: where.calendarPublicationId, created: result.created, matched: result.matched, linked: result.linked },
    }).catch((error: unknown) => console.error("[setup-editors] platform audit failed", error));
  }
  return result;
}

/** Refreshes the Brain notes (once per editor and record) and the brand websites (once per brand). Never throws. */
async function flush(refresh: Refresh, actorId: string | null): Promise<void> {
  if (!refresh.editors.size && !refresh.records.size && !refresh.brands.size) return;
  try {
    const [{ refreshEditor, refreshPublication }, { notifyBrandSites }] = await Promise.all([import("../pubsetup/teach"), import("../websites/api")]);
    const organizationId = refresh.organizationId;
    for (const [editorId, brandId] of refresh.editors) await refreshEditor({ organizationId, brandId, actorId, editorId });
    for (const [publicationId, brandId] of refresh.records) await refreshPublication({ organizationId, brandId, actorId, publicationId });
    for (const brandId of refresh.brands) await notifyBrandSites(organizationId, brandId);
  } catch (error) {
    console.error("[setup-editors] refresh failed", refresh.organizationId, error);
  }
}

/** A record pass without the refresh (the caller flushes). Throws. */
async function runRecord(calendarPublicationId: string, actorId: string | null, reason: string, refresh: Refresh | null, onlyGuruIds?: readonly string[]): Promise<{ result: SetupEditorsResult; refresh: Refresh | null }> {
  const source = await readSource(calendarPublicationId, onlyGuruIds);
  if (!source || !source.gurus.length) return { result: empty(), refresh };
  const { record: rec } = source;
  const done = await withRetry(() => applyToRecord(rec, source.gurus, actorId));
  const into = refresh ?? newRefresh(rec.organizationId);
  const result = await record({ organizationId: rec.organizationId, calendarPublicationId: rec.id, ispyPublicationId: source.ispyPublicationId }, done, actorId, reason, into);
  return { result, refresh: into };
}

/**
 * The editor gurus of the registry publication linked to this Publication Setup record become editors of the record
 * (see the file comment). Idempotent; never removes anything; never throws.
 */
export async function ensureSetupEditorsForRecord(calendarPublicationId: string, actorId: string | null, reason: string): Promise<SetupEditorsResult> {
  try {
    const { result, refresh } = await runRecord(calendarPublicationId, actorId, reason, null);
    if (refresh) await flush(refresh, actorId);
    return result;
  } catch (error) {
    console.error("[setup-editors] record failed", calendarPublicationId, error);
    return empty();
  }
}

/** Adds one result into a running total. */
export function addSetupEditors<T extends SetupEditorsResult>(total: T, r: SetupEditorsResult | null | undefined): T {
  if (!r) return total;
  total.created += r.created;
  total.matched += r.matched;
  total.linked += r.linked;
  total.skipped.push(...r.skipped);
  return total;
}

/**
 * Every editor guru of the publishers linked to the organization gets a Setup editor in the organization (see the file
 * comment); contributor-only gurus are counted, never made. `onlyGuruIds` limits it to those gurus (a guru save): only
 * their editors and links are touched. Idempotent; never throws.
 */
export async function ensureSetupEditorsForOrganization(organizationId: string, actorId: string | null, reason: string, options: { onlyGuruIds?: readonly string[] } = {}): Promise<OrganizationEditorsResult> {
  const total = emptyOrganizationEditors();
  const refresh = newRefresh(organizationId);
  try {
    const plan = await ispyDb(async (tx) => {
      const publishers = await tx.ispyPublisher.findMany({ where: { linkedOrganizationId: organizationId, deletedAt: null }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, name: true } });
      if (!publishers.length) return null;
      const org = await tx.organization.findFirst({ where: { id: organizationId, deletedAt: null }, select: { brands: { select: { id: true, name: true, createdAt: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] } } });
      if (!org?.brands.length) return null;
      const publisherIds = publishers.map((p) => p.id);
      const records = await tx.calendarPublication.findMany({ where: { organizationId, deletedAt: null }, select: { id: true } });
      const pubs = await tx.ispyPublication.findMany({
        where: { publisherId: { in: publisherIds }, deletedAt: null },
        select: { id: true, linkedCalendarPublicationId: true, linkedBrandId: true, brand: { select: { linkedBrandId: true, deletedAt: true } } },
      });
      const pubIds = pubs.map((p) => p.id);
      const gurus = await tx.ispyGuru.findMany({
        where: {
          isIgnored: false,
          ...(options.onlyGuruIds ? { id: { in: [...options.onlyGuruIds] } } : {}),
          OR: [{ publisherId: { in: publisherIds } }, { publications: { some: { role: "editor", publicationId: { in: pubIds } } } }],
        },
        select: { id: true, name: true, aliases: true, publisherId: true, publications: { where: { publication: { deletedAt: null } }, select: { publicationId: true, role: true } } },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        take: PUBLISHER_GURUS_MAX,
      });
      return { publishers, brands: org.brands, records: new Set(records.map((r) => r.id)), pubs, gurus };
    });
    if (!plan) return total;
    const pubById = new Map(plan.pubs.map((p) => [p.id, p]));
    const brandIds = new Set(plan.brands.map((b) => b.id));
    const publisherIds = new Set(plan.publishers.map((p) => p.id));
    const fallbackBrand = (plan.publishers.map((p) => plan.brands.find((b) => normalizeName(b.name) === normalizeName(p.name))).find(Boolean) ?? plan.brands[0]!).id;
    const recordsToRun = new Set<string>();
    const byBrand = new Map<string, Guru[]>();
    for (const g of plan.gurus) {
      const edits = g.publications.filter((l) => l.role === "editor" && pubById.has(l.publicationId)).map((l) => pubById.get(l.publicationId)!);
      const own = Boolean(g.publisherId && publisherIds.has(g.publisherId));
      // An editor: edits one of the publishers' publications, or is a publisher's own guru with no links at all.
      const editor = edits.length > 0 || (own && g.publications.length === 0);
      if (!editor) {
        if (own && isContributorOnly(g.publications.map((l) => l.role))) total.contributors++;
        continue;
      }
      total.editorGurus++;
      const recorded = edits.filter((p) => p.linkedCalendarPublicationId && plan.records.has(p.linkedCalendarPublicationId));
      if (recorded.length) {
        for (const p of recorded) recordsToRun.add(p.linkedCalendarPublicationId!);
        continue;
      }
      total.withoutRecord++;
      const brandId =
        edits.map((p) => p.linkedBrandId).find((id): id is string => Boolean(id && brandIds.has(id))) ??
        edits.map((p) => (p.brand && !p.brand.deletedAt ? p.brand.linkedBrandId : null)).find((id): id is string => Boolean(id && brandIds.has(id))) ??
        fallbackBrand;
      byBrand.set(brandId, [...(byBrand.get(brandId) ?? []), { id: g.id, name: g.name, aliases: g.aliases }]);
    }
    for (const id of recordsToRun) {
      try {
        addSetupEditors(total, (await runRecord(id, actorId, reason, refresh, options.onlyGuruIds)).result);
      } catch (error) {
        console.error("[setup-editors] record failed", id, error);
      }
    }
    for (const [brandId, gurus] of byBrand) {
      for (let i = 0; i < gurus.length; i += CHUNK) {
        const chunk = gurus.slice(i, i + CHUNK);
        try {
          const done = await withRetry(() => applyToBrand({ organizationId, brandId }, chunk, actorId));
          addSetupEditors(total, await record({ organizationId, calendarPublicationId: null, ispyPublicationId: null }, done, actorId, reason, refresh));
        } catch (error) {
          console.error("[setup-editors] brand failed", brandId, error);
        }
      }
    }
  } catch (error) {
    console.error("[setup-editors] organization failed", organizationId, error);
  }
  await flush(refresh, actorId);
  return total;
}

/** A guru saved or made an editor in the console: its Setup editors in every organization its publications belong to. */
export async function ensureSetupEditorsForGuru(guruId: string, actorId: string | null, reason: string): Promise<SetupEditorsResult> {
  const orgs = await ispyDb(async (tx) => {
    const g = await tx.ispyGuru.findFirst({
      where: { id: guruId, isIgnored: false },
      select: { publisher: { select: { linkedOrganizationId: true, deletedAt: true } }, publications: { where: { role: "editor", publication: { deletedAt: null } }, select: { publication: { select: { publisher: { select: { linkedOrganizationId: true, deletedAt: true } } } } } } },
    });
    if (!g) return [];
    const publishers = [g.publisher, ...g.publications.map((l) => l.publication.publisher)];
    return [...new Set(publishers.filter((p) => p && !p.deletedAt && p.linkedOrganizationId).map((p) => p!.linkedOrganizationId!))];
  }).catch(() => [] as string[]);
  const total = empty();
  for (const organizationId of orgs) addSetupEditors(total, await ensureSetupEditorsForOrganization(organizationId, actorId, reason, { onlyGuruIds: [guruId] }));
  return total;
}

/** The notice line for editors a save brought into Publication Setup (null when none). */
export function setupEditorsNotice(r: SetupEditorsResult | null | undefined): string | null {
  if (!r || !(r.created + r.linked)) return null;
  const parts = [r.created ? `${r.created} editor${r.created === 1 ? "" : "s"} added to Publication Setup` : null, r.linked ? `${r.linked} editor link${r.linked === 1 ? "" : "s"} made there` : null].filter(Boolean);
  const text = `${parts.join(", ")}.`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
