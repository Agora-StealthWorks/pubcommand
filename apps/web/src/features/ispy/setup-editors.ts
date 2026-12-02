import { appendOrgAudit, appendPlatformAudit, Prisma, rawPrisma, withOrgContext } from "@pubcommand/db";
import { normalizeName } from "../promo-model/registry-core";
import { isContributorOnly } from "../publications/guru-roles";
import { slugify, uniqueSlug } from "../../../../../modules/pubsetup/fields";
import { ispyDb } from "./db";

/**
 * Registry gurus → Publication Setup editors (docs/DATA-MODEL.md, "Editors are registry gurus").
 *
 * The other direction (setup-sync.ts linkEditorInTx) links a Setup editor to the registry guru its name names. This one
 * brings the registry's editors into Publication Setup. A guru is an EDITOR here when it has an editor link
 * (ispy_guru_publications role "editor") to a live publication, or it is the publisher's own guru with no publication
 * links at all. Contributor-only gurus (support staff seen in mail) and ignored gurus never become Setup editors.
 *
 * - For a Setup record (ensureSetupEditorsForRecord): every editor guru of its registry publication gets an editor in
 *   the record's brand (editors are per brand), linked to the record: lead when it is the record's only editor, else
 *   co-editor (modules/pubsetup EDITOR_ROLES). Existing links are never changed or removed.
 * - For an organization (ensureSetupEditorsForOrganization): every editor guru of its linked publisher (and every guru
 *   that edits one of the publisher's publications) gets an editor. Gurus that edit a publication with a Setup record
 *   go through the record (its brand, linked to it). The others get an editor with no publication link, in the first
 *   of: the registry brand of a publication they edit (its linked brand), the organization brand named like the
 *   publisher, the organization's first brand.
 * - The editor in a brand: the one already linked to the guru (pubsetup_editors.ispy_guru_id), else the one unlinked
 *   editor whose name or slug matches the guru's name or an alias (then linked to the guru), else a new one (the
 *   guru's name, a slug unique in the brand, status active). The registry guru has no bio or title fields, so those
 *   stay for staff to write in Publication Setup.
 * - Staff decisions win: an archived editor of the guru (or an archived namesake) stays archived and nothing is made
 *   for that guru in that brand; an editor staff unlinked from a record (org audit pubsetup.editor.unlinked) is not
 *   linked to it again; several same-name unlinked editors (ambiguous) are left for staff.
 * - Only into the organization the registry publication's publisher is linked to: an organization never gets another
 *   publisher's gurus.
 *
 * Writes go through the organization's tenant transaction (row-level security), audited as a staff-made editor
 * (pubsetup.editor.created, pubsetup.editor.guru_linked, pubsetup.editor.linked), and the Brain notes and the brand's
 * websites are refreshed. Idempotent. Never throws.
 */

const NAME_MAX = 120;
/** Safety bounds: editor gurus per publication, gurus per publisher. */
const GURUS_MAX = 200;
const PUBLISHER_GURUS_MAX = 3000;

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
type Change = { editorId: string; guruId: string; created: boolean; matched: boolean; linkedRole: string | null };
type Pass = { changes: Change[]; skipped: SetupEditorsSkip[] };
type BrandEditors = { id: string; name: string; slug: string; ispyGuruId: string | null; deletedAt: Date | null }[];
type Resolved = { editorId: string; created: boolean; matched: boolean } | { skip: SetupEditorsSkip["reason"] };

const isUniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

/** The record, its organization and brand, and the editor gurus of its registry publication (null: nothing to do). */
async function readSource(calendarPublicationId: string) {
  return ispyDb(async (tx) => {
    const record = await tx.calendarPublication.findFirst({ where: { id: calendarPublicationId, deletedAt: null }, select: { id: true, organizationId: true, brandId: true } });
    if (!record) return null;
    const pub = await tx.ispyPublication.findFirst({
      where: { linkedCalendarPublicationId: record.id, deletedAt: null },
      select: { id: true, publisher: { select: { linkedOrganizationId: true, deletedAt: true } } },
    });
    if (!pub || pub.publisher.deletedAt || pub.publisher.linkedOrganizationId !== record.organizationId) return null;
    const links = await tx.ispyGuruPublication.findMany({
      where: { publicationId: pub.id, role: "editor", guru: { isIgnored: false } },
      select: { guru: { select: { id: true, name: true, aliases: true } } },
      orderBy: { guru: { name: "asc" } },
      take: GURUS_MAX,
    });
    return { record, ispyPublicationId: pub.id, gurus: links.map((l) => l.guru) as Guru[] };
  });
}

const brandEditors = (tx: Prisma.TransactionClient, brandId: string): Promise<BrandEditors> =>
  tx.pubEditor.findMany({ where: { brandId }, select: { id: true, name: true, slug: true, ispyGuruId: true, deletedAt: true } });

/**
 * Inside the organization's tenant transaction: the brand's editor for this guru (see the file comment). `editors` and
 * `slugs` are the brand's, kept up to date as editors are made or matched.
 */
async function resolveEditor(
  tx: Prisma.TransactionClient,
  where: { organizationId: string; brandId: string },
  editors: BrandEditors,
  slugs: Set<string>,
  guru: Guru,
  actorId: string | null,
): Promise<Resolved> {
  const own = editors.filter((e) => e.ispyGuruId === guru.id);
  const liveOwn = own.find((e) => !e.deletedAt);
  if (liveOwn) return { editorId: liveOwn.id, created: false, matched: false };
  if (own.length) return { skip: "archived" };
  const names = new Set([guru.name, ...guru.aliases].map(normalizeName).filter(Boolean));
  const nameSlugs = new Set([guru.name, ...guru.aliases].map(slugify).filter(Boolean));
  const same = editors.filter((e) => !e.ispyGuruId && (names.has(normalizeName(e.name)) || nameSlugs.has(e.slug)));
  const live = same.filter((e) => !e.deletedAt);
  if (live.length > 1) return { skip: "ambiguous" };
  if (live.length === 1) {
    const editor = live[0]!;
    await tx.pubEditor.updateMany({ where: { id: editor.id, ispyGuruId: null }, data: { ispyGuruId: guru.id } });
    editor.ispyGuruId = guru.id;
    return { editorId: editor.id, created: false, matched: true };
  }
  // Only an archived namesake: staff archived this person in this brand.
  if (same.length) return { skip: "archived" };
  const name = guru.name.trim().slice(0, NAME_MAX).trim();
  const slug = uniqueSlug(slugify(name) || "editor", slugs);
  slugs.add(slug);
  const made = await tx.pubEditor.create({
    data: { organizationId: where.organizationId, brandId: where.brandId, name, slug, status: "active", ispyGuruId: guru.id, createdById: actorId, updatedById: actorId },
    select: { id: true },
  });
  editors.push({ id: made.id, name, slug, ispyGuruId: guru.id, deletedAt: null });
  return { editorId: made.id, created: true, matched: false };
}

/** One pass for a record: an editor per guru in the record's brand, linked to the record. */
async function applyToRecord(record: { id: string; organizationId: string; brandId: string }, gurus: Guru[], actorId: string | null): Promise<Pass> {
  return withOrgContext(rawPrisma(), record.organizationId, async (tx) => {
    const changes: Change[] = [];
    const skipped: SetupEditorsSkip[] = [];
    const editors = await brandEditors(tx, record.brandId);
    const links = await tx.pubPublicationEditor.findMany({ where: { publicationId: record.id }, select: { editorId: true } });
    const linkedHere = new Set(links.map((l) => l.editorId));
    // Editors staff took off this record: never linked again by this sync.
    const unlinkedByStaff = new Set(
      (await tx.auditLog.findMany({ where: { organizationId: record.organizationId, action: "pubsetup.editor.unlinked", targetId: record.id }, select: { metadata: true } }))
        .map((a) => (a.metadata as { editorId?: string } | null)?.editorId)
        .filter((id): id is string => Boolean(id)),
    );
    const slugs = new Set(editors.map((e) => e.slug));
    const toLink: string[] = [];
    for (const guru of gurus) {
      const r = await resolveEditor(tx, record, editors, slugs, guru, actorId);
      if ("skip" in r) {
        skipped.push({ guruId: guru.id, name: guru.name, reason: r.skip });
        continue;
      }
      const change: Change = { editorId: r.editorId, guruId: guru.id, created: r.created, matched: r.matched, linkedRole: null };
      if (!linkedHere.has(r.editorId)) {
        if (unlinkedByStaff.has(r.editorId)) skipped.push({ guruId: guru.id, name: guru.name, reason: "unlinked_by_staff" });
        else {
          linkedHere.add(r.editorId);
          toLink.push(r.editorId);
          change.linkedRole = "pending";
        }
      }
      if (change.created || change.matched || change.linkedRole) changes.push(change);
    }
    // Lead when it is the record's only editor, else co-editor (modules/pubsetup EDITOR_ROLES).
    const role = links.length === 0 && toLink.length === 1 ? "lead" : "co-editor";
    for (const [i, editorId] of toLink.entries()) {
      await tx.pubPublicationEditor.create({ data: { organizationId: record.organizationId, publicationId: record.id, editorId, role, sortOrder: links.length + i } });
    }
    for (const c of changes) if (c.linkedRole) c.linkedRole = role;
    return { changes, skipped };
  });
}

/** Editors in a brand for gurus that edit no publication with a Setup record: made (or matched), never linked. */
async function applyToBrand(where: { organizationId: string; brandId: string }, gurus: Guru[], actorId: string | null): Promise<Pass> {
  return withOrgContext(rawPrisma(), where.organizationId, async (tx) => {
    const changes: Change[] = [];
    const skipped: SetupEditorsSkip[] = [];
    const editors = await brandEditors(tx, where.brandId);
    const slugs = new Set(editors.map((e) => e.slug));
    for (const guru of gurus) {
      const r = await resolveEditor(tx, where, editors, slugs, guru, actorId);
      if ("skip" in r) skipped.push({ guruId: guru.id, name: guru.name, reason: r.skip });
      else if (r.created || r.matched) changes.push({ editorId: r.editorId, guruId: guru.id, created: r.created, matched: r.matched, linkedRole: null });
    }
    return { changes, skipped };
  });
}

/** A pass, once more after a unique violation (a concurrent save made the same editor or link first). */
async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (isUniqueViolation(error)) return fn();
    throw error;
  }
}

/** Audits a pass on the organization (as a staff-made editor), refreshes Brain notes and websites, and counts it. */
async function finish(
  where: { organizationId: string; brandId: string; calendarPublicationId: string | null; ispyPublicationId: string | null },
  done: Pass,
  actorId: string | null,
  reason: string,
): Promise<SetupEditorsResult> {
  const result: SetupEditorsResult = { created: 0, matched: 0, linked: 0, skipped: done.skipped };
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
    if (c.linkedRole && where.calendarPublicationId) {
      result.linked++;
      await audit("pubsetup.editor.linked", "calendar_publication", where.calendarPublicationId, { editorId: c.editorId, role: c.linkedRole, via, reason, guruId: c.guruId });
    }
  }
  if (!done.changes.length) return result;
  if (where.ispyPublicationId) {
    await appendPlatformAudit({
      actorId,
      action: "ispy.publication.setup_editors_added",
      targetType: "ispy_publication",
      targetId: where.ispyPublicationId,
      metadata: { reason, organizationId: where.organizationId, calendarPublicationId: where.calendarPublicationId, created: result.created, matched: result.matched, linked: result.linked },
    }).catch((error: unknown) => console.error("[setup-editors] platform audit failed", error));
  }
  try {
    const [{ refreshEditor, refreshPublication }, { notifyBrandSites }] = await Promise.all([import("../pubsetup/teach"), import("../websites/api")]);
    const scope = { organizationId: where.organizationId, brandId: where.brandId, actorId };
    for (const editorId of new Set(done.changes.map((c) => c.editorId))) await refreshEditor({ ...scope, editorId });
    if (where.calendarPublicationId) await refreshPublication({ ...scope, publicationId: where.calendarPublicationId });
    await notifyBrandSites(where.organizationId, where.brandId);
  } catch (error) {
    console.error("[setup-editors] refresh failed", where.calendarPublicationId ?? where.brandId, error);
  }
  return result;
}

/**
 * The editor gurus of the registry publication linked to this Publication Setup record become editors of the record
 * (see the file comment). Idempotent; never removes anything; never throws.
 */
export async function ensureSetupEditorsForRecord(calendarPublicationId: string, actorId: string | null, reason: string): Promise<SetupEditorsResult> {
  try {
    const source = await readSource(calendarPublicationId);
    if (!source || !source.gurus.length) return empty();
    const { record } = source;
    const done = await withRetry(() => applyToRecord(record, source.gurus, actorId));
    return await finish({ organizationId: record.organizationId, brandId: record.brandId, calendarPublicationId: record.id, ispyPublicationId: source.ispyPublicationId }, done, actorId, reason);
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
 * Every editor guru of the organization's linked publisher gets a Setup editor in the organization (see the file
 * comment); contributor-only gurus are counted, never made. `onlyGuruIds` limits it to those gurus (a guru save).
 * Idempotent; never throws.
 */
export async function ensureSetupEditorsForOrganization(organizationId: string, actorId: string | null, reason: string, options: { onlyGuruIds?: readonly string[] } = {}): Promise<OrganizationEditorsResult> {
  const total = emptyOrganizationEditors();
  try {
    const plan = await ispyDb(async (tx) => {
      const publisher = await tx.ispyPublisher.findFirst({ where: { linkedOrganizationId: organizationId, deletedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } });
      if (!publisher) return null;
      const org = await tx.organization.findFirst({ where: { id: organizationId, deletedAt: null }, select: { brands: { select: { id: true, name: true, createdAt: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] } } });
      if (!org?.brands.length) return null;
      const records = await tx.calendarPublication.findMany({ where: { organizationId, deletedAt: null }, select: { id: true } });
      const pubs = await tx.ispyPublication.findMany({
        where: { publisherId: publisher.id, deletedAt: null },
        select: { id: true, linkedCalendarPublicationId: true, linkedBrandId: true, brand: { select: { linkedBrandId: true, deletedAt: true } } },
      });
      const pubIds = pubs.map((p) => p.id);
      const gurus = await tx.ispyGuru.findMany({
        where: {
          isIgnored: false,
          ...(options.onlyGuruIds ? { id: { in: [...options.onlyGuruIds] } } : {}),
          OR: [{ publisherId: publisher.id }, { publications: { some: { role: "editor", publicationId: { in: pubIds } } } }],
        },
        select: { id: true, name: true, aliases: true, publisherId: true, publications: { where: { publication: { deletedAt: null } }, select: { publicationId: true, role: true } } },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        take: PUBLISHER_GURUS_MAX,
      });
      return { publisher, brands: org.brands, records: new Set(records.map((r) => r.id)), pubs, gurus };
    });
    if (!plan) return total;
    const pubById = new Map(plan.pubs.map((p) => [p.id, p]));
    const brandIds = new Set(plan.brands.map((b) => b.id));
    const publisherKey = normalizeName(plan.publisher.name);
    const fallbackBrand = (plan.brands.find((b) => normalizeName(b.name) === publisherKey) ?? plan.brands[0]!).id;
    const recordsToRun = new Set<string>();
    const byBrand = new Map<string, Guru[]>();
    for (const g of plan.gurus) {
      const edits = g.publications.filter((l) => l.role === "editor" && pubById.has(l.publicationId)).map((l) => pubById.get(l.publicationId)!);
      // An editor: edits one of the publisher's publications, or is the publisher's own guru with no links at all.
      const editor = edits.length > 0 || (g.publisherId === plan.publisher.id && g.publications.length === 0);
      if (!editor) {
        if (g.publisherId === plan.publisher.id && isContributorOnly(g.publications.map((l) => l.role))) total.contributors++;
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
    for (const id of recordsToRun) addSetupEditors(total, await ensureSetupEditorsForRecord(id, actorId, reason));
    for (const [brandId, gurus] of byBrand) {
      try {
        const done = await withRetry(() => applyToBrand({ organizationId, brandId }, gurus, actorId));
        addSetupEditors(total, await finish({ organizationId, brandId, calendarPublicationId: null, ispyPublicationId: null }, done, actorId, reason));
      } catch (error) {
        console.error("[setup-editors] brand failed", brandId, error);
      }
    }
    return total;
  } catch (error) {
    console.error("[setup-editors] organization failed", organizationId, error);
    return total;
  }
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
