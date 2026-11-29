"use server";

import { appendPlatformAudit } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { FEEDS, LIST_CATEGORIES, PUBLISHER_TYPES, isOneOf } from "../../../../../modules/ispy/index";
import { requireIspyStaff } from "./console-auth";
import { backPath, list, optional, text, uuidOrNull } from "./console-form";
import { ispyDb } from "./db";
import { makeListOf, syncListsToAssignments } from "./merge";
import { ensurePublicationForBrand, ensurePublisherForOrg } from "./structure";

/**
 * Admin → iSpy → Publications, the simple way: Group → Publisher (a PubCommand organization) →
 * Publication (one of its brands) → Lists (its Publication Setup records, editorial or dedicated).
 * Every action re-checks platform.ispy.manage and is audited.
 */

function go(path: string, flash: { error?: string; notice?: string }): never {
  const [base, query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  params.delete("error");
  params.delete("notice");
  if (flash.error) params.set("error", flash.error);
  if (flash.notice) params.set("notice", flash.notice);
  const search = params.toString();
  redirect(search ? `${base}?${search}` : base!);
}

const audit = (actorId: string, action: string, targetType: string, targetId: string, metadata?: Record<string, string | number | boolean | null>) =>
  appendPlatformAudit({ actorId, action, targetType, targetId, ...(metadata ? { metadata } : {}) });

export async function saveGroupAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/publications");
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
  const back = backPath(formData, "/ispy/publications");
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
    if (taken) go(back, { error: `That organization is already the publisher ${taken.name}. Merge the two instead.` });
  }
  const data = {
    name,
    feed,
    type: linkedOrganizationId && (type === "COMPETITOR" || type === "UNKNOWN") ? "INTERNAL" : type,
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

/** A publication is a brand: choosing its brand puts it under that brand's organization (its publisher). */
export async function savePublicationAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/publications");
  const id = uuidOrNull(formData.get("id"));
  const name = text(formData, "name", 200);
  const brandId = uuidOrNull(formData.get("brandId"));
  let publisherId = uuidOrNull(formData.get("publisherId"));
  if (!name) go(back, { error: "Give the publication a name." });
  let organizationId: string | null = null;
  if (brandId) {
    const brand = await ispyDb((tx) => tx.brand.findUnique({ where: { id: brandId }, select: { organizationId: true, name: true } }));
    if (!brand) go(back, { error: "That brand no longer exists." });
    const taken = await ispyDb((tx) => tx.ispyPublication.findFirst({ where: { linkedBrandId: brandId, deletedAt: null, linkedCalendarPublicationId: null, ...(id ? { NOT: { id } } : {}) }, select: { name: true } }));
    if (taken) go(back, { error: `${brand.name} is already the publication ${taken.name}. Use Merge to make them one.` });
    organizationId = brand.organizationId;
    publisherId = await ispyDb((tx) => ensurePublisherForOrg(tx, brand.organizationId));
  }
  if (!publisherId) go(back, { error: "Pick its brand (or publisher)." });
  const data = { name, aliases: list(formData, "aliases"), linkedBrandId: brandId, linkedOrganizationId: organizationId, publisherId };
  const row = await ispyDb(async (tx) => {
    const saved = id ? await tx.ispyPublication.update({ where: { id }, data, select: { id: true } }) : await tx.ispyPublication.create({ data, select: { id: true } });
    // Its lists, mail, inboxes and rules follow it to its publisher.
    const move = { publisherId: publisherId! };
    await tx.ispyList.updateMany({ where: { publicationId: saved.id }, data: move });
    await tx.ispyInbox.updateMany({ where: { publicationId: saved.id }, data: move });
    await tx.ispyRoutingRule.updateMany({ where: { publicationId: saved.id }, data: move });
    await tx.ispyEmail.updateMany({ where: { publicationId: saved.id }, data: move });
    return saved;
  });
  await audit(staff.userId, id ? "ispy.publication.updated" : "ispy.publication.created", "ispy_publication", row.id, { brandId });
  go(back, { notice: `${name} saved.` });
}

/** Lists: editorial or dedicated, a type, and the Publication Setup record of its brand it stands for. */
export async function saveListAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/publications");
  const id = uuidOrNull(formData.get("id"));
  const publicationId = uuidOrNull(formData.get("publicationId"));
  const name = text(formData, "name", 200);
  const kind = text(formData, "kind") === "DEDICATED" ? "DEDICATED" : "EDITORIAL";
  const category = text(formData, "category");
  const recordId = uuidOrNull(formData.get("recordId"));
  if (!publicationId || !name) go(back, { error: "A list needs a publication and a name." });
  if (!isOneOf(LIST_CATEGORIES, category)) go(back, { error: "Pick a list type." });
  const pub = await ispyDb((tx) => tx.ispyPublication.findUnique({ where: { id: publicationId }, select: { publisherId: true, linkedBrandId: true } }));
  if (!pub) go(back, { error: "That publication no longer exists." });
  let codes: { editorialPubCode?: string | null; dedicatedPubCode?: string | null } = {};
  if (recordId) {
    const record = await ispyDb((tx) => tx.calendarPublication.findUnique({ where: { id: recordId }, select: { brandId: true, code: true, dedicatedCode: true } }));
    if (!record || record.brandId !== pub.linkedBrandId) go(back, { error: "Pick a Publication Setup record of this publication's brand." });
    codes = kind === "DEDICATED" ? { dedicatedPubCode: record.dedicatedCode ?? record.code } : { editorialPubCode: record.code };
  }
  const data = { publicationId, publisherId: pub.publisherId, name, kind, category, synonyms: list(formData, "synonyms"), linkedCalendarPublicationId: recordId, ...codes };
  const row = id ? await ispyDb((tx) => tx.ispyList.update({ where: { id }, data, select: { id: true } })) : await ispyDb((tx) => tx.ispyList.create({ data, select: { id: true } }));
  await audit(staff.userId, id ? "ispy.list.updated" : "ispy.list.created", "ispy_list", row.id, { kind, category });
  await syncListsToAssignments().catch(() => undefined);
  go(back, { notice: `${name} saved.` });
}

/** Move a list under another brand's publication (by PubCommand organization and brand). */
export async function moveListToBrandAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/publications");
  const listId = uuidOrNull(formData.get("listId"));
  const brandId = uuidOrNull(formData.get("brandId"));
  if (!listId || !brandId) go(back, { error: "Pick the brand to move it to." });
  const moved = await ispyDb(async (tx) => {
    const publicationId = await ensurePublicationForBrand(tx, brandId);
    if (!publicationId) return null;
    const pub = (await tx.ispyPublication.findUnique({ where: { id: publicationId }, select: { publisherId: true, name: true } }))!;
    const target = { publicationId, publisherId: pub.publisherId };
    const list = await tx.ispyList.findUnique({ where: { id: listId }, select: { linkedCalendarPublicationId: true } });
    // A Publication Setup record of another brand no longer fits: the list keeps its codes, the link goes.
    const record = list?.linkedCalendarPublicationId ? await tx.calendarPublication.findUnique({ where: { id: list.linkedCalendarPublicationId }, select: { brandId: true } }) : null;
    await tx.ispyList.update({ where: { id: listId }, data: { ...target, ...(record && record.brandId !== brandId ? { linkedCalendarPublicationId: null } : {}) } });
    await tx.ispyEmail.updateMany({ where: { listId }, data: target });
    await tx.ispyInbox.updateMany({ where: { listId }, data: target });
    await tx.ispyRoutingRule.updateMany({ where: { listId }, data: target });
    return pub.name;
  }, { timeout: 120_000 });
  if (!moved) go(back, { error: "That brand no longer exists." });
  await audit(staff.userId, "ispy.list.moved", "ispy_list", listId, { brandId });
  go(back, { notice: `Moved to ${moved}, with its mail and inbox. Add it to that brand's Publication Setup from its settings if it is not there yet.` });
}

/** A "publication" that is really one list of a brand (Grey Swan Daily → Grey Swan Fraternity). */
export async function makeListOfBrandAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/publications");
  const fromId = uuidOrNull(formData.get("publicationId"));
  const brandId = uuidOrNull(formData.get("brandId"));
  if (!fromId || !brandId) go(back, { error: "Pick the brand it is a list of." });
  // If this publication is (wrongly) the brand's own, release it first so the brand's real
  // publication is found or made, rather than making it a list of itself.
  const intoId = await ispyDb(async (tx) => {
    await tx.ispyPublication.updateMany({ where: { id: fromId, linkedBrandId: brandId }, data: { linkedBrandId: null } });
    return ensurePublicationForBrand(tx, brandId);
  }, { timeout: 60_000 });
  if (!intoId || intoId === fromId) go(back, { error: "That brand no longer exists." });
  const result = await makeListOf(fromId, intoId, staff.userId);
  if ("error" in result) go(back, { error: result.error });
  go(back, { notice: `It is now a list of that brand, with its mail and inbox${result.inboxesDeleted ? `; ${result.inboxesDeleted} unused inbox${result.inboxesDeleted === 1 ? "" : "es"} deleted` : ""}.` });
}
