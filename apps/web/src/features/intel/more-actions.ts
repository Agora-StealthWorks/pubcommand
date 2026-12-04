"use server";

import { assertAgentMay } from "@/lib/auth";
import { aiConfigured } from "@pubcommand/ai";
import { NOT_DRAFT_PROMO, appendOrgAudit, tenantDb } from "@pubcommand/db";
import { after } from "next/server";
import { redirect } from "next/navigation";
import {
  encryptToken,
  isSlackWebhookUrl,
  nameConflict,
  normalizeEntityInput,
  parseDigestEmails,
  cleanCreativeCode,
} from "../../../../../modules/intel/index";
import { intelAccess, promoAnalyzerRefusal, VIDRIPPER_PATH, type IntelScope } from "./context";
import { authSecret } from "./gmail";
import { captureEmailLanding } from "./landing";
import { linkEmail, linkVideo, loadTopics, mergeEntities, relinkAll } from "./registry";
import { lastCompleteWeek, sendBrandDigest } from "./scheduled";
import { drainExtractions, rematchEmailPublishers } from "./server";
import { readSettings, writeSettings } from "./settings";
import { autoAnalyzePromo, drainVideoQueue, queueVideo, runVideoExtraction, sendVideoToPromoAnalyzer } from "./video";
import { capturePromoTitle, typedPromoName } from "../promo-model/capture-title";
import { syncCodesFromPromoCode } from "../promo-model/codes";
import { retier } from "../promos/insights";
import { resolvePublisherAssignment, type PublisherAssignment } from "./video-publisher";
import { relinkHandoffPromo } from "../promo-model/registry-links";

const UUID = /^[0-9a-f-]{36}$/i;

function go(path: string, flash?: { error?: string; notice?: string }): never {
  const params = new URLSearchParams();
  if (flash?.error) params.set("error", flash.error);
  if (flash?.notice) params.set("notice", flash.notice);
  const query = params.toString();
  redirect(query ? `${path}${path.includes("?") ? "&" : "?"}${query}` : path);
}

/** Video actions come back to VidRipper and open with either VidRipper or iSpy turned on. */
async function writeScope(back: string): Promise<IntelScope> {
  const access = await intelAccess("write", undefined, back.startsWith(VIDRIPPER_PATH) ? "vidripper" : "intel");
  if (!access.ok) go(back, { error: access.error });
  return access.scope;
}

function text(formData: FormData, key: string, max = 300): string {
  return String(formData.get(key) ?? "").trim().slice(0, max);
}

// ── Videos ──────────────────────────────────────────────────────────────────

export async function captureVideoAction(formData: FormData) {
  const scope = await writeScope("/vidripper");
  const url = text(formData, "url", 2000);
  if (!url) go("/vidripper", { error: "Paste the page or video URL." });
  const nonAgora = formData.get("nonAgora") === "1";
  const creativeCode = nonAgora ? "" : text(formData, "creativeCode", 120);
  if (creativeCode && !cleanCreativeCode(creativeCode)) go("/vidripper", { error: "The creative code can only have letters, digits and - _ . / (several codes: separate them with commas)." });
  const queued = await queueVideo({ organizationId: scope.organizationId, brandId: scope.brand.id, actorId: scope.actorId, url, creativeCode, nonAgora });
  if ("error" in queued) go("/vidripper", { error: queued.error });
  after(() => drainVideoQueue({ budgetMs: 45 * 60_000 }).then(() => undefined));
  go(`/vidripper/${queued.id}`, { notice: "Capture queued. It runs in the background; this page updates by itself." });
}

/** Rename the promo and set its creative code. Its Promo Analyzer promo follows, so its stats link on the code. */
export async function updateVideoPromo(formData: FormData) {
  const scope = await writeScope("/vidripper");
  const video = await ownVideo(scope, text(formData, "videoId", 40));
  const promoName = text(formData, "promoName", 200).replace(/\s+/g, " ").trim() || null;
  // A Non-Agora promo has no creative code (it is named instead).
  const nonAgora = formData.get("nonAgora") === "1";
  const typed = nonAgora ? "" : text(formData, "creativeCode", 120);
  const creativeCode = cleanCreativeCode(typed);
  if (typed && !creativeCode) go(`/vidripper/${video.id}`, { error: "The creative code can only have letters, digits and - _ . / (several codes: separate them with commas)." });
  const db = tenantDb(scope.organizationId);
  await db.intelVideo.updateMany({ where: { id: video.id }, data: { promoName, creativeCode, nonAgora } });
  // The promo's title: the creative code, else the name typed here (never the headline; capture-title.ts).
  const title = capturePromoTitle({ creativeCode, promoName, headline: video.headline, notNames: [video.title] });
  if (video.analyzerPromoId) {
    const updated = await db.promo.updateMany({
      where: { id: video.analyzerPromoId, deletedAt: null },
      data: { ...(title ? { title } : {}), promoCode: creativeCode },
    });
    // The promo's code records follow (Reporting and stats find the promo by them).
    if (updated.count) await syncCodesFromPromoCode(scope.organizationId, video.analyzerPromoId, creativeCode);
    await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "promo.updated", targetType: "promo", targetId: video.analyzerPromoId });
    if (creativeCode !== video.creativeCode) await retier(scope.organizationId, scope.brand.id).catch(() => undefined);
  }
  await appendOrgAudit(scope.organizationId, {
    actorId: scope.actorId,
    action: "intel.video.updated",
    targetType: "intel_video",
    targetId: video.id,
    metadata: { promoName, creativeCode, nonAgora },
  });
  // A capture that waited for a name or a creative code is sent to Promo Analyzer now (as new captures are).
  if (!video.analyzerPromoId && title && video.transcript.trim().length >= 200) {
    after(() => autoAnalyzePromo({ organizationId: scope.organizationId, brand: scope.brand, videoId: video.id, actorId: scope.actorId, transcript: video.transcript }));
  }
  go(`/vidripper/${video.id}`, { notice: creativeCode && creativeCode !== video.creativeCode ? `Saved. Creative code ${creativeCode} links this promo's stats.` : "Saved." });
}

async function ownVideo(scope: IntelScope, videoId: string) {
  if (!UUID.test(videoId)) go("/vidripper", { error: "That video no longer exists." });
  const video = await tenantDb(scope.organizationId).intelVideo.findFirst({ where: { id: videoId, brandId: scope.brand.id, deletedAt: null } });
  if (!video) go("/vidripper", { error: "That video no longer exists." });
  return video;
}

export async function retryVideo(formData: FormData) {
  const scope = await writeScope("/vidripper");
  const video = await ownVideo(scope, text(formData, "videoId", 40));
  if (video.status === "RUNNING" || video.status === "QUEUED") go(`/vidripper/${video.id}`);
  await tenantDb(scope.organizationId).intelVideo.updateMany({ where: { id: video.id }, data: { status: "QUEUED", step: null, error: null, attempts: 0 } });
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "intel.video.queued", targetType: "intel_video", targetId: video.id });
  after(() => drainVideoQueue({ budgetMs: 45 * 60_000 }).then(() => undefined));
  go(`/vidripper/${video.id}`, { notice: "Capture queued again." });
}

export async function extractVideoAction(formData: FormData) {
  const scope = await writeScope("/vidripper");
  const video = await ownVideo(scope, text(formData, "videoId", 40));
  if (!aiConfigured()) go(`/vidripper/${video.id}`, { error: "The AI key is not set. Add OPENROUTER_API_KEY in Railway, then run extraction." });
  if (video.status !== "DONE") go(`/vidripper/${video.id}`, { error: "Wait for the capture to finish." });
  await tenantDb(scope.organizationId).intelVideo.updateMany({ where: { id: video.id }, data: { extractionStatus: "QUEUED", extractionError: null } });
  after(() => runVideoExtraction({ organizationId: scope.organizationId, brand: scope.brand, videoId: video.id, actorId: scope.actorId }));
  go(`/vidripper/${video.id}`);
}

/** Set the video's publisher (from iSpy's list) and, for an internal publisher, its brand and publication. */
export async function assignVideoPublisher(formData: FormData) {
  const scope = await writeScope("/vidripper");
  const video = await ownVideo(scope, text(formData, "videoId", 40));
  const ids = { publisherId: text(formData, "publisherId", 40), brandId: text(formData, "brandId", 40), publicationId: text(formData, "publicationId", 40) };
  const typed = { publicationName: text(formData, "publicationName", 200), publicationCode: text(formData, "publicationCode", 40) };
  if (Object.values(ids).some((id) => id && !UUID.test(id))) go(`/vidripper/${video.id}`, { error: "Pick a publisher from the iSpy list." });
  const resolved = await resolvePublisherAssignment(scope, { ...ids, ...typed });
  if (!resolved.ok) go(`/vidripper/${video.id}`, { error: resolved.error });
  const value = resolved.value;
  const db = tenantDb(scope.organizationId);
  await db.intelVideo.updateMany({ where: { id: video.id }, data: value });
  // Its experts are matched within its publisher: re-link them to the registry gurus.
  await linkVideo(scope.organizationId, scope.brand.id, video.id).catch(() => undefined);
  // Its Promo Analyzer promo follows, by registry id, so the publication's wiki lists it.
  const row = await db.intelVideo.findFirst({ where: { id: video.id }, select: { analyzerPromoId: true } });
  if (row?.analyzerPromoId) await relinkAnalyzerPromo(scope, row.analyzerPromoId, value);
  await appendOrgAudit(scope.organizationId, {
    actorId: scope.actorId,
    action: "intel.video.publisher_set",
    targetType: "intel_video",
    targetId: video.id,
    metadata: { publisher: value.publisherName, brand: value.assignedBrandName, publication: value.assignedPublicationName },
  });
  go(`/vidripper/${video.id}`, { notice: assignedNotice(value) });
}

/**
 * The capture's Promo Analyzer promo takes its new publisher and publication as registry links (set by staff), never as
 * text. Only this organization's own live promo; audited as promo.updated.
 */
async function relinkAnalyzerPromo(scope: IntelScope, promoId: string, value: PublisherAssignment) {
  const own = await tenantDb(scope.organizationId).promo.findFirst({ where: { ...NOT_DRAFT_PROMO, id: promoId, deletedAt: null }, select: { id: true } });
  if (!own) return;
  const links = await relinkHandoffPromo(own.id, { publisherId: value.ispyPublisherId, calendarPublicationId: value.assignedPublicationId }, scope.actorId);
  if (!links) return;
  await appendOrgAudit(scope.organizationId, {
    actorId: scope.actorId,
    action: "promo.updated",
    targetType: "promo",
    targetId: own.id,
    metadata: { publisherId: links.publisherId, publicationId: links.publicationId, gurus: links.guruIds.length },
  });
}

function assignedNotice(value: PublisherAssignment): string {
  if (!value.publisherName) return "Publisher cleared.";
  const publication = value.assignedPublicationCode ?? value.assignedPublicationName;
  return `Publisher set to ${value.publisherName}${publication ? ` · ${publication}` : value.assignedBrandName ? ` · ${value.assignedBrandName}` : ""}.`;
}

/** The same Set publisher for a captured email: one publisher list (iSpy's) for videos and emails. */
export async function assignEmailPublisher(formData: FormData) {
  const scope = await writeScope("/ispy/captures");
  const emailId = text(formData, "emailId", 40);
  if (!UUID.test(emailId)) go("/ispy/captures");
  const db = tenantDb(scope.organizationId);
  const email = await db.intelEmail.findFirst({ where: { id: emailId, brandId: scope.brand.id, deletedAt: null }, select: { id: true, analyzerPromoId: true } });
  if (!email) go("/ispy/captures", { error: "That email no longer exists." });
  const ids = { publisherId: text(formData, "publisherId", 40), brandId: text(formData, "brandId", 40), publicationId: text(formData, "publicationId", 40) };
  const typed = { publicationName: text(formData, "publicationName", 200), publicationCode: text(formData, "publicationCode", 40) };
  if (Object.values(ids).some((id) => id && !UUID.test(id))) go(`/ispy/emails/${email.id}`, { error: "Pick a publisher from the iSpy list." });
  const resolved = await resolvePublisherAssignment(scope, { ...ids, ...typed });
  if (!resolved.ok) go(`/ispy/emails/${email.id}`, { error: resolved.error });
  const value = resolved.value;
  await db.intelEmail.updateMany({ where: { id: email.id }, data: value });
  // Its experts and list are matched within its publisher: re-link them to the registry.
  await linkEmail(scope.organizationId, scope.brand.id, email.id).catch(() => undefined);
  if (email.analyzerPromoId) await relinkAnalyzerPromo(scope, email.analyzerPromoId, value);
  await appendOrgAudit(scope.organizationId, {
    actorId: scope.actorId,
    action: "intel.email.publisher_set",
    targetType: "intel_email",
    targetId: email.id,
    metadata: { publisher: value.publisherName, brand: value.assignedBrandName, publication: value.assignedPublicationCode ?? value.assignedPublicationName },
  });
  go(`/ispy/emails/${email.id}`, { notice: assignedNotice(value) });
}

/** Match every email whose publisher was not set by hand against iSpy's publisher list again. */
export async function matchEmailPublishersAction() {
  const scope = await writeScope("/ispy/captures");
  const changed = await rematchEmailPublishers(scope.organizationId, scope.brand.id);
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "intel.emails.publishers_matched", targetType: "intel_email", targetId: String(changed) });
  go("/ispy/captures", { notice: changed ? `${changed} email${changed === 1 ? "" : "s"} matched to iSpy publishers.` : "Every email is already matched." });
}

export async function deleteVideo(formData: FormData) {
  await assertAgentMay("delete", "vidripper");
  const scope = await writeScope("/vidripper");
  const video = await ownVideo(scope, text(formData, "videoId", 40));
  const db = tenantDb(scope.organizationId);
  await db.intelVideo.updateMany({ where: { id: video.id }, data: { deletedAt: new Date() } });
  await db.intelVideoFrame.deleteMany({ where: { videoId: video.id } });
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "intel.video.deleted", targetType: "intel_video", targetId: video.id });
  go("/vidripper", { notice: "Video deleted." });
}

export async function sendVideoToAnalyzer(formData: FormData) {
  const scope = await writeScope("/vidripper");
  const video = await ownVideo(scope, text(formData, "videoId", 40));
  const refused = await promoAnalyzerRefusal();
  if (refused) go(`/vidripper/${video.id}`, { error: refused });
  // A promo name typed on the send form (the capture had no creative code and no name) is saved on the capture first.
  const typedName = typedPromoName(text(formData, "promoName", 200), [video.headline, video.title]);
  if (typedName) {
    await tenantDb(scope.organizationId).intelVideo.updateMany({ where: { id: video.id }, data: { promoName: typedName } });
    await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "intel.video.updated", targetType: "intel_video", targetId: video.id, metadata: { promoName: typedName } });
  }
  const result = await sendVideoToPromoAnalyzer(
{ organizationId: scope.organizationId, brand: scope.brand, videoId: video.id, actorId: scope.actorId });
  if ("error" in result) go(`/vidripper/${video.id}`, { error: result.error });
  after(result.start);
  redirect(`/promo-studio/${result.promoId}`);
}

// ── Landing pages ───────────────────────────────────────────────────────────

export async function fetchEmailLanding(formData: FormData) {
  const scope = await writeScope("/ispy/captures");
  const emailId = text(formData, "emailId", 40);
  if (!UUID.test(emailId)) go("/ispy/captures");
  const row = await captureEmailLanding({ organizationId: scope.organizationId, brandId: scope.brand.id, emailId, force: true });
  if (!row) go(`/ispy/emails/${emailId}`, { error: "This email has no landing page link to fetch." });
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "intel.landing.fetched", targetType: "intel_email", targetId: emailId });
  if (row.status !== "OK") go(`/ispy/emails/${emailId}`, { error: `The landing page could not be read: ${row.error ?? "unknown error"}` });
  if (formData.get("reextract") === "1" && aiConfigured()) {
    await tenantDb(scope.organizationId).intelEmail.updateMany({ where: { id: emailId, brandId: scope.brand.id }, data: { extractionStatus: "QUEUED", extractionError: null } });
    after(() => drainExtractions({ organizationId: scope.organizationId, brand: scope.brand, actorId: scope.actorId }));
    go(`/ispy/emails/${emailId}`, { notice: "Landing page fetched. Extraction is running again with it." });
  }
  go(`/ispy/emails/${emailId}`, { notice: "Landing page fetched." });
}

// ── Topics, and re-linking to the Publications registry ──────────────────────
// Experts are registry gurus and lists are registry lists: they are added and edited in Console → Publications, not
// here. Only topics are Intel's own.

const TOPICS = "/ispy/topics";

async function ownTopic(scope: IntelScope, entityId: string) {
  if (!UUID.test(entityId)) go(TOPICS, { error: "That topic no longer exists." });
  const entity = await tenantDb(scope.organizationId).intelEntity.findFirst({ where: { id: entityId, brandId: scope.brand.id, kind: "topic", deletedAt: null } });
  if (!entity) go(TOPICS, { error: "That topic no longer exists." });
  return entity;
}

export async function createEntity(formData: FormData) {
  const scope = await writeScope(TOPICS);
  const fields = normalizeEntityInput("topic", { name: text(formData, "name", 200), aliases: text(formData, "aliases", 4000), category: "", notes: "" });
  if (!fields.name) go(TOPICS, { error: "Give it a name." });
  const conflict = nameConflict(await loadTopics(scope.organizationId, scope.brand.id), { id: "", kind: "topic", name: fields.name, aliases: fields.aliases });
  if (conflict) go(TOPICS, { error: conflict });
  const row = await tenantDb(scope.organizationId).intelEntity.create({
    data: { organizationId: scope.organizationId, brandId: scope.brand.id, kind: "topic", ...fields, autoCreated: false },
    select: { id: true },
  });
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "intel.registry.created", targetType: "intel_entity", targetId: row.id });
  go(`/ispy/registry/${row.id}`, { notice: 'Topic added. Use "Rebuild links" on the Topics page to link existing emails to it.' });
}

export async function updateEntity(formData: FormData) {
  const scope = await writeScope(TOPICS);
  const entity = await ownTopic(scope, text(formData, "entityId", 40));
  const back = `/ispy/registry/${entity.id}`;
  const fields = normalizeEntityInput("topic", { name: text(formData, "name", 200), aliases: text(formData, "aliases", 4000), category: "", notes: text(formData, "notes", 4000) });
  if (!fields.name) go(back, { error: "Give it a name." });
  const conflict = nameConflict(await loadTopics(scope.organizationId, scope.brand.id), { id: entity.id, kind: "topic", name: fields.name, aliases: fields.aliases });
  if (conflict) go(back, { error: conflict });
  await tenantDb(scope.organizationId).intelEntity.updateMany({ where: { id: entity.id }, data: { ...fields, autoCreated: false } });
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "intel.registry.updated", targetType: "intel_entity", targetId: entity.id });
  go(back, { notice: "Saved." });
}

export async function toggleEntityIgnored(formData: FormData) {
  const scope = await writeScope(TOPICS);
  const entity = await ownTopic(scope, text(formData, "entityId", 40));
  await tenantDb(scope.organizationId).intelEntity.updateMany({ where: { id: entity.id }, data: { ignored: !entity.ignored } });
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: entity.ignored ? "intel.registry.restored" : "intel.registry.ignored", targetType: "intel_entity", targetId: entity.id });
  const back = text(formData, "back", 300);
  go(back.startsWith("/ispy/") ? back : `/ispy/registry/${entity.id}`, {
    notice: entity.ignored ? `${entity.name} is back in the lists.` : `${entity.name} is ignored: hidden from filters and counts, and never re-created.`,
  });
}

export async function mergeEntityAction(formData: FormData) {
  await assertAgentMay("delete", "intel");
  const scope = await writeScope(TOPICS);
  const source = await ownTopic(scope, text(formData, "entityId", 40));
  const targetId = text(formData, "targetId", 40);
  const result = await mergeEntities({ organizationId: scope.organizationId, brandId: scope.brand.id, sourceId: source.id, targetId, actorId: scope.actorId });
  if ("error" in result) go(`/ispy/registry/${source.id}`, { error: result.error });
  go(`/ispy/registry/${targetId}`, { notice: `Merged "${source.name}" into this one. ${result.moved} link${result.moved === 1 ? "" : "s"} moved; that spelling now resolves here.` });
}

export async function deleteEntity(formData: FormData) {
  await assertAgentMay("delete", "intel");
  const scope = await writeScope(TOPICS);
  const entity = await ownTopic(scope, text(formData, "entityId", 40));
  const db = tenantDb(scope.organizationId);
  await db.intelEntityRef.deleteMany({ where: { entityId: entity.id } });
  await db.intelEntity.updateMany({ where: { id: entity.id }, data: { deletedAt: new Date() } });
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "intel.registry.deleted", targetType: "intel_entity", targetId: entity.id });
  go(TOPICS, { notice: `${entity.name} deleted. It comes back if an email names it again; ignore it to stop that.` });
}

/** Re-link every email and video to registry gurus and lists and to topics (after Publications changes). */
export async function rebuildLinks(formData: FormData) {
  const kind = text(formData, "kind", 20);
  const back = kind === "list" ? "/ispy/lists" : kind === "topic" ? TOPICS : "/ispy/experts";
  const scope = await writeScope(back);
  const count = await relinkAll(scope.organizationId, scope.brand.id);
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "intel.registry.relinked", targetType: "brand", targetId: scope.brand.id, metadata: { relinked: count } });
  go(back, { notice: `Re-linked ${count} emails and videos to gurus, lists and topics.` });
}

// ── Settings ────────────────────────────────────────────────────────────────

export async function saveDigestSettings(formData: FormData) {
  const scope = await writeScope("/ispy/settings");
  const webhook = text(formData, "slackWebhook", 500);
  if (webhook && !isSlackWebhookUrl(webhook)) go("/ispy/settings", { error: "That is not a Slack incoming webhook URL (https://hooks.slack.com/services/…)." });
  const emails = parseDigestEmails(text(formData, "digestEmails", 3000));
  const current = await readSettings(scope.organizationId, scope.brand.id);
  const enabled = formData.get("digestEnabled") === "on";
  if (enabled && !webhook && !current.slackWebhookEnc && !emails.length) go("/ispy/settings", { error: "Add a Slack webhook or at least one email address before turning the digest on." });
  await writeSettings(scope.organizationId, scope.brand.id, {
    digestEnabled: enabled,
    digestEmails: emails,
    autoLanding: formData.get("autoLanding") === "on",
    ...(webhook ? { slackWebhookEnc: encryptToken(webhook, authSecret()) } : {}),
  });
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "intel.settings.updated", targetType: "intel_settings", targetId: scope.brand.id });
  go("/ispy/settings", { notice: "Settings saved." });
}

export async function removeSlackWebhook() {
  await assertAgentMay("delete", "intel");
  const scope = await writeScope("/ispy/settings");
  await writeSettings(scope.organizationId, scope.brand.id, { slackWebhookEnc: null });
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "intel.settings.slack-removed", targetType: "intel_settings", targetId: scope.brand.id });
  go("/ispy/settings", { notice: "Slack webhook removed." });
}

export async function sendDigestNow() {
  const scope = await writeScope("/ispy/settings");
  const outcome = await sendBrandDigest({ organizationId: scope.organizationId, brand: scope.brand, week: lastCompleteWeek(), force: true });
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "intel.digest.sent", targetType: "intel_settings", targetId: scope.brand.id });
  if (outcome.skipped) go("/ispy/settings", { error: `Not sent: ${outcome.skipped}.` });
  if (!outcome.sent) go("/ispy/settings", { error: outcome.error ?? "The digest was not sent." });
  go("/ispy/settings", { notice: `Last week's digest sent${outcome.slack === "sent" ? " to Slack" : ""}${outcome.email === "sent" ? `${outcome.slack === "sent" ? " and" : ""} by email` : ""}.${outcome.error ? ` ${outcome.error}` : ""}` });
}
