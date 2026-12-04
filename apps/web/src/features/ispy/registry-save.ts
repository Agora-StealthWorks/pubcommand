import { appendOrgAudit, appendPlatformAudit } from "@pubcommand/db";
import { LIST_CATEGORIES, canonListName, isOneOf } from "../../../../../modules/ispy/index";
import { clearRegistryCache, normalizeName, normalizePubCode, refreshPromoTypes } from "../promo-model/registry-links";
import { scheduleRecordNotes } from "../publications/brain-notes";
import { ispyDb } from "./db";
import { syncListsToAssignments } from "./merge";
import { pushRegistryToSetup, refreshRecord, setupRecordNotice, type SyncWarning } from "./setup-sync";
import { ensureIspyBrand, ensurePublisherForOrg, markCopiesStale, placeListUnder } from "./structure";
import { parseTypeInput } from "../publication-types/core";
import { loadPublicationTypes } from "../publication-types/store";

/**
 * Saving a registry publication (create or update): the one code path behind Manage's publication form
 * (registry-actions.ts savePublicationAction) and the directories' quick add (features/publications/quick-add.ts),
 * so both keep the same rules: the Publication Setup record link, its brand, the per-publisher pub code uniqueness,
 * a renamed publication keeping its old name as an alias, lists, mail and promos following it, the Publication Setup
 * sync, the audit, the registry cache and the Brain notes.
 */

export type PublicationSaveInput = {
  id: string | null;
  name: string;
  /** A Publication Setup record to link (gives the publisher and brand). */
  recordId: string | null;
  publisherId: string | null;
  brandId: string | null;
  aliases: string[];
  /** undefined: leave as is (update) / none (create). null: clear. */
  code?: string | null;
  /** A publication type key (publication_types.key), checked against the list. */
  funnel?: string | null;
  /** Extra audit metadata (e.g. { via: "quick_add" }). */
  via?: string;
};

/** `notices`: what the save did besides the publication (e.g. "Added to the organization's Publication Setup and wiki."). */
export type PublicationSaveResult = { ok: true; id: string; warnings: SyncWarning[]; notices: string[] } | { ok: false; error: string };

export async function saveRegistryPublication(input: PublicationSaveInput, actorId: string): Promise<PublicationSaveResult> {
  const { id, name, recordId } = input;
  let publisherId = input.publisherId;
  if (!name) return { ok: false, error: "Give the publication a name." };
  let link: { linkedCalendarPublicationId: string | null; linkedBrandId: string | null; linkedOrganizationId: string | null } = { linkedCalendarPublicationId: null, linkedBrandId: null, linkedOrganizationId: null };
  if (recordId) {
    const record = await ispyDb((tx) => tx.calendarPublication.findUnique({ where: { id: recordId }, select: { brandId: true, organizationId: true, name: true } }));
    if (!record) return { ok: false, error: "That Publication Setup record no longer exists." };
    const taken = await ispyDb((tx) => tx.ispyPublication.findFirst({ where: { linkedCalendarPublicationId: recordId, deletedAt: null, ...(id ? { NOT: { id } } : {}) }, select: { name: true } }));
    if (taken) return { ok: false, error: `${record.name} is already the publication ${taken.name}. Use Merge to make them one.` };
    // A removed publication may still hold the record (so set-up does not bring it back): release it.
    await ispyDb((tx) => tx.ispyPublication.updateMany({ where: { linkedCalendarPublicationId: recordId, deletedAt: { not: null } }, data: { linkedCalendarPublicationId: null } }));
    link = { linkedCalendarPublicationId: recordId, linkedBrandId: record.brandId, linkedOrganizationId: record.organizationId };
    publisherId = await ispyDb((tx) => ensurePublisherForOrg(tx, record.organizationId));
  }
  if (!publisherId) return { ok: false, error: "Pick its Publication Setup record (or add it under a publisher)." };
  // No live-publisher check here: Manage may still edit a publication whose publisher was removed (quick add checks).
  const owner = publisherId;
  // Its brand: the record's brand when it has a record, else the brand picked (one of the publisher's).
  let brandId = input.brandId;
  if (link.linkedBrandId) brandId = await ispyDb((tx) => ensureIspyBrand(tx, owner, link.linkedBrandId!));
  else if (brandId && !(await ispyDb((tx) => tx.ispyBrand.findFirst({ where: { id: brandId!, publisherId: owner, deletedAt: null }, select: { id: true } })))) brandId = null;
  // Pub code (upper case, unique per publisher) and funnel: promos linked to the publication read both from here.
  const code = input.code === undefined ? undefined : normalizePubCode(input.code ?? "") || null;
  // The publication type: a key (or label) from Console → Admin Settings → Publication types. Its current type stays
  // valid even when archived; anything else not on the list is refused.
  let funnel: string | null | undefined = undefined;
  let typeChanged = false;
  if (input.funnel !== undefined) {
    const current = id ? (await ispyDb((tx) => tx.ispyPublication.findUnique({ where: { id }, select: { funnel: true } })))?.funnel ?? null : null;
    const parsed = parseTypeInput(await loadPublicationTypes(), input.funnel ?? "", current);
    if ("error" in parsed) return { ok: false, error: parsed.error };
    funnel = parsed.key;
    typeChanged = !id || funnel !== current;
  }
  if (code) {
    const clash = await ispyDb((tx) => tx.ispyPublication.findFirst({ where: { publisherId: owner, code, deletedAt: null, ...(id ? { NOT: { id } } : {}) }, select: { name: true } }));
    if (clash) return { ok: false, error: `${clash.name} already has the pub code ${code} under this publisher.` };
  }
  // A renamed publication keeps its old name as an alias, so promo text naming it still matches.
  const before = id ? await ispyDb((tx) => tx.ispyPublication.findUnique({ where: { id }, select: { name: true } })) : null;
  let aliases = input.aliases;
  if (before && normalizeName(before.name) !== normalizeName(name) && !aliases.some((a) => normalizeName(a) === normalizeName(before.name))) aliases = [...aliases, before.name];
  const data = { name, aliases, publisherId: owner, brandId, ...link, ...(code !== undefined ? { code } : {}), ...(funnel !== undefined ? { funnel } : {}) };
  const row = await ispyDb(async (tx) => {
    const saved = id ? await tx.ispyPublication.update({ where: { id }, data, select: { id: true } }) : await tx.ispyPublication.create({ data, select: { id: true } });
    // Its lists take its record; lists, mail, inboxes and rules follow it to its publisher.
    for (const l of await tx.ispyList.findMany({ where: { publicationId: saved.id, deletedAt: null }, select: { id: true } })) await placeListUnder(tx, l.id, saved.id);
    await markCopiesStale(tx, { publicationId: saved.id });
    const move = { publisherId: owner };
    await tx.ispyInbox.updateMany({ where: { publicationId: saved.id }, data: move });
    await tx.ispyRoutingRule.updateMany({ where: { publicationId: saved.id }, data: move });
    await tx.ispyEmail.updateMany({ where: { publicationId: saved.id }, data: move });
    // Promos linked to it: its publisher comes with it, and their front-end/back-end follows its funnel.
    // draft-promos: registry upkeep: a draft promo's links must follow the registry change too
    const moved = await tx.promo.findMany({ where: { publicationRefId: saved.id, NOT: { publisherRefId: owner } }, select: { id: true, organizationId: true } });
    await tx.promo.updateMany({ where: { publicationRefId: saved.id }, data: { publisherRefId: owner } });
    // draft-promos: registry upkeep: a draft promo's links must follow the registry change too
    const linked = await tx.promo.findMany({ where: { publicationRefId: saved.id }, select: { id: true } });
    await refreshPromoTypes(tx, linked.map((p) => p.id), actorId);
    return { ...saved, moved };
  }, { timeout: 120_000 });
  clearRegistryCache();
  scheduleRecordNotes("ispy_publication", row.id);
  await appendPlatformAudit({
    actorId,
    action: id ? "ispy.publication.updated" : "ispy.publication.created",
    targetType: "ispy_publication",
    targetId: row.id,
    metadata: { recordId, code: code ?? null, funnel: funnel ?? null, promosMoved: row.moved.length, ...(input.via ? { via: input.via } : {}) },
  });
  // Promos whose publisher changed with their publication: audited on each promo's organization.
  for (const p of row.moved) {
    await appendOrgAudit(p.organizationId, { actorId, action: "promo.registry_linked", targetType: "promo", targetId: p.id, metadata: { publisherId: owner, publicationId: row.id, reason: "publication_moved" } }).catch(() => undefined);
  }
  // Its Publication Setup record caches the name and code: they follow (a clashing code is left, with a warning), and
  // the Brain and the brand's websites are refreshed. A failure says so; the nightly job repairs it.
  const synced = await pushRegistryToSetup(row.id, actorId);
  // Publication Setup shows the type (its Pub type) but keeps no copy: a changed type re-teaches its Brain note and
  // refreshes its brand's websites (free / paid), which the push only does when the record itself changed.
  if (typeChanged && synced.pair && !Object.keys(synced.pair.setup).length) {
    await refreshRecord(synced.pair.organizationId, synced.pair.brandId, synced.pair.calendarPublicationId, actorId);
  }
  await syncListsToAssignments().catch(() => undefined);
  const notice = setupRecordNotice(synced.setupRecord);
  return { ok: true, id: row.id, warnings: synced.warnings, notices: notice ? [notice] : [] };
}

export type ListSaveInput = {
  /** null: a new list. */
  id: string | null;
  publicationId: string | null;
  name: string;
  /** EDITORIAL (its own issues) or DEDICATED (sponsored sends): which of its record's codes it carries. */
  kind: "EDITORIAL" | "DEDICATED";
  category: string;
  synonyms: string[];
  /** Extra audit metadata (e.g. "ai_agent"). */
  via?: string;
};

export type ListSaveResult = { ok: true; id: string } | { ok: false; error: string };

/**
 * Saving a registry list (create or update) under its publication: the one code path behind Manage's list form
 * (registry-actions.ts saveListAction) and the organization agents' list tools (features/agents/org-registry-tools.ts).
 * A new list is refused when a live list of the same publication already has that name or synonym (canonListName:
 * case, punctuation, "&"/"and" and a leading "the" ignored), so typed text never makes a duplicate. The list takes its
 * publication's publisher, record and codes (placeListUnder), is audited on the platform, its Brain notes follow and
 * the Editorial list mappings are refreshed.
 */
export async function saveRegistryList(input: ListSaveInput, actorId: string): Promise<ListSaveResult> {
  const { id, publicationId, kind, category } = input;
  const name = input.name.trim().slice(0, 200);
  if (!publicationId || !name) return { ok: false, error: "A list needs a publication and a name." };
  if (!isOneOf(LIST_CATEGORIES, category)) return { ok: false, error: "Pick a list type." };
  const pub = await ispyDb((tx) => tx.ispyPublication.findUnique({ where: { id: publicationId }, select: { publisherId: true } }));
  if (!pub) return { ok: false, error: "That publication no longer exists." };
  const synonyms = [...new Set(input.synonyms.map((s) => s.trim().slice(0, 200)).filter(Boolean))].slice(0, 100);
  if (!id) {
    const wanted = new Set([name, ...synonyms].map(canonListName).filter(Boolean));
    const lists = await ispyDb((tx) => tx.ispyList.findMany({ where: { publicationId, deletedAt: null }, select: { name: true, synonyms: true } }));
    const hit = lists.find((l) => [l.name, ...l.synonyms].some((n) => wanted.has(canonListName(n))));
    if (hit) return { ok: false, error: `The list ${hit.name} already exists under this publication. Open it instead of adding another.` };
  }
  const data = { publicationId, publisherId: pub.publisherId, name, kind, category, synonyms };
  const row = await ispyDb(async (tx) => {
    const saved = id ? await tx.ispyList.update({ where: { id }, data, select: { id: true } }) : await tx.ispyList.create({ data, select: { id: true } });
    await placeListUnder(tx, saved.id, publicationId);
    return saved;
  });
  scheduleRecordNotes("ispy_list", row.id);
  await appendPlatformAudit({ actorId, action: id ? "ispy.list.updated" : "ispy.list.created", targetType: "ispy_list", targetId: row.id, metadata: { kind, category, ...(input.via ? { via: input.via } : {}) } });
  await syncListsToAssignments().catch(() => undefined);
  return { ok: true, id: row.id };
}
