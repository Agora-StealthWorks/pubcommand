"use server";

import { buildSiteUrl } from "@pubcommand/core";
import { applyPublisherOrganization } from "../publications/org-brand";
import { appendPlatformAudit, type Prisma } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { buildAuthUrl, signState } from "../../../../../modules/intel/index";
import { EMAIL_TYPES, FEEDS, INBOX_LEVELS, isOneOf, PUBLISHER_TYPES, regexError } from "../../../../../modules/ispy/index";
import { ensureConsoleOrganization } from "@/lib/console-workspace";
import { rootDomain } from "@/lib/auth";
import { currentRequest } from "@/lib/request";
import { authSecret, gmailEnv, gmailRedirectUri } from "../intel/gmail";
import { syncWithPubCommand } from "./structure";
import { applyReport, approveCandidate, createInbox, mergeCandidate, mergeCopies, rejectCandidate, rerouteEmails } from "./admin";
import { decideCopyType, syncCopyNote } from "./brain";
import { requireIspyStaff } from "./console-auth";
import { backPath, checked, list, optional, readConditionRows, text, uuidOrNull } from "./console-form";
import { recordTypeFix, senderCopyIds, syncCorrectionsNote } from "./corrections";
import { mergePublications, mergePublishers } from "./merge";
import { bulkRemove } from "../publications/bulk";
import { ispyDb } from "./db";
import { ensureSetupEditorsForGuru, setupEditorsNotice } from "./setup-editors";
import { syncRegistryNotes } from "./registry-note";
import { scheduleRecordNotes } from "../publications/brain-notes";
import { isGuruRole } from "../publications/guru-roles";
import { duplicateError } from "../publications/quick-add";
import { afterIngest } from "./pipeline";
import { blockPromo, mergePromos } from "./promos";
import { ISPY_GMAIL_STATE_SLUG, syncIspyGmail } from "./providers/gmail";
import { ensureMachineMailWebhook, machineMailConfig } from "./providers/machinemail";
import { readIspySettings, sealSecret, writeIspySettings, isSlackWebhookUrl } from "./settings";

/** Admin → iSpy console actions. Every one re-checks platform.ispy.manage and is audited. */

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

async function audit(actorId: string, action: string, targetType: string, targetId: string | null, metadata?: Prisma.InputJsonValue) {
  scheduleRecordNotes(targetType, targetId); // The record's Brain note (and its relations') follow every audited change.
  await appendPlatformAudit({ actorId, action, targetType, targetId, ...(metadata ? { metadata } : {}) });
}

// ── Publishers, publications, lists ──────────────────────────────────────

export async function savePublisher(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications");
  const id = uuidOrNull(formData.get("id"));
  const name = text(formData, "name", 200);
  if (!name) go(back, { error: "Give the publisher a name." });
  const type = text(formData, "type");
  const feed = text(formData, "feed");
  if (!isOneOf(PUBLISHER_TYPES, type)) go(back, { error: "Pick a publisher type." });
  if (!isOneOf(FEEDS, feed)) go(back, { error: "Pick a feed." });
  // A new publisher is refused when one with this name or alias exists, in any feed (the same check as Quick add).
  if (!id) {
    const duplicate = await duplicateError("publisher", [name]);
    if (duplicate) go(back, { error: duplicate });
  }
  const parentId = uuidOrNull(formData.get("parentId"));
  if (parentId && parentId === id) go(back, { error: "A publisher cannot be its own group." });
  const linkedOrganizationId = uuidOrNull(formData.get("linkedOrganizationId"));
  if (linkedOrganizationId && (type === "AFFILIATE" || type === "GROUP")) go(back, { error: "A publisher linked to an organization cannot be a group or an affiliate." });
  if (linkedOrganizationId) {
    const taken = await ispyDb((tx) => tx.ispyPublisher.findFirst({ where: { linkedOrganizationId, deletedAt: null, type: { notIn: ["AFFILIATE", "GROUP"] }, ...(id ? { NOT: { id } } : {}) }, select: { name: true } }));
    if (taken) go(back, { error: `That organization is already linked to the publisher ${taken.name}. Unlink it there first, or merge the two publishers.` });
  }
  let linkedBrandId = uuidOrNull(formData.get("linkedBrandId"));
  if (linkedBrandId && linkedOrganizationId) {
    const brand = await ispyDb((tx) => tx.brand.findUnique({ where: { id: linkedBrandId! }, select: { organizationId: true } }));
    if (brand?.organizationId !== linkedOrganizationId) linkedBrandId = null;
  } else if (!linkedOrganizationId) linkedBrandId = null;
  const data = {
    name,
    type,
    feed,
    parentId,
    domains: list(formData, "domains", { lower: true }).map((d) => d.replace(/^@/, "")),
    fromAddresses: list(formData, "fromAddresses", { lower: true }),
    website: optional(formData, "website", 300),
    notes: optional(formData, "notes", 4000),
    excludeBrands: list(formData, "excludeBrands", { lower: true }).map((b) => b.replace(/[^a-z0-9]/g, "")).filter(Boolean),
    linkedBrandId,
    hideFromOtherOrgs: checked(formData, "hideFromOtherOrgs"),
    isConfirmed: true,
  };
  const before = id ? await ispyDb((tx) => tx.ispyPublisher.findUnique({ where: { id }, select: { linkedOrganizationId: true, feeds: true } })) : null;
  // This form has one feed. A group keeps its other niches while that feed is one of them; otherwise it has just this
  // feed. A publisher that is not a group has no niche list.
  const feeds = type === "GROUP" && before?.feeds.includes(feed) ? before.feeds : type === "GROUP" ? [feed] : [];
  const row = id
    ? await ispyDb((tx) => tx.ispyPublisher.update({ where: { id }, data: { ...data, feeds }, select: { id: true } }))
    : await ispyDb((tx) => tx.ispyPublisher.create({ data: { ...data, feeds }, select: { id: true } }));
  await audit(staff.userId, id ? "ispy.publisher.updated" : "ispy.publisher.created", "ispy_publisher", row.id, { type, feed, linked: Boolean(linkedOrganizationId) });
  // A changed organization goes through Link / Unlink (brands, Publication Setup records, the unlink memory); a kept
  // one still gets its registry brands made organization brands.
  const linkNotice = await applyPublisherOrganization(row.id, before?.linkedOrganizationId ?? null, linkedOrganizationId, staff.userId);
  if (!id && checked(formData, "catchAll")) {
    const made = await createInbox({ level: "PUBLISHER_CATCHALL", publisherId: row.id, name, feed });
    if ("error" in made) go(back, { notice: `${name} saved.`, error: made.error });
    await audit(staff.userId, "ispy.inbox.created", "ispy_inbox", made.id, { level: "PUBLISHER_CATCHALL" });
  }
  go(back, { notice: `${name} saved.${linkNotice}` });
}

export async function deletePublisher(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications");
  const id = uuidOrNull(formData.get("id"));
  if (!id) go(back, { error: "Unknown publisher." });
  await ispyDb((tx) => tx.ispyPublisher.update({ where: { id }, data: { deletedAt: new Date() } }));
  await audit(staff.userId, "ispy.publisher.deleted", "ispy_publisher", id);
  go(back, { notice: "Publisher removed. Its emails stay in the feed." });
}



export async function deletePublication(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications");
  const id = uuidOrNull(formData.get("id"));
  if (!id) go(back, { error: "Unknown publication." });
  // The same removal as the directories' bulk remove (features/publications/bulk.ts → merge.ts removePublicationInTx):
  // soft delete (the Publication Setup link is kept so set-up and the inbox poll do not add it back), promo links
  // cleared for the link job, inboxes retired (unused ones deleted), audited `ispy.publication.removed`.
  const removed = await bulkRemove("publication", [id], staff.userId);
  if (removed.refused) go(back, { error: removed.refused });
  if (!removed.removed.length) go(back, { error: `Not removed: ${removed.skipped[0]?.reason ?? "unknown publication"}.` });
  go(back, {
    notice: `Publication removed${removed.promosUnlinked ? `; ${removed.promosUnlinked} promo link${removed.promosUnlinked === 1 ? "" : "s"} cleared` : ""}${removed.inboxesDeleted ? `; ${removed.inboxesDeleted} unused inbox${removed.inboxesDeleted === 1 ? "" : "es"} deleted` : ""}.`,
  });
}



export async function deleteList(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications");
  const id = uuidOrNull(formData.get("id"));
  if (!id) go(back, { error: "Unknown list." });
  await ispyDb((tx) => tx.ispyList.update({ where: { id }, data: { deletedAt: new Date() } }));
  await audit(staff.userId, "ispy.list.deleted", "ispy_list", id);
  go(back, { notice: "List removed. Its emails stay in the feed." });
}

// ── Inboxes ──────────────────────────────────────────────────────────────

export async function createInboxAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/inboxes");
  const level = text(formData, "level");
  if (!isOneOf(INBOX_LEVELS, level) || level === "LEGACY") go(back, { error: "Pick an inbox level." });
  const publisherId = uuidOrNull(formData.get("publisherId"));
  const publicationId = uuidOrNull(formData.get("publicationId"));
  const listId = uuidOrNull(formData.get("listId"));
  const name = text(formData, "name", 120);
  if (!name) go(back, { error: "Give the inbox a name." });
  const publisher = publisherId ? await ispyDb((tx) => tx.ispyPublisher.findUnique({ where: { id: publisherId }, select: { feed: true, type: true } })) : null;
  const made = await createInbox({ level: level as "PUBLISHER_CATCHALL" | "PUBLICATION" | "LIST", publisherId, publicationId, listId, name, feed: publisher?.feed ?? "FINPUB", affiliateSeed: checked(formData, "affiliateSeed") || (level === "LIST" && publisher?.type === "AFFILIATE") });
  if ("error" in made) go(back, { error: made.error });
  await audit(staff.userId, "ispy.inbox.created", "ispy_inbox", made.id, { level });
  go(back, { notice: `Created ${made.address}. Subscribe this address to the list.` });
}

export async function setInboxStatus(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/inboxes");
  const id = uuidOrNull(formData.get("id"));
  const status = text(formData, "status");
  if (!id || !["ACTIVE", "PENDING_SIGNUP", "RETIRED"].includes(status)) go(back, { error: "Unknown inbox or status." });
  await ispyDb((tx) => tx.ispyInbox.update({ where: { id }, data: { status } }));
  await audit(staff.userId, `ispy.inbox.${status.toLowerCase()}`, "ispy_inbox", id);
  go(back, { notice: status === "RETIRED" ? "Inbox retired. Its mail stays in the feed." : "Inbox updated." });
}

export async function setInboxAffiliate(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/affiliates");
  const id = uuidOrNull(formData.get("id"));
  const publisherId = uuidOrNull(formData.get("publisherId"));
  if (!id) go(back, { error: "Unknown inbox." });
  const seed = checked(formData, "affiliateSeed");
  await ispyDb((tx) => tx.ispyInbox.update({ where: { id }, data: { affiliateSeed: seed, ...(seed ? { publisherId, listId: null, publicationId: null } : {}) } }));
  await audit(staff.userId, seed ? "ispy.inbox.seed_set" : "ispy.inbox.seed_cleared", "ispy_inbox", id);
  go(back, { notice: seed ? "Inbox is now an affiliate seed." : "Inbox is no longer an affiliate seed." });
}

export async function connectGmail(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/inboxes");
  const env = gmailEnv();
  if (!env) go(back, { error: "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not set on this server." });
  const feed = text(formData, "feed") === "HEALTH" ? "HEALTH" : "FINPUB";
  const organizationId = await ensureConsoleOrganization();
  const request = await currentRequest();
  const state = signState({ organizationId, brandId: feed, userId: staff.userId, orgSlug: ISPY_GMAIL_STATE_SLUG, returnTo: "/intel" }, authSecret());
  const loginHint = optional(formData, "loginHint", 200) ?? undefined;
  await audit(staff.userId, "ispy.inbox.gmail_connect_started", "ispy_inbox", null, { feed });
  redirect(buildAuthUrl({ clientId: env.clientId, redirectUri: gmailRedirectUri(request.host), state, loginHint }));
}

export async function syncGmailNow(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/inboxes");
  const id = uuidOrNull(formData.get("id"));
  if (!id) go(back, { error: "Unknown inbox." });
  await audit(staff.userId, "ispy.inbox.sync_requested", "ispy_inbox", id);
  after(async () => {
    const out = await syncIspyGmail(id);
    if (out.emailIds.length) await afterIngest(out.emailIds, out.copyIds);
  });
  go(back, { notice: "Sync started. New mail appears in a few minutes." });
}

// ── Routing rules ────────────────────────────────────────────────────────

export async function saveRule(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/inboxes");
  const id = uuidOrNull(formData.get("id"));
  const conditions = readConditionRows(formData);
  if (!conditions.length) go(back, { error: "Add at least one condition." });
  const bad = conditions.find((c) => c.op === "matches" && regexError(c.value));
  if (bad) go(back, { error: `That pattern is not valid: ${regexError(bad.value)}` });
  const action = text(formData, "action");
  if (!["ROUTE", "AFFILIATE", "IGNORE"].includes(action)) go(back, { error: "Pick what the rule does." });
  const listId = uuidOrNull(formData.get("listId"));
  if (action !== "IGNORE" && !listId) go(back, { error: "Pick the list this rule sends mail to." });
  const priority = Math.max(1, Math.min(10_000, Number(formData.get("priority")) || 100));
  const data = {
    publisherId: uuidOrNull(formData.get("publisherId")),
    publicationId: uuidOrNull(formData.get("publicationId")),
    priority,
    conditions: conditions as unknown as Prisma.InputJsonValue,
    action,
    listId: action === "IGNORE" ? null : listId,
    enabled: !checked(formData, "disabled"),
  };
  const row = id
    ? await ispyDb((tx) => tx.ispyRoutingRule.update({ where: { id }, data, select: { id: true } }))
    : await ispyDb((tx) => tx.ispyRoutingRule.create({ data: { ...data, origin: "STAFF", createdById: staff.userId }, select: { id: true } }));
  await audit(staff.userId, id ? "ispy.routing_rule.updated" : "ispy.routing_rule.created", "ispy_routing_rule", row.id, { action, conditions: conditions.length });
  go(back, { notice: "Rule saved. Press Re-route history to apply it to past mail." });
}

export async function toggleRule(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/inboxes");
  const id = uuidOrNull(formData.get("id"));
  if (!id) go(back, { error: "Unknown rule." });
  const rule = await ispyDb((tx) => tx.ispyRoutingRule.findUnique({ where: { id }, select: { enabled: true } }));
  await ispyDb((tx) => tx.ispyRoutingRule.update({ where: { id }, data: { enabled: !rule?.enabled } }));
  await audit(staff.userId, rule?.enabled ? "ispy.routing_rule.disabled" : "ispy.routing_rule.enabled", "ispy_routing_rule", id);
  go(back, { notice: rule?.enabled ? "Rule disabled." : "Rule enabled." });
}

export async function deleteRule(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/inboxes");
  const id = uuidOrNull(formData.get("id"));
  if (!id) go(back, { error: "Unknown rule." });
  await ispyDb((tx) => tx.ispyRoutingRule.delete({ where: { id } }));
  await audit(staff.userId, "ispy.routing_rule.deleted", "ispy_routing_rule", id);
  go(back, { notice: "Rule deleted." });
}

export async function rerouteAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/inboxes");
  const publisherId = uuidOrNull(formData.get("publisherId"));
  const publicationId = uuidOrNull(formData.get("publicationId"));
  const result = await rerouteEmails({ publisherId, publicationId });
  await audit(staff.userId, "ispy.routing_rule.rerouted", "ispy_routing_rule", null, { checked: result.checked, moved: result.moved });
  go(back, { notice: `Re-routed: checked ${result.checked} emails, moved ${result.moved}.` });
}

export async function assignEmailList(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/inboxes");
  const emailId = uuidOrNull(formData.get("emailId"));
  const listId = uuidOrNull(formData.get("listId"));
  if (!emailId || !listId) go(back, { error: "Pick a list." });
  await ispyDb(async (tx) => {
    const list = await tx.ispyList.findUnique({ where: { id: listId }, select: { publisherId: true, publicationId: true, inboxes: { where: { level: "LIST", status: { not: "RETIRED" } }, select: { id: true }, take: 1 } } });
    if (!list) return;
    await tx.ispyEmail.update({
      where: { id: emailId },
      data: { listId, publisherId: list.publisherId, publicationId: list.publicationId, routeStatus: "ROUTED", routeReason: "Sorted by hand in the console.", routedByRuleId: null, ...(list.inboxes[0] ? { inboxId: list.inboxes[0].id } : {}) },
    });
  });
  await audit(staff.userId, "ispy.email.assigned", "ispy_email", emailId, { listId });
  go(back, { notice: "Email sorted. Add a rule so the next one sorts itself." });
}

// ── New lists ────────────────────────────────────────────────────────────

export async function approveCandidateAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/approvals");
  const candidateId = uuidOrNull(formData.get("candidateId"));
  if (!candidateId) go(back, { error: "Unknown candidate." });
  const result = await approveCandidate({ candidateId, name: text(formData, "name", 120), category: text(formData, "category"), conditions: readConditionRows(formData), actorId: staff.userId, createListInbox: checked(formData, "createInbox") });
  if ("error" in result) go(back, { error: result.error });
  await audit(staff.userId, "ispy.list_candidate.approved", "ispy_list_candidate", candidateId, { listId: result.listId, moved: result.moved, inbox: Boolean(result.inbox) });
  go(back, { notice: `List created${result.inbox ? ` with inbox ${result.inbox}` : ""}; ${result.moved} email(s) moved.`, ...(result.inboxError ? { error: result.inboxError } : {}) });
}

export async function mergeCandidateAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/approvals");
  const candidateId = uuidOrNull(formData.get("candidateId"));
  const listId = uuidOrNull(formData.get("listId"));
  if (!candidateId || !listId) go(back, { error: "Pick the list to merge into." });
  const result = await mergeCandidate({ candidateId, listId, conditions: readConditionRows(formData), actorId: staff.userId });
  if ("error" in result) go(back, { error: result.error });
  await audit(staff.userId, "ispy.list_candidate.merged", "ispy_list_candidate", candidateId, { listId, moved: result.moved });
  go(back, { notice: `Merged; ${result.moved} email(s) moved.` });
}

export async function rejectCandidateAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/approvals");
  const candidateId = uuidOrNull(formData.get("candidateId"));
  if (!candidateId) go(back, { error: "Unknown candidate." });
  await rejectCandidate(candidateId, staff.userId);
  await audit(staff.userId, "ispy.list_candidate.rejected", "ispy_list_candidate", candidateId);
  go(back, { notice: "Rejected. Its mail stays Unsorted." });
}

export async function assignCandidatePublisher(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/approvals");
  const candidateId = uuidOrNull(formData.get("candidateId"));
  const publisherId = uuidOrNull(formData.get("publisherId"));
  const publicationId = uuidOrNull(formData.get("publicationId"));
  if (!candidateId || !publisherId) go(back, { error: "Pick a publisher." });
  await ispyDb((tx) => tx.ispyListCandidate.update({ where: { id: candidateId }, data: { publisherId, publicationId } }));
  await audit(staff.userId, "ispy.list_candidate.assigned", "ispy_list_candidate", candidateId);
  go(back, { notice: "Publisher set." });
}

// ── Gurus ────────────────────────────────────────────────────────────────

export async function saveGuru(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications/manage/gurus");
  const id = uuidOrNull(formData.get("id"));
  const name = text(formData, "name", 120);
  const feed = text(formData, "feed");
  if (!name) go(back, { error: "Give the guru a name." });
  if (!isOneOf(FEEDS, feed)) go(back, { error: "Pick a feed." });
  const data = { name, feed, aliases: list(formData, "aliases"), publisherId: uuidOrNull(formData.get("publisherId")), notes: optional(formData, "notes", 4000), isIgnored: checked(formData, "isIgnored"), isSecondaryVoice: checked(formData, "isSecondaryVoice") };
  // A new guru is refused when its name or an alias matches a guru of the feed, removed ones included (as Quick add).
  if (!id) {
    const duplicate = await duplicateError("guru", [name, ...data.aliases], { feed });
    if (duplicate) go(back, { error: duplicate });
  }
  const clash = await ispyDb((tx) => tx.ispyGuru.findFirst({ where: { feed, name, ...(id ? { NOT: { id } } : {}) }, select: { id: true } }));
  if (clash) go(back, { error: `${name} is already a guru in this feed.` });
  // A publisher a person picks (or clears) is theirs: the publications.auto-map job never changes it.
  const before = id ? await ispyDb((tx) => tx.ispyGuru.findUnique({ where: { id }, select: { publisherId: true } })) : null;
  const publisherChanged = id ? before?.publisherId !== data.publisherId : Boolean(data.publisherId);
  const saved = { ...data, ...(publisherChanged ? { publisherSource: "staff" } : {}) };
  const row = id ? await ispyDb((tx) => tx.ispyGuru.update({ where: { id }, data: saved, select: { id: true } })) : await ispyDb((tx) => tx.ispyGuru.create({ data: saved, select: { id: true } }));
  await audit(staff.userId, id ? "ispy.guru.updated" : "ispy.guru.created", "ispy_guru", row.id, publisherChanged ? { publisherId: data.publisherId, publisherSource: "staff" } : undefined);
  // An editor guru of an organization's publisher (one no longer ignored, say) is a Publication Setup editor there.
  const editors = !data.isIgnored ? setupEditorsNotice(await ensureSetupEditorsForGuru(row.id, staff.userId, "guru_saved")) : null;
  go(back, { notice: [`${name} saved.`, editors].filter(Boolean).join(" ") });
}

export async function linkGuruPublication(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications/manage/gurus");
  const guruId = uuidOrNull(formData.get("guruId"));
  const publicationId = uuidOrNull(formData.get("publicationId"));
  const role = text(formData, "role") || "editor";
  if (!guruId || !publicationId) go(back, { error: "Pick a guru and a publication." });
  if (!isGuruRole(role)) go(back, { error: "Pick Editor or Contributor." });
  // A person set this link: the publications.auto-map job never changes it (source staff).
  const before = await ispyDb((tx) => tx.ispyGuruPublication.findUnique({ where: { guruId_publicationId: { guruId, publicationId } }, select: { role: true } }));
  await ispyDb((tx) => tx.ispyGuruPublication.upsert({ where: { guruId_publicationId: { guruId, publicationId } }, create: { guruId, publicationId, role, source: "staff" }, update: { role, source: "staff" } }));
  await audit(staff.userId, "ispy.guru.linked", "ispy_guru", guruId, { publicationId, role, ...(before ? { from: before.role } : {}) });
  // An editor guru is a Publication Setup editor of its publisher's organization (linked to the record when it has one).
  const editors = role === "editor" ? setupEditorsNotice(await ensureSetupEditorsForGuru(guruId, staff.userId, "guru_made_editor")) : null;
  go(back, { notice: ["Guru linked.", editors].filter(Boolean).join(" ") });
}

export async function unlinkGuruPublication(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications/manage/gurus");
  const guruId = uuidOrNull(formData.get("guruId"));
  const publicationId = uuidOrNull(formData.get("publicationId"));
  if (!guruId || !publicationId) go(back, { error: "Unknown link." });
  await ispyDb((tx) => tx.ispyGuruPublication.deleteMany({ where: { guruId, publicationId } }));
  await audit(staff.userId, "ispy.guru.unlinked", "ispy_guru", guruId, { publicationId });
  go(back, { notice: "Guru unlinked." });
}

export async function linkGuruList(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications/manage/gurus");
  const guruId = uuidOrNull(formData.get("guruId"));
  const listId = uuidOrNull(formData.get("listId"));
  if (!guruId || !listId) go(back, { error: "Pick a guru and a list." });
  const list = await ispyDb((tx) => tx.ispyList.findUnique({ where: { id: listId }, select: { category: true, publisher: { select: { type: true } } } }));
  if (list?.publisher.type === "AFFILIATE") go(back, { error: "Gurus are never members of an affiliate's list: bylines there are who the promo is for." });
  await ispyDb((tx) => tx.ispyGuruList.upsert({ where: { guruId_listId: { guruId, listId } }, create: { guruId, listId, isPrimary: checked(formData, "isPrimary") }, update: { isPrimary: checked(formData, "isPrimary"), isIgnored: false } }));
  await audit(staff.userId, "ispy.guru.list_linked", "ispy_guru", guruId, { listId });
  go(back, { notice: "Guru added to the list." });
}

export async function unlinkGuruList(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications/manage/gurus");
  const guruId = uuidOrNull(formData.get("guruId"));
  const listId = uuidOrNull(formData.get("listId"));
  if (!guruId || !listId) go(back, { error: "Unknown link." });
  await ispyDb((tx) => tx.ispyGuruList.deleteMany({ where: { guruId, listId } }));
  await audit(staff.userId, "ispy.guru.list_unlinked", "ispy_guru", guruId, { listId });
  go(back, { notice: "Guru removed from the list." });
}

// ── Reports, promos, copies ──────────────────────────────────────────────

export async function applyReportAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/reports");
  const id = uuidOrNull(formData.get("id"));
  if (!id) go(back, { error: "Unknown report." });
  const result = await applyReport(id, staff.userId);
  if ("error" in result) go(back, { error: result.error });
  await audit(staff.userId, "ispy.report.applied", "ispy_report", id);
  go(back, { notice: "Applied. Future mail follows it." });
}

export async function dismissReport(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/reports");
  const id = uuidOrNull(formData.get("id"));
  if (!id) go(back, { error: "Unknown report." });
  await ispyDb((tx) => tx.ispyReport.updateMany({ where: { id, status: "OPEN" }, data: { status: "DISMISSED", decidedById: staff.userId, decidedAt: new Date() } }));
  await audit(staff.userId, "ispy.report.dismissed", "ispy_report", id);
  go(back, { notice: "Report dismissed." });
}

export async function blockPromoAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/promos");
  const id = uuidOrNull(formData.get("id"));
  if (!id) go(back, { error: "Unknown promo." });
  await blockPromo(id, staff.userId);
  await audit(staff.userId, "ispy.promo.blocked", "ispy_promo", id);
  go(back, { notice: "Removed as not a promo. Its page is skipped from now on." });
}

export async function mergePromoAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/promos");
  const fromId = uuidOrNull(formData.get("id"));
  const intoId = uuidOrNull(String(formData.get("intoId") ?? "").trim().split("/").pop());
  if (!fromId || !intoId) go(back, { error: "Paste the id (or link) of the promo to merge into." });
  if (fromId === intoId) go(back, { error: "Pick a different promo." });
  const target = await ispyDb((tx) => tx.ispyPromo.findUnique({ where: { id: intoId }, select: { id: true, mergedIntoId: true } }));
  if (!target || target.mergedIntoId) go(back, { error: "That promo does not exist (or was merged)." });
  await mergePromos(fromId, intoId);
  await audit(staff.userId, "ispy.promo.merged", "ispy_promo", fromId, { intoId });
  go(back, { notice: "Merged. Its URLs now count as the same promo." });
}

export async function setCopyType(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/copies");
  const id = uuidOrNull(formData.get("id"));
  const emailId = uuidOrNull(formData.get("emailId"));
  const type = text(formData, "emailType");
  const note = optional(formData, "why");
  if (!id) go(back, { error: "Unknown copy." });
  const before = await ispyDb((tx) => tx.ispyCopy.findUnique({ where: { id }, select: { emailType: true } }));
  if (!before) go(back, { error: "Unknown copy." });
  let learned = 0;
  if (type === "AUTO") {
    await ispyDb((tx) => tx.ispyCopy.update({ where: { id }, data: { typeOverridden: false } }));
    await decideCopyType(id);
  } else {
    if (!isOneOf(EMAIL_TYPES, type)) go(back, { error: "Pick a type." });
    await ispyDb((tx) => tx.ispyCopy.update({ where: { id }, data: { emailType: type, typeOverridden: true, typeLearned: false } }));
    await decideCopyType(id);
    // A real fix teaches iSpy: keep it, then let the sender's other emails pick up a habit.
    if (before.emailType !== type) {
      const fixed = await recordTypeFix({ copyId: id, emailId, wasType: before.emailType, correctType: type, note, staffId: staff.userId });
      if (fixed) {
        for (const other of await senderCopyIds(fixed.fromAddress, id)) {
          const was = await ispyDb((tx) => tx.ispyCopy.findUnique({ where: { id: other }, select: { emailType: true } }));
          await decideCopyType(other).catch(() => undefined);
          const now = await ispyDb((tx) => tx.ispyCopy.findUnique({ where: { id: other }, select: { emailType: true } }));
          if (was && now && was.emailType !== now.emailType) {
            learned += 1;
            await syncCopyNote(other).catch(() => undefined);
          }
        }
        await syncCorrectionsNote(fixed.feed).catch((error: unknown) => console.error("[ispy] corrections note failed", error));
      }
    }
  }
  await syncCopyNote(id).catch(() => undefined);
  await audit(staff.userId, "ispy.copy.type_set", "ispy_copy", id, { type, from: before.emailType, learned, ...(emailId ? { emailId } : {}) });
  go(back, {
    notice:
      type === "AUTO"
        ? "Type is automatic again."
        : `Type saved for every send of this copy. iSpy will learn from it${learned ? `, and ${learned} other email${learned === 1 ? "" : "s"} from this sender changed to match` : ""}.`,
  });
}

export async function mergeCopyAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/copies");
  const fromId = uuidOrNull(formData.get("id"));
  const intoId = uuidOrNull(String(formData.get("intoId") ?? "").trim().split("/").pop());
  if (!fromId || !intoId || fromId === intoId) go(back, { error: "Paste the id of a different copy to merge into." });
  const target = await ispyDb((tx) => tx.ispyCopy.findUnique({ where: { id: intoId }, select: { mergedIntoId: true } }));
  if (!target || target.mergedIntoId) go(back, { error: "That copy does not exist (or was merged)." });
  await mergeCopies(fromId, intoId);
  await audit(staff.userId, "ispy.copy.merged", "ispy_copy", fromId, { intoId });
  go(back, { notice: "Merged: its sends now belong to the other copy." });
}

// ── Access, import, settings ─────────────────────────────────────────────

export async function setFeedAccess(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/access");
  const orgId = uuidOrNull(formData.get("orgId"));
  const feed = text(formData, "feed");
  const mode = text(formData, "mode");
  if (!orgId || !isOneOf(FEEDS, feed) || !["ALLOWED", "BLOCKED", "RESET"].includes(mode)) go(back, { error: "Unknown access change." });
  if (mode === "RESET") await ispyDb((tx) => tx.ispyFeedAccess.deleteMany({ where: { orgId, feed } }));
  else await ispyDb((tx) => tx.ispyFeedAccess.upsert({ where: { orgId_feed: { orgId, feed } }, create: { orgId, feed, mode, updatedById: staff.userId }, update: { mode, updatedById: staff.userId } }));
  await audit(staff.userId, `ispy.feed_access.${mode.toLowerCase()}`, "ispy_feed_access", orgId, { feed });
  go(back, { notice: mode === "RESET" ? "Back to the niche default." : mode === "ALLOWED" ? "Feed granted." : "Feed blocked." });
}

export async function requestImport(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/import");
  if (!process.env.ISPY_LEGACY_DATABASE_URL) go(back, { error: "Set ISPY_LEGACY_DATABASE_URL on the server first." });
  const apply = text(formData, "apply") === "true";
  await ispyDb((tx) => tx.ispySetting.upsert({ where: { key: "import_request" }, create: { key: "import_request", value: { apply, requestedAt: new Date().toISOString() } }, update: { value: { apply, requestedAt: new Date().toISOString() } } }));
  await audit(staff.userId, apply ? "ispy.setting.import_requested" : "ispy.setting.dry_run_requested", "ispy_setting", null);
  go(back, { notice: `${apply ? "Import" : "Dry run"} queued. It starts within 5 minutes; refresh this page for the report.` });
}

export async function saveSettings(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/settings");
  const webhook = text(formData, "slackWebhook", 500);
  if (webhook && !isSlackWebhookUrl(webhook)) go(back, { error: "That is not a Slack incoming-webhook URL (https://hooks.slack.com/…)." });
  const emails = list(formData, "digestEmails", { lower: true, max: 20 });
  if (emails.some((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))) go(back, { error: "One of the digest emails is not an email address." });
  const current = await readIspySettings();
  await writeIspySettings({
    slackWebhookEnc: checked(formData, "clearSlack") ? null : webhook ? sealSecret(webhook) : current.slackWebhookEnc,
    digestEmails: emails,
    dailyDigest: checked(formData, "dailyDigest"),
    weeklyTrends: checked(formData, "weeklyTrends"),
    silenceDays: Math.max(1, Math.min(90, Number(formData.get("silenceDays")) || 7)),
  });
  await audit(staff.userId, "ispy.setting.updated", "ispy_setting", null, { digestRecipients: emails.length, slack: Boolean(webhook || (current.slackWebhookEnc && !checked(formData, "clearSlack"))) });
  go(back, { notice: "Settings saved." });
}

export async function registerMachineMailWebhook(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/ispy/settings");
  const config = machineMailConfig();
  if (!config) go(back, { error: "Set MACHINEMAIL_API_KEY on the server first." });
  const request = await currentRequest();
  const url = buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "app" }, pathname: "/api/ispy/inbound/machinemail" });
  let result: { id: string; secret: string | null };
  try {
    result = await ensureMachineMailWebhook(config, url);
  } catch (error) {
    go(back, { error: error instanceof Error ? error.message : "MachineMail did not register the webhook." });
  }
  if (result.secret) await writeIspySettings({ machineMailWebhookSecretEnc: sealSecret(result.secret) });
  await audit(staff.userId, "ispy.setting.webhook_registered", "ispy_setting", null, { secretStored: Boolean(result.secret) });
  go(back, { notice: result.secret ? `Webhook registered for ${url}.` : `MachineMail already had this webhook (${url}). If mail does not arrive, set MACHINEMAIL_WEBHOOK_SECRET from the MachineMail dashboard.` });
}

// ── Auto-link to PubCommand organizations ──────────────────────────────────

export async function syncWithPubCommandAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications");
  const done = await syncWithPubCommand(staff.userId);
  go(back, { notice: `Synced with PubCommand: ${done.publications} publication${done.publications === 1 ? "" : "s"} added for Publication Setup records${done.restored ? `, ${done.restored} restored` : ""}${done.assignments ? `, ${done.assignments} list assignment${done.assignments === 1 ? "" : "s"} set up` : ""}.` });
}

// ── Merging duplicates ─────────────────────────────────────────────────────

/** Fold one publication into another (the one with the mail). Audited in mergePublications. */
export async function mergePublicationAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications");
  const fromId = uuidOrNull(formData.get("fromId"));
  const intoId = uuidOrNull(formData.get("intoId"));
  if (!fromId || !intoId) go(back, { error: "Pick the publication to merge into." });
  const result = await mergePublications(fromId, intoId, staff.userId);
  if ("error" in result) go(back, { error: result.error });
  for (const recordId of [intoId, fromId]) scheduleRecordNotes("ispy_publication", recordId);
  go(back, { notice: `Merged. Its lists, inboxes with mail and Publication Setup link moved across${result.inboxesDeleted ? `; ${result.inboxesDeleted} unused duplicate inbox${result.inboxesDeleted === 1 ? "" : "es"} deleted` : ""}.${result.notes.length ? ` ${result.notes.join(" ")}` : ""}` });
}

export async function mergePublisherAction(formData: FormData) {
  const staff = await requireIspyStaff();
  const back = backPath(formData, "/publications");
  const fromId = uuidOrNull(formData.get("fromId"));
  const intoId = uuidOrNull(formData.get("intoId"));
  if (!fromId || !intoId) go(back, { error: "Pick the publisher to merge into." });
  const result = await mergePublishers(fromId, intoId, staff.userId);
  if ("error" in result) go(back, { error: result.error });
  for (const recordId of [intoId, fromId]) scheduleRecordNotes("ispy_publisher", recordId);
  go(back, { notice: `Publishers merged${result.inboxesDeleted ? `; ${result.inboxesDeleted} unused duplicate inbox${result.inboxesDeleted === 1 ? "" : "es"} deleted` : ""}.` });
}






