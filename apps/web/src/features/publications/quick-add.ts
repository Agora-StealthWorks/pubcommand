import { appendPlatformAudit, type Prisma } from "@pubcommand/db";
import { FEEDS, PUBLISHER_TYPES, isOneOf } from "../../../../../modules/ispy/index";
import { ispyDb } from "../ispy/db";
import { saveRegistryPublication } from "../ispy/registry-save";
import { warningText } from "../ispy/setup-sync";
import { ensureSetupEditorsForGuru } from "../ispy/setup-editors";
import { clearRegistryCache, normalizeName, recheckReviewsNamed } from "../promo-model/registry-links";
import { scheduleRecordNotes } from "./brain-notes";
import { isContributorOnly } from "./guru-roles";
import { linkOrganizationToPublisher } from "./link";
import { ensureOrgBrandForRegistryBrand } from "./org-brand";
import { recordPath } from "./urls";
import { parseTypeInput } from "../publication-types/core";
import { loadPublicationTypes } from "../publication-types/store";

/**
 * Quick add (console → Publications → a directory → "+ Add …"): a new publisher, brand, publication or guru with only
 * the essential fields, without going into Manage. Each one:
 *
 * - is refused when a record with the same name or alias already exists (registry-core normalizeName: case, a leading
 *   "the", punctuation and "&"/"and" ignored), and the caller shows "Already exists" with a link to it (AGENTS.md "One
 *   record per real thing": never a duplicate);
 * - saves through the same code as Manage (a publication through saveRegistryPublication: per-publisher pub code
 *   uniqueness and the Publication Setup sync; a publisher with an organization through Link to publisher);
 * - is audited on the platform (`via: "quick_add"`), clears the registry cache and schedules the record's Brain notes.
 *
 * Duplicate scope: publishers across every feed; brands and publications within their publisher; gurus within their
 * feed (removed gurus included: restore one instead of adding it again).
 */

export type RecordKind = "publisher" | "brand" | "publication" | "guru";

export type Existing = { kind: RecordKind; id: string; name: string; href: string; removed?: boolean };

export type QuickAddResult = { ok: true; id: string; href: string; notice: string } | { ok: false; error: string } | { ok: false; exists: Existing };

const VIA = { via: "quick_add" } as const;

/** Does `name` match the record's name or one of its aliases (normalized)? */
export function sameName(name: string, record: { name: string; aliases: string[] }): boolean {
  const key = normalizeName(name);
  return Boolean(key) && [record.name, ...record.aliases].some((n) => normalizeName(n) === key);
}

/** The first record of `rows` whose name or alias is `name`. */
function firstMatch<T extends { id: string; name: string; aliases: string[] }>(rows: readonly T[], name: string): T | undefined {
  return rows.find((r) => sameName(name, r));
}

async function audit(actorId: string, action: string, targetType: string, targetId: string, metadata: Prisma.InputJsonValue) {
  scheduleRecordNotes(targetType, targetId);
  await appendPlatformAudit({ actorId, action, targetType, targetId, metadata });
}

/** An existing record with this name or alias, in the kind's duplicate scope. */
export async function findExisting(kind: RecordKind, name: string, scope: { publisherId?: string | null; feed?: string | null } = {}): Promise<Existing | null> {
  return ispyDb(async (tx) => {
    if (kind === "publisher") {
      const hit = firstMatch(await tx.ispyPublisher.findMany({ where: { deletedAt: null }, select: { id: true, name: true, aliases: true } }), name);
      return hit ? { kind, id: hit.id, name: hit.name, href: recordPath.publisher(hit.id) } : null;
    }
    if (kind === "brand") {
      if (!scope.publisherId) return null;
      const hit = firstMatch(await tx.ispyBrand.findMany({ where: { publisherId: scope.publisherId, deletedAt: null }, select: { id: true, name: true, aliases: true } }), name);
      return hit ? { kind, id: hit.id, name: hit.name, href: recordPath.brand(hit.id) } : null;
    }
    if (kind === "publication") {
      if (!scope.publisherId) return null;
      const hit = firstMatch(await tx.ispyPublication.findMany({ where: { publisherId: scope.publisherId, deletedAt: null }, select: { id: true, name: true, aliases: true } }), name);
      return hit ? { kind, id: hit.id, name: hit.name, href: recordPath.publication(hit.id) } : null;
    }
    const hit = firstMatch(await tx.ispyGuru.findMany({ where: scope.feed ? { feed: scope.feed } : {}, select: { id: true, name: true, aliases: true, isIgnored: true } }), name);
    return hit ? { kind, id: hit.id, name: hit.name, href: recordPath.guru(hit.id), ...(hit.isIgnored ? { removed: true } : {}) } : null;
  });
}

const KIND_LABEL: Record<RecordKind, string> = { publisher: "publisher", brand: "brand", publication: "publication", guru: "guru" };

/**
 * Manage's create forms (no id): the same duplicate check as Quick add, over the new record's name and aliases. Returns
 * an error naming the existing record, or null when none matches. Edits of an existing record do not call this.
 */
export async function duplicateError(kind: RecordKind, names: readonly string[], scope: { publisherId?: string | null; feed?: string | null } = {}): Promise<string | null> {
  for (const name of [...new Set(names.map((n) => n.trim()).filter(Boolean))]) {
    const hit = await findExisting(kind, name, scope);
    if (hit) {
      const same = normalizeName(hit.name) === normalizeName(name) ? "" : ` (also called ${name})`;
      return `The ${KIND_LABEL[kind]} ${hit.name}${same} already exists${hit.removed ? ", removed: restore it" : ""}. Open it instead of adding another.`;
    }
  }
  return null;
}

export async function quickAddPublisher(input: { name: string; type: string; feed: string; organizationId: string | null }, actorId: string): Promise<QuickAddResult> {
  const name = input.name.trim().slice(0, 200);
  if (!name) return { ok: false, error: "Give the publisher a name." };
  if (!isOneOf(FEEDS, input.feed)) return { ok: false, error: "Pick a feed." };
  if (!isOneOf(PUBLISHER_TYPES, input.type)) return { ok: false, error: "Pick a publisher type." };
  const type = input.type;
  if (input.organizationId && (type === "GROUP" || type === "AFFILIATE")) return { ok: false, error: "A publisher linked to an organization cannot be a group or an affiliate." };
  const exists = await findExisting("publisher", name);
  if (exists) return { ok: false, exists };
  if (input.organizationId) {
    const orgId = input.organizationId;
    const [org, taken] = await ispyDb((tx) =>
      Promise.all([
        tx.organization.findFirst({ where: { id: orgId, deletedAt: null }, select: { name: true } }),
        tx.ispyPublisher.findFirst({ where: { linkedOrganizationId: orgId, deletedAt: null, type: { notIn: ["AFFILIATE", "GROUP"] } }, select: { id: true, name: true } }),
      ]),
    );
    if (!org) return { ok: false, error: "That organization no longer exists." };
    if (taken) return { ok: false, error: `${org.name} is already linked to the publisher ${taken.name}. Open it, or unlink it first (Organizations → ${org.name} → Publisher).` };
  }
  const made = await ispyDb((tx) => tx.ispyPublisher.create({ data: { name, type, feed: input.feed, isConfirmed: true }, select: { id: true } }));
  clearRegistryCache();
  await audit(actorId, "ispy.publisher.created", "ispy_publisher", made.id, { type, feed: input.feed, linked: Boolean(input.organizationId), ...VIA });
  let notice = `${name} added.`;
  if (input.organizationId) {
    // Link to publisher: brings the organization's brands and Publication Setup records in (audited there).
    const linked = await linkOrganizationToPublisher({ organizationId: input.organizationId, publisherId: made.id, actorId });
    notice = linked.ok ? `${name} added and linked to its organization (${linked.brands} brand${linked.brands === 1 ? "" : "s"}, ${linked.publications.created + linked.publications.linked} publication${linked.publications.created + linked.publications.linked === 1 ? "" : "s"}).` : `${name} added. Linking its organization failed: ${linked.error}`;
  }
  // Unlinked promo fields that name it link now (after the response; never fails the save).
  recheckReviewsNamed([name], actorId, "quick_add");
  return { ok: true, id: made.id, href: recordPath.publisher(made.id), notice };
}

export async function quickAddBrand(input: { name: string; publisherId: string | null }, actorId: string): Promise<QuickAddResult> {
  const name = input.name.trim().slice(0, 200);
  if (!name) return { ok: false, error: "Give the brand a name." };
  if (!input.publisherId) return { ok: false, error: "Pick the brand's publisher." };
  const publisherId = input.publisherId;
  const publisher = await ispyDb((tx) => tx.ispyPublisher.findFirst({ where: { id: publisherId, deletedAt: null }, select: { id: true } }));
  if (!publisher) return { ok: false, error: "That publisher no longer exists." };
  const exists = await findExisting("brand", name, { publisherId });
  if (exists) return { ok: false, exists };
  const made = await ispyDb((tx) => tx.ispyBrand.create({ data: { name, publisherId, aliases: [] }, select: { id: true } }));
  clearRegistryCache();
  await audit(actorId, "ispy.brand.created", "ispy_brand", made.id, { linked: false, ...VIA });
  // Unlinked promo fields that name the brand link to its publisher now (after the response; never fails the save).
  recheckReviewsNamed([name], actorId, "quick_add");
  // A brand of a publisher linked to an organization is a brand of that organization too.
  const org = await ensureOrgBrandForRegistryBrand(made.id, actorId).catch((error: unknown) => {
    console.error("[publications] quick add brand → organization failed", error);
    return null;
  });
  const notice = org?.status === "created" ? `${name} added, and added to its organization's brands.` : org?.status === "linked" ? `${name} added and linked to its organization's brand.` : `${name} added.`;
  const id = org && org.status !== "skipped" ? org.registryId : made.id;
  return { ok: true, id, href: recordPath.brand(id), notice };
}

/** Gurus who count as gurus (editors): not removed and not contributor-only. Used by the editor pickers. */
export async function editorOptions(): Promise<{ id: string; name: string; publisherId: string | null }[]> {
  const rows = await ispyDb((tx) =>
    tx.ispyGuru.findMany({
      where: { isIgnored: false },
      orderBy: { name: "asc" },
      take: 3000,
      select: { id: true, name: true, publisherId: true, publications: { where: { publication: { deletedAt: null } }, select: { role: true } } },
    }),
  );
  return rows.filter((g) => !isContributorOnly(g.publications.map((p) => p.role))).map(({ id, name, publisherId }) => ({ id, name, publisherId }));
}

/** Link a guru as a publication's editor (a person's choice: source staff). The guru takes the publisher when it has none. */
async function linkEditor(actorId: string, guruId: string, publicationId: string, publisherId: string): Promise<string | null> {
  const guru = await ispyDb((tx) => tx.ispyGuru.findUnique({ where: { id: guruId }, select: { name: true, isIgnored: true, publisherId: true, publisher: { select: { name: true, deletedAt: true } } } }));
  if (!guru || guru.isIgnored) return "That guru no longer exists.";
  if (guru.publisherId && guru.publisher && !guru.publisher.deletedAt && guru.publisherId !== publisherId) return `${guru.name} belongs to ${guru.publisher.name} (one publisher per guru): not linked.`;
  await ispyDb(async (tx) => {
    await tx.ispyGuruPublication.upsert({ where: { guruId_publicationId: { guruId, publicationId } }, create: { guruId, publicationId, role: "editor", source: "staff" }, update: { role: "editor", source: "staff" } });
    if (!guru.publisherId || guru.publisherId !== publisherId) await tx.ispyGuru.update({ where: { id: guruId }, data: { publisherId, publisherSource: "staff" } });
  });
  await audit(actorId, "ispy.guru.linked", "ispy_guru", guruId, { publicationId, role: "editor", ...VIA });
  // The guru is a Publication Setup editor of the publisher's organization (linked to the record when it has one).
  await ensureSetupEditorsForGuru(guruId, actorId, "guru_made_editor");
  return null;
}

export async function quickAddPublication(
  input: { name: string; publisherId: string | null; brandId: string | null; code: string; funnel: string; editorGuruId: string | null },
  actorId: string,
): Promise<QuickAddResult> {
  const name = input.name.trim().slice(0, 200);
  if (!name) return { ok: false, error: "Give the publication a name." };
  if (!input.publisherId) return { ok: false, error: "Pick the publication's publisher." };
  const publisherId = input.publisherId;
  if (!(await ispyDb((tx) => tx.ispyPublisher.findFirst({ where: { id: publisherId, deletedAt: null }, select: { id: true } })))) return { ok: false, error: "That publisher no longer exists." };
  const exists = await findExisting("publication", name, { publisherId });
  if (exists) return { ok: false, exists };
  if (input.brandId) {
    const brandId = input.brandId;
    const brand = await ispyDb((tx) => tx.ispyBrand.findFirst({ where: { id: brandId, deletedAt: null }, select: { publisherId: true } }));
    if (!brand || brand.publisherId !== publisherId) return { ok: false, error: "That brand is not one of this publisher's brands." };
  }
  // The publication type: a live key from Console → Admin Settings → Publication types.
  const parsedType = parseTypeInput(await loadPublicationTypes(), input.funnel);
  if ("error" in parsedType) return { ok: false, error: parsedType.error };
  const funnel = parsedType.key;
  const saved = await saveRegistryPublication(
    { id: null, name, recordId: null, publisherId, brandId: input.brandId, aliases: [], code: input.code.trim() || null, funnel, via: VIA.via },
    actorId,
  );
  if (!saved.ok) return saved;
  const notes = [...saved.notices, ...warningText(saved.warnings)];
  if (input.editorGuruId) {
    const problem = await linkEditor(actorId, input.editorGuruId, saved.id, publisherId);
    if (problem) notes.push(problem);
  }
  return { ok: true, id: saved.id, href: recordPath.publication(saved.id), notice: [`${name} added.`, ...notes].join(" ") };
}

export async function quickAddGuru(input: { name: string; publisherId: string | null; editorOf: string[] }, actorId: string): Promise<QuickAddResult> {
  const name = input.name.trim().slice(0, 120);
  if (!name) return { ok: false, error: "Give the guru a name." };
  if (!input.publisherId) return { ok: false, error: "Pick the guru's publisher (one publisher per guru)." };
  const publisherId = input.publisherId;
  const publisher = await ispyDb((tx) => tx.ispyPublisher.findFirst({ where: { id: publisherId, deletedAt: null }, select: { feed: true } }));
  if (!publisher) return { ok: false, error: "That publisher no longer exists." };
  const exists = await findExisting("guru", name, { feed: publisher.feed });
  if (exists) return { ok: false, exists };
  const wanted = [...new Set(input.editorOf)].slice(0, 50);
  const pubs = wanted.length ? await ispyDb((tx) => tx.ispyPublication.findMany({ where: { id: { in: wanted }, deletedAt: null }, select: { id: true, publisherId: true } })) : [];
  if (pubs.length !== wanted.length) return { ok: false, error: "One of those publications no longer exists." };
  if (pubs.some((p) => p.publisherId !== publisherId)) return { ok: false, error: "A guru edits only its own publisher's publications: pick publications of that publisher." };
  const made = await ispyDb(async (tx) => {
    const guru = await tx.ispyGuru.create({ data: { name, feed: publisher.feed, publisherId, publisherSource: "staff" }, select: { id: true } });
    if (pubs.length) await tx.ispyGuruPublication.createMany({ data: pubs.map((p) => ({ guruId: guru.id, publicationId: p.id, role: "editor", source: "staff" })) });
    return guru;
  });
  clearRegistryCache();
  await audit(actorId, "ispy.guru.created", "ispy_guru", made.id, { publisherId, publisherSource: "staff", editorOf: pubs.length, ...VIA });
  for (const p of pubs) {
    await appendPlatformAudit({ actorId, action: "ispy.guru.linked", targetType: "ispy_guru", targetId: made.id, metadata: { publicationId: p.id, role: "editor", ...VIA } });
    scheduleRecordNotes("ispy_publication", p.id);
  }
  // An editor guru of an organization's publisher is a Publication Setup editor there (linked to recorded publications).
  await ensureSetupEditorsForGuru(made.id, actorId, "guru_created");
  return { ok: true, id: made.id, href: recordPath.guru(made.id), notice: `${name} added${pubs.length ? `, editor of ${pubs.length} publication${pubs.length === 1 ? "" : "s"}` : ""}.` };
}
