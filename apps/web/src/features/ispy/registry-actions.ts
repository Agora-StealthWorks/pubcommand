"use server";

import { appendOrgAudit, appendPlatformAudit } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { FEEDS, LIST_CATEGORIES, PUBLISHER_TYPES, isOneOf } from "../../../../../modules/ispy/index";
import { requireIspyStaff } from "./console-auth";
import { backPath, list, optional, text, uuidOrNull } from "./console-form";
import { ispyDb } from "./db";
import { clearRegistryCache, normalizeName, normalizePubCode, refreshPromoTypes } from "../promo-model/registry-links";
import { refreshPublication } from "../pubsetup/teach";
import { pushRegistryToSetup } from "./setup-sync";
import { syncRegistryNotes } from "./registry-note";
import { scheduleRecordNotes } from "../publications/brain-notes";
import { foldPublisherIntoBrand, makeListOf, syncListsToAssignments } from "./merge";
import { addPublicationToSetup } from "./setup-record";
import { ensureIspyBrand, ensurePublisherForOrg, markCopiesStale, placeListUnder } from "./structure";

/**
 * Admin → iSpy → Publications, the simple way: Group → Publisher (a PubCommand organization) →
 * Publication (one of its brands) → Lists (its Publication Setup records, editorial or dedicated).
 * Every action re-checks platform.ispy.manage and is audited.
 */

function go(path: string, flash: { error?: string; notice?: string }): never {
  // A saved change on the registry pages refreshes the Master Brain's map of it right after.
  if (flash.notice) after(() => syncRegistryNotes().then(() => undefined, (error: unknown) => console.error("[ispy] registry note failed", error)));
  const [base, query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  params.delete("error");
  params.delete("notice");
  if (flash.error) params.set("error", flash.error);
  if (flash.notice) params.set("notice", flash.notice);
  const search = params.toString();
  redirect(search ? `${base}?${search}` : base!);
}

const audit = (actorId: string, action: string, targetType: string, targetId: string, metadata?: Record<string, string | number | boolean | null>) => {
  scheduleRecordNotes(targetType, targetId); // The record's Brain note (and its relations') follow every audited change.
  return appendPlatformAudit({ actorId, action, targetType, targetId, ...(metadata ? { metadata } : {}) });
};

export async function saveGroupAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications");
  const id = uuidOrNull(formData.get("id"));
  const name = text(formData, "name", 200);
  const feed = text(formData, "feed");
  if (!name) go(back, { error: "Give the group a name." });
  if (!isOneOf(FEEDS, feed)) go(back, { error: "Pick a feed." });
  const row = id
    ? await ispyDb((tx) => tx.ispyPublisher.update({ where: { id }, data: { name, feed }, select: { id: true } }))
    : await ispyDb((tx) => tx.ispyPublisher.create({ data: { name, feed, type: "GROUP", isConfirmed: true }, select: { id: true } }));
  await audit(staff.userId, id ? "ispy.publisher.updated" : "ispy.publisher.created", "ispy_publisher", row.id, { type: "GROUP" });
  go(back, { notice: `${name} saved.` });
}

export async function savePublisherAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications");
  const id = uuidOrNull(formData.get("id"));
  const name = text(formData, "name", 200);
  const feed = text(formData, "feed");
  const type = text(formData, "type");
  if (!name) go(back, { error: "Give the publisher a name." });
  if (!isOneOf(FEEDS, feed)) go(back, { error: "Pick a feed." });
  if (!isOneOf(PUBLISHER_TYPES, type) || type === "GROUP") go(back, { error: "Pick a publisher type." });
  const parentId = uuidOrNull(formData.get("parentId"));
  const linkedOrganizationId = uuidOrNull(formData.get("organizationId"));
  if (linkedOrganizationId) {
    const taken = await ispyDb((tx) => tx.ispyPublisher.findFirst({ where: { linkedOrganizationId, deletedAt: null, type: { notIn: ["AFFILIATE", "GROUP"] }, ...(id ? { NOT: { id } } : {}) }, select: { name: true } }));
    // Usually the publisher here is the parent of that one (The Oxford Group ← Oxford Club): point to the right tool.
    if (taken) go(back, { error: `That organization is already linked to the publisher ${taken.name}. If ${taken.name} belongs under ${name}, open ${taken.name}'s Settings and use "Make it a brand of…" ${name}: it becomes a brand here and brings the organization link with it. If they are the same publisher, use Merge.` });
  }
  const data = {
    name,
    feed,
    // The type is what staff pick: linking an organization does not change it.
    type,
    parentId,
    linkedOrganizationId,
    domains: list(formData, "domains", { lower: true }).map((d) => d.replace(/^@/, "")),
    fromAddresses: list(formData, "fromAddresses", { lower: true }),
    website: optional(formData, "website", 300),
    isConfirmed: true,
  };
  const row = id
    ? await ispyDb((tx) => tx.ispyPublisher.update({ where: { id }, data, select: { id: true } }))
    : await ispyDb((tx) => tx.ispyPublisher.create({ data, select: { id: true } }));
  await audit(staff.userId, id ? "ispy.publisher.updated" : "ispy.publisher.created", "ispy_publisher", row.id, { linked: Boolean(linkedOrganizationId) });
  go(back, { notice: `${name} saved.` });
}

/**
 * A publication is a Publication Setup record (its pub code): linking the record gives it the
 * record's brand and puts it under that organization's publisher. Competitors have no record.
 */
export async function savePublicationAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications");
  const id = uuidOrNull(formData.get("id"));
  const name = text(formData, "name", 200);
  const recordId = uuidOrNull(formData.get("recordId"));
  let publisherId = uuidOrNull(formData.get("publisherId"));
  if (!name) go(back, { error: "Give the publication a name." });
  let link: { linkedCalendarPublicationId: string | null; linkedBrandId: string | null; linkedOrganizationId: string | null } = { linkedCalendarPublicationId: null, linkedBrandId: null, linkedOrganizationId: null };
  if (recordId) {
    const record = await ispyDb((tx) => tx.calendarPublication.findUnique({ where: { id: recordId }, select: { brandId: true, organizationId: true, name: true } }));
    if (!record) go(back, { error: "That Publication Setup record no longer exists." });
    const taken = await ispyDb((tx) => tx.ispyPublication.findFirst({ where: { linkedCalendarPublicationId: recordId, deletedAt: null, ...(id ? { NOT: { id } } : {}) }, select: { name: true } }));
    if (taken) go(back, { error: `${record.name} is already the publication ${taken.name}. Use Merge to make them one.` });
    // A removed publication may still hold the record (so set-up does not bring it back): release it.
    await ispyDb((tx) => tx.ispyPublication.updateMany({ where: { linkedCalendarPublicationId: recordId, deletedAt: { not: null } }, data: { linkedCalendarPublicationId: null } }));
    link = { linkedCalendarPublicationId: recordId, linkedBrandId: record.brandId, linkedOrganizationId: record.organizationId };
    publisherId = await ispyDb((tx) => ensurePublisherForOrg(tx, record.organizationId));
  }
  if (!publisherId) go(back, { error: "Pick its Publication Setup record (or add it under a publisher)." });
  // Its brand: the record's brand when it has a record, else the brand picked (one of the publisher's).
  let brandId = uuidOrNull(formData.get("brandId"));
  if (link.linkedBrandId) brandId = await ispyDb((tx) => ensureIspyBrand(tx, publisherId!, link.linkedBrandId!));
  else if (brandId && !(await ispyDb((tx) => tx.ispyBrand.findFirst({ where: { id: brandId!, publisherId: publisherId!, deletedAt: null }, select: { id: true } })))) brandId = null;
  // Pub code (upper case, unique per publisher) and funnel: promos linked to the publication read both from here.
  const code = normalizePubCode(text(formData, "code", 40)) || null;
  const funnelRaw = text(formData, "funnel");
  const funnel = funnelRaw === "front_end" || funnelRaw === "back_end" ? funnelRaw : null;
  if (code) {
    const clash = await ispyDb((tx) => tx.ispyPublication.findFirst({ where: { publisherId: publisherId!, code, deletedAt: null, ...(id ? { NOT: { id } } : {}) }, select: { name: true } }));
    if (clash) go(back, { error: `${clash.name} already has the pub code ${code} under this publisher.` });
  }
  // A renamed publication keeps its old name as an alias, so promo text naming it still matches.
  const before = id ? await ispyDb((tx) => tx.ispyPublication.findUnique({ where: { id: id! }, select: { name: true } })) : null;
  let aliases = list(formData, "aliases");
  if (before && normalizeName(before.name) !== normalizeName(name) && !aliases.some((a) => normalizeName(a) === normalizeName(before.name))) aliases = [...aliases, before.name];
  const data = { name, aliases, publisherId, brandId, ...link, ...(formData.has("code") ? { code } : {}), ...(formData.has("funnel") ? { funnel } : {}) };
  const row = await ispyDb(async (tx) => {
    const saved = id ? await tx.ispyPublication.update({ where: { id }, data, select: { id: true } }) : await tx.ispyPublication.create({ data, select: { id: true } });
    // Its lists take its record; lists, mail, inboxes and rules follow it to its publisher.
    for (const l of await tx.ispyList.findMany({ where: { publicationId: saved.id, deletedAt: null }, select: { id: true } })) await placeListUnder(tx, l.id, saved.id);
    await markCopiesStale(tx, { publicationId: saved.id });
    const move = { publisherId: publisherId! };
    await tx.ispyInbox.updateMany({ where: { publicationId: saved.id }, data: move });
    await tx.ispyRoutingRule.updateMany({ where: { publicationId: saved.id }, data: move });
    await tx.ispyEmail.updateMany({ where: { publicationId: saved.id }, data: move });
    // Promos linked to it: its publisher comes with it, and their front-end/back-end follows its funnel.
    const moved = await tx.promo.findMany({ where: { publicationRefId: saved.id, NOT: { publisherRefId: publisherId! } }, select: { id: true, organizationId: true } });
    await tx.promo.updateMany({ where: { publicationRefId: saved.id }, data: { publisherRefId: publisherId! } });
    const linked = await tx.promo.findMany({ where: { publicationRefId: saved.id }, select: { id: true } });
    await refreshPromoTypes(tx, linked.map((p) => p.id), staff.userId);
    return { ...saved, moved };
  }, { timeout: 120_000 });
  clearRegistryCache();
  await audit(staff.userId, id ? "ispy.publication.updated" : "ispy.publication.created", "ispy_publication", row.id, { recordId, code, funnel, promosMoved: row.moved.length });
  // Promos whose publisher changed with their publication: audited on each promo's organization.
  for (const p of row.moved) {
    await appendOrgAudit(p.organizationId, { actorId: staff.userId, action: "promo.registry_linked", targetType: "promo", targetId: p.id, metadata: { publisherId, publicationId: row.id, reason: "publication_moved" } }).catch(() => undefined);
  }
  // Its Publication Setup record caches the name and code: they follow (a clashing code is left, with a warning).
  const synced = await pushRegistryToSetup(row.id, staff.userId).catch((error: unknown) => {
    console.error("[ispy] publication setup sync failed", error);
    return null;
  });
  if (synced && Object.keys(synced.setup).length) after(() => refreshPublication({ organizationId: synced.organizationId, brandId: synced.brandId, publicationId: synced.calendarPublicationId, actorId: staff.userId }));
  await syncListsToAssignments().catch(() => undefined);
  go(back, { notice: [`${name} saved.`, ...(synced?.warnings ?? [])].join(" ") });
}

/** Lists of a publication: editorial or dedicated (which of its record's codes it carries) and a type. */
export async function saveListAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications");
  const id = uuidOrNull(formData.get("id"));
  const publicationId = uuidOrNull(formData.get("publicationId"));
  const name = text(formData, "name", 200);
  const kind = text(formData, "kind") === "DEDICATED" ? "DEDICATED" : "EDITORIAL";
  const category = text(formData, "category");
  if (!publicationId || !name) go(back, { error: "A list needs a publication and a name." });
  if (!isOneOf(LIST_CATEGORIES, category)) go(back, { error: "Pick a list type." });
  const pub = await ispyDb((tx) => tx.ispyPublication.findUnique({ where: { id: publicationId }, select: { publisherId: true } }));
  if (!pub) go(back, { error: "That publication no longer exists." });
  const data = { publicationId, publisherId: pub.publisherId, name, kind, category, synonyms: list(formData, "synonyms") };
  const row = await ispyDb(async (tx) => {
    const saved = id ? await tx.ispyList.update({ where: { id }, data, select: { id: true } }) : await tx.ispyList.create({ data, select: { id: true } });
    await placeListUnder(tx, saved.id, publicationId);
    return saved;
  });
  await audit(staff.userId, id ? "ispy.list.updated" : "ispy.list.created", "ispy_list", row.id, { kind, category });
  await syncListsToAssignments().catch(() => undefined);
  go(back, { notice: `${name} saved.` });
}

/** Move a list under another publication (any publisher). */
export async function moveListAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications");
  const listId = uuidOrNull(formData.get("listId"));
  const publicationId = uuidOrNull(formData.get("publicationId"));
  if (!listId || !publicationId) go(back, { error: "Pick the publication to move it to." });
  const name = await ispyDb(async (tx) => {
    const pub = await tx.ispyPublication.findUnique({ where: { id: publicationId }, select: { name: true, deletedAt: true } });
    if (!pub || pub.deletedAt) return null;
    await placeListUnder(tx, listId, publicationId);
    return pub.name;
  }, { timeout: 120_000 });
  if (!name) go(back, { error: "That publication no longer exists." });
  await audit(staff.userId, "ispy.list.moved", "ispy_list", listId, { publicationId });
  await syncListsToAssignments().catch(() => undefined);
  go(back, { notice: `Moved to ${name}, with its mail and inbox.` });
}

/** A "publication" that is really one list of another publication. */
export async function makeListOfAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications");
  const fromId = uuidOrNull(formData.get("publicationId"));
  const intoId = uuidOrNull(formData.get("intoId"));
  if (!fromId || !intoId) go(back, { error: "Pick the publication it is a list of." });
  const result = await makeListOf(fromId, intoId, staff.userId);
  if ("error" in result) go(back, { error: result.error });
  go(back, { notice: `It is now a list there, with its mail and inbox${result.inboxesDeleted ? `; ${result.inboxesDeleted} unused inbox${result.inboxesDeleted === 1 ? "" : "es"} deleted` : ""}.` });
}

/** Add a publication to Publication Setup (a free publication of the brand picked) and link it. */
export async function addToSetupAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications");
  const publicationId = uuidOrNull(formData.get("publicationId"));
  const brandId = uuidOrNull(formData.get("brandId"));
  if (!publicationId || !brandId) go(back, { error: "Pick the brand to add it to." });
  const result = await addPublicationToSetup(publicationId, brandId, staff.userId);
  if ("error" in result) go(back, { error: result.error });
  go(back, { notice: `Added to ${result.brandName}'s Publication Setup as a free publication (${result.code}) and linked.` });
}

/** A brand / franchise of a publisher, optionally a PubCommand brand. */
export async function saveBrandAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications");
  const id = uuidOrNull(formData.get("id"));
  const publisherId = uuidOrNull(formData.get("publisherId"));
  const name = text(formData, "name", 200);
  const linkedBrandId = uuidOrNull(formData.get("pubcommandBrandId"));
  if (!publisherId || !name) go(back, { error: "A brand needs a publisher and a name." });
  if (linkedBrandId) {
    const taken = await ispyDb((tx) => tx.ispyBrand.findFirst({ where: { linkedBrandId, deletedAt: null, ...(id ? { NOT: { id } } : {}) }, select: { name: true } }));
    if (taken) go(back, { error: `That PubCommand brand is already the iSpy brand ${taken.name}.` });
  }
  const data = { publisherId, name, aliases: list(formData, "aliases"), linkedBrandId };
  const row = await ispyDb(async (tx) => {
    const saved = id ? await tx.ispyBrand.update({ where: { id }, data, select: { id: true } }) : await tx.ispyBrand.create({ data, select: { id: true } });
    // Its publications carry the PubCommand brand too (what teaches that brand's Brain).
    if (linkedBrandId) {
      const brand = await tx.brand.findUnique({ where: { id: linkedBrandId }, select: { organizationId: true } });
      await tx.ispyPublication.updateMany({ where: { brandId: saved.id }, data: { linkedBrandId, linkedOrganizationId: brand?.organizationId ?? null } });
    }
    for (const p of await tx.ispyPublication.findMany({ where: { brandId: saved.id }, select: { id: true } })) await markCopiesStale(tx, { publicationId: p.id });
    return saved;
  });
  await audit(staff.userId, id ? "ispy.brand.updated" : "ispy.brand.created", "ispy_brand", row.id, { linked: Boolean(linkedBrandId) });
  go(back, { notice: `${name} saved.` });
}

export async function deleteBrandAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications");
  const id = uuidOrNull(formData.get("id"));
  if (!id) go(back, { error: "Unknown brand." });
  await ispyDb(async (tx) => {
    await tx.ispyPublication.updateMany({ where: { brandId: id }, data: { brandId: null } });
    await tx.ispyBrand.update({ where: { id }, data: { deletedAt: new Date() } });
  });
  await audit(staff.userId, "ispy.brand.deleted", "ispy_brand", id);
  go(back, { notice: "Brand removed. Its publications stay, without a brand." });
}

/** A publisher that is really a brand of another publisher (MTA → a brand of The Oxford Group). */
export async function makeBrandOfAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications");
  const fromId = uuidOrNull(formData.get("publisherId"));
  const intoId = uuidOrNull(formData.get("intoId"));
  if (!fromId || !intoId || fromId === intoId) go(back, { error: "Pick the publisher it is a brand of." });
  const brandId = await ispyDb((tx) => foldPublisherIntoBrand(tx, fromId, intoId), { timeout: 120_000 });
  if (!brandId) go(back, { error: "That publisher no longer exists." });
  await audit(staff.userId, "ispy.publisher.made_brand", "ispy_publisher", fromId, { intoId, brandId });
  go(back, { notice: "It is now a brand of that publisher, with its publications, lists, mail and inboxes." });
}

/**
 * A "group" that is really a publisher (The Oxford Group): it becomes a publisher, its member
 * publishers become its brands, and it can sit in a group itself (Agora).
 */
export async function groupToPublisherAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications");
  const id = uuidOrNull(formData.get("id"));
  const parentId = uuidOrNull(formData.get("parentId"));
  const type = text(formData, "type");
  if (!id) go(back, { error: "Unknown group." });
  if (!isOneOf(PUBLISHER_TYPES, type) || type === "GROUP" || type === "AFFILIATE") go(back, { error: "Pick its type." });
  const made = await ispyDb(async (tx) => {
    const group = await tx.ispyPublisher.findUnique({ where: { id }, select: { id: true } });
    if (!group) return null;
    await tx.ispyPublisher.update({ where: { id }, data: { type, parentId: parentId && parentId !== id ? parentId : null } });
    const members = await tx.ispyPublisher.findMany({ where: { parentId: id, deletedAt: null, type: { notIn: ["GROUP", "AFFILIATE"] } }, select: { id: true } });
    for (const m of members) await foldPublisherIntoBrand(tx, m.id, id);
    return members.length;
  }, { timeout: 180_000 });
  if (made === null) go(back, { error: "Unknown group." });
  await audit(staff.userId, "ispy.publisher.group_to_publisher", "ispy_publisher", id, { brands: made });
  go(back, { notice: `It is now a publisher${made ? ` with ${made} brand${made === 1 ? "" : "s"} (its former member publishers)` : ""}.` });
}
