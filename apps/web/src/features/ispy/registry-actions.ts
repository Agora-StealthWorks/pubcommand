"use server";

import { appendOrgAudit, appendPlatformAudit } from "@pubcommand/db";
import { applyPublisherOrganization, applyRegistryBrandLink, ensureOrgBrandForRegistryBrand, renameOrgBrandOf } from "../publications/org-brand";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { FEEDS, LIST_CATEGORIES, PUBLISHER_TYPES, isOneOf } from "../../../../../modules/ispy/index";
import { requireIspyStaff } from "./console-auth";
import { backPath, list, optional, text, uuidOrNull } from "./console-form";
import { ispyDb } from "./db";
import { warningText } from "./setup-sync";
import { saveRegistryPublication } from "./registry-save";
import { syncRegistryNotes } from "./registry-note";
import { scheduleRecordNotes } from "../publications/brain-notes";
import { duplicateError } from "../publications/quick-add";
import { foldPublisherIntoBrand, makeListOf, syncListsToAssignments } from "./merge";
import { addPublicationToSetup } from "./setup-record";
import { markCopiesStale, placeListUnder } from "./structure";
import { recheckReviewsNamed } from "../promo-model/registry-links";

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
  // A new record is refused when one with this name or alias exists (the same check as Quick add).
  if (!id) {
    const duplicate = await duplicateError("publisher", [name]);
    if (duplicate) go(back, { error: duplicate });
  }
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
  if (!id) {
    const duplicate = await duplicateError("publisher", [name]);
    if (duplicate) go(back, { error: duplicate });
  }
  const parentId = uuidOrNull(formData.get("parentId"));
  const linkedOrganizationId = uuidOrNull(formData.get("organizationId"));
  if (linkedOrganizationId && type === "AFFILIATE") go(back, { error: "A publisher linked to an organization cannot be an affiliate." });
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
    domains: list(formData, "domains", { lower: true }).map((d) => d.replace(/^@/, "")),
    fromAddresses: list(formData, "fromAddresses", { lower: true }),
    website: optional(formData, "website", 300),
    isConfirmed: true,
  };
  const before = id ? await ispyDb((tx) => tx.ispyPublisher.findUnique({ where: { id }, select: { linkedOrganizationId: true } })) : null;
  const row = id
    ? await ispyDb((tx) => tx.ispyPublisher.update({ where: { id }, data, select: { id: true } }))
    : await ispyDb((tx) => tx.ispyPublisher.create({ data, select: { id: true } }));
  await audit(staff.userId, id ? "ispy.publisher.updated" : "ispy.publisher.created", "ispy_publisher", row.id, { linked: Boolean(linkedOrganizationId) });
  const linkNotice = await applyPublisherOrganization(row.id, before?.linkedOrganizationId ?? null, linkedOrganizationId, staff.userId);
  // Unlinked promo fields that name it link now (after the response; never fails the save).
  recheckReviewsNamed([name, ...list(formData, "aliases")], staff.userId, "registry_form");
  go(back, { notice: `${name} saved.${linkNotice}` });
}

/**
 * A publication is a Publication Setup record (its pub code): linking the record gives it the
 * record's brand and puts it under that organization's publisher. Competitors have no record.
 * The rules live in saveRegistryPublication (registry-save.ts), shared with the directories' quick add.
 */
export async function savePublicationAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications");
  const funnelRaw = text(formData, "funnel");
  const result = await saveRegistryPublication(
    {
      id: uuidOrNull(formData.get("id")),
      name: text(formData, "name", 200),
      recordId: uuidOrNull(formData.get("recordId")),
      publisherId: uuidOrNull(formData.get("publisherId")),
      brandId: uuidOrNull(formData.get("brandId")),
      aliases: list(formData, "aliases"),
      ...(formData.has("code") ? { code: text(formData, "code", 40) || null } : {}),
      ...(formData.has("funnel") ? { funnel: funnelRaw === "front_end" || funnelRaw === "back_end" ? funnelRaw : null } : {}),
    },
    staff.userId,
  );
  if (!result.ok) go(back, { error: result.error });
  go(back, { notice: [`${text(formData, "name", 200)} saved.`, ...result.notices, ...warningText(result.warnings)].join(" ") });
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

class BrandLinkRefused extends Error {}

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
  const previous = id ? await ispyDb((tx) => tx.ispyBrand.findUnique({ where: { id }, select: { name: true } })) : null;
  // A rename keeps the old name as an alias (as Edit brand and the other records do).
  const aliases = [...new Set([...list(formData, "aliases"), ...(previous && previous.name !== name ? [previous.name] : [])])].filter((a) => a.trim().toLowerCase() !== name.trim().toLowerCase());
  const data = { publisherId, name, aliases };
  if (!id) {
    const duplicate = await duplicateError("brand", [name, ...data.aliases], { publisherId });
    if (duplicate) go(back, { error: duplicate });
  }
  const row = await ispyDb(async (tx) => {
    const saved = id ? await tx.ispyBrand.update({ where: { id }, data, select: { id: true } }) : await tx.ispyBrand.create({ data, select: { id: true } });
    // Its publications carry the PubCommand brand too (what teaches that brand's Brain); a deliberate unlink is remembered.
    // A new brand with none picked is linked below (ensureOrgBrandForRegistryBrand).
    if (id || linkedBrandId) {
      const linked = await applyRegistryBrandLink(tx, saved.id, linkedBrandId);
      // Throw: the whole save rolls back (a move to another organization's publisher must not half-happen).
      if (!linked.ok) throw new BrandLinkRefused(linked.error);
    }
    const renamed = await renameOrgBrandOf(tx, saved.id, name, previous?.name ?? name);
    for (const p of await tx.ispyPublication.findMany({ where: { brandId: saved.id }, select: { id: true } })) await markCopiesStale(tx, { publicationId: p.id });
    return { ...saved, renamed };
  }).catch((error: unknown) => {
    if (error instanceof BrandLinkRefused) return { error: error.message };
    throw error;
  });
  if ("error" in row) go(back, { error: row.error });
  if (row.renamed) await appendOrgAudit(row.renamed.organizationId, { actorId: staff.userId, action: "brand.updated", targetType: "brand", targetId: row.renamed.brandId, metadata: { via: "registry", name } });
  await audit(staff.userId, id ? "ispy.brand.updated" : "ispy.brand.created", "ispy_brand", row.id, { linked: Boolean(linkedBrandId) });
  // Unlinked promo fields that name the brand link to its publisher now (after the response; never fails the save).
  recheckReviewsNamed([name, ...data.aliases], staff.userId, "registry_form");
  // No PubCommand brand picked: under a publisher linked to an organization, it gets (or makes) that organization's brand.
  const org = linkedBrandId || id ? null : await ensureOrgBrandForRegistryBrand(row.id, staff.userId).catch((error: unknown) => {
    console.error("[publications] brand → organization failed", error);
    return null;
  });
  go(back, { notice: org?.status === "created" ? `${name} saved, and added to its organization's brands.` : org?.status === "linked" ? `${name} saved and linked to its organization's brand.` : `${name} saved.` });
}

export async function deleteBrandAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications");
  const id = uuidOrNull(formData.get("id"));
  if (!id) go(back, { error: "Unknown brand." });
  const linked = await ispyDb((tx) => tx.ispyBrand.findUnique({ where: { id }, select: { linkedBrandId: true } }));
  if (linked?.linkedBrandId) go(back, { error: "This brand is linked to a PubCommand organization's brand. Unlink it first (Edit brand → no PubCommand brand), or remove the brand in the organization's Settings." });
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
  // Unlinked promo fields that name the folded publisher (now a brand) link to the publisher it joined.
  const folded = await ispyDb((tx) => tx.ispyPublisher.findUnique({ where: { id: fromId }, select: { name: true, aliases: true } })).catch(() => null);
  if (folded) recheckReviewsNamed([folded.name, ...folded.aliases], staff.userId, "made_brand");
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
