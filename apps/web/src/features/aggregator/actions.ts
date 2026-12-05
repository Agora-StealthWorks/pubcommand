"use server";

import { assertAgentMay } from "@/lib/auth";
import { appendOrgAudit, tenantDb, type Prisma } from "@pubcommand/db";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { isEmail, normalizeEmail } from "../../../../../modules/research/access";
import {
  canEditFeed,
  canManageFeed,
  cleanTypeName,
  DEFAULT_DURATION,
  endsAtFor,
  HISTORY_WINDOWS,
  isDuration,
  isEngine,
  isFrequency,
  nextRunAfter,
  parseSourceInput,
  sourceLabel,
  typeKey,
  type HistoryWindow,
} from "../../../../../modules/aggregator/feed";
import { normalizePlan, type WizardAnswer } from "../../../../../modules/aggregator/prompts";
import { aggregatorContext, feedFor, type AggregatorViewer } from "./context";
import { retireArticleNotes, retireVoiceNote } from "./library";
import { ingestArticle, mergeDataType, runFeed } from "./pipeline";
import { LOGIN_METHODS, loginDomain, seal, testLogin } from "./logins";
import { sendArticlesToResearch } from "../research/from-aggregator";
import { researchContext } from "../research/context";

function text(formData: FormData, key: string, max = 300): string {
  return String(formData.get(key) ?? "").trim().slice(0, max);
}
const on = (formData: FormData, key: string) => ["on", "true", "1"].includes(text(formData, key, 5));

function go(path: string, message?: { error?: string; notice?: string }): never {
  const params = new URLSearchParams();
  if (message?.error) params.set("error", message.error);
  if (message?.notice) params.set("notice", message.notice);
  const query = params.toString();
  redirect(query ? `${path}${path.includes("?") ? "&" : "?"}${query}` : path);
}

async function viewerOrBack(): Promise<AggregatorViewer> {
  const context = await aggregatorContext();
  if (!context.ok) go("/aggregator", { error: context.error });
  return context.viewer;
}

async function feedOrBack(feedId: string, need: "edit" | "manage") {
  const viewer = await viewerOrBack();
  const found = await feedFor(viewer, feedId);
  if (!found) go("/aggregator", { error: "That feed no longer exists, or it is not shared with you." });
  const allowed = need === "manage" ? canManageFeed(found.access) : canEditFeed(found.access);
  if (!allowed) go(`/aggregator/${feedId}`, { error: need === "manage" ? "Only the feed's owner or an admin can change that." : "You can view this feed but not change it." });
  return { viewer, feed: found.feed };
}

function audit(viewer: AggregatorViewer, action: string, targetType: string, targetId: string, metadata?: Record<string, unknown>) {
  return appendOrgAudit(viewer.organizationId, { actorId: viewer.actorId, action, targetType, targetId, ...(metadata ? { metadata: metadata as Prisma.InputJsonValue } : {}) });
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

// ---------------------------------------------------------------------------
// Feeds
// ---------------------------------------------------------------------------

/** The wizard's last step: make the feed with its plan, starting data types and seed sources, then run it once. */
export async function createFeed(formData: FormData) {
  const viewer = await viewerOrBack();
  if (!viewer.canWrite) go("/aggregator", { error: "You need aggregator.write to make a feed." });
  const topic = text(formData, "topic", 1500);
  if (topic.length < 4) go("/aggregator/new", { error: "Say what the feed should look for." });
  const name = text(formData, "name", 120) || topic.slice(0, 60);
  const questions = parseJson<{ question: string; kind: string; options: string[] }[]>(String(formData.get("questions") ?? "[]"), []);
  const answers = parseJson<WizardAnswer[]>(String(formData.get("answers") ?? "[]"), []).slice(0, 8);
  const plan = normalizePlan(parseJson<unknown>(String(formData.get("plan") ?? "{}"), {}), topic);
  const frequency = isFrequency(text(formData, "frequency", 20)) ? (text(formData, "frequency", 20) as Parameters<typeof nextRunAfter>[0]) : "EVERY_6H";
  const duration = isDuration(text(formData, "duration", 10)) ? (text(formData, "duration", 10) as Parameters<typeof endsAtFor>[0]) : DEFAULT_DURATION;
  const settings = await tenantDb(viewer.organizationId).aggregatorSettings.findFirst({ where: { organizationId: viewer.organizationId } });
  const engine = isEngine(text(formData, "engine", 20)) ? text(formData, "engine", 20) : (settings?.defaultEngine ?? "PUBCOMMAND");
  const now = new Date();
  const history = text(formData, "history", 5) as HistoryWindow;
  const db = tenantDb(viewer.organizationId);
  const feed = await db.aggregatorFeed.create({
    data: {
      organizationId: viewer.organizationId,
      brandId: viewer.brandId,
      ownerId: viewer.userId,
      name,
      topic,
      brief: { questions, answers, plan } as unknown as Prisma.InputJsonValue,
      visibility: on(formData, "shareOrg") ? "ORG" : "PRIVATE",
      frequency,
      nextRunAt: frequency === "MANUAL" ? null : now,
      endsAt: endsAtFor(duration, now, text(formData, "until", 10)),
      scanX: on(formData, "scanX"),
      collectCharts: on(formData, "collectCharts"),
      engine,
      ...(history in HISTORY_WINDOWS ? { historyStatus: "QUEUED", historyFrom: new Date(now.getTime() - HISTORY_WINDOWS[history] * 86_400_000) } : {}),
    },
    select: { id: true },
  });
  for (const name of plan.dataTypes) await db.aggregatorDataType.create({ data: { organizationId: viewer.organizationId, feedId: feed.id, name, origin: "AI" } }).catch(() => undefined);
  for (const domain of plan.seedDomains.slice(0, 10)) await trackSource(viewer, feed.id, domain, "agent", "TRACKED");
  const researchId = text(formData, "researchProjectId", 40);
  if (researchId) await linkResearch(viewer, researchId, feed.id);
  await audit(viewer, "aggregator.feed.created", "aggregator_feed", feed.id, { engine, frequency, duration, scanX: on(formData, "scanX") });
  if (engine !== "GROKBOT") after(() => runFeed({ organizationId: viewer.organizationId, feedId: feed.id, kind: "manual", actorId: viewer.actorId }));
  go(`/aggregator/${feed.id}`, { notice: engine === "GROKBOT" ? "Feed created. GrokBot can now add articles to it." : "Feed created. The first articles arrive in a few minutes." });
}

/** A Research Extractor project started this feed (step 2 of a new project): link them, if the person owns the project. */
async function linkResearch(viewer: AggregatorViewer, projectId: string, feedId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) return;
  const result = await tenantDb(viewer.organizationId).researchProject.updateMany({ where: { id: projectId, ownerId: viewer.userId, deletedAt: null, feedId: null }, data: { feedId } });
  if (result.count) await audit(viewer, "research.project.feed_linked", "research_project", projectId, { feedId });
}

export async function updateFeed(formData: FormData) {
  const { viewer, feed } = await feedOrBack(text(formData, "feedId", 40), "edit");
  const back = `/aggregator/${feed.id}/settings`;
  const frequency = isFrequency(text(formData, "frequency", 20)) ? text(formData, "frequency", 20) : feed.frequency;
  const engine = isEngine(text(formData, "engine", 20)) ? text(formData, "engine", 20) : feed.engine;
  const duration = text(formData, "duration", 10);
  const now = new Date();
  const endsAt = duration === "keep" || !isDuration(duration) ? feed.endsAt : endsAtFor(duration, now, text(formData, "until", 10));
  const hour = Number.parseInt(text(formData, "digestHour", 2), 10);
  const digestHour = Number.isFinite(hour) ? Math.min(23, Math.max(0, hour)) : feed.digestHour;
  const ended = feed.status === "ENDED" && (!endsAt || endsAt.getTime() > now.getTime());
  await tenantDb(viewer.organizationId).aggregatorFeed.updateMany({
    where: { id: feed.id },
    data: {
      name: text(formData, "name", 120) || feed.name,
      frequency,
      engine,
      endsAt,
      digestHour,
      scanX: on(formData, "scanX"),
      collectCharts: on(formData, "collectCharts"),
      ...(frequency !== feed.frequency ? { nextRunAt: frequency === "MANUAL" ? null : nextRunAfter(frequency as Parameters<typeof nextRunAfter>[0], feed.lastRunAt ?? now) } : {}),
      // Giving an ended feed a new end date starts it again.
      ...(ended ? { status: "ACTIVE", nextRunAt: frequency === "MANUAL" ? null : now } : {}),
    },
  });
  await audit(viewer, "aggregator.feed.updated", "aggregator_feed", feed.id, { frequency, engine, restarted: ended });
  go(back, { notice: ended ? "Saved. The feed is running again." : "Saved." });
}

export async function setFeedStatus(formData: FormData) {
  const { viewer, feed } = await feedOrBack(text(formData, "feedId", 40), "edit");
  const status = text(formData, "status", 10) === "PAUSED" ? "PAUSED" : "ACTIVE";
  if (status === "ACTIVE" && feed.endsAt && feed.endsAt.getTime() <= Date.now()) go(`/aggregator/${feed.id}/settings`, { error: "This feed has ended. Choose how long it should keep running, then save." });
  await tenantDb(viewer.organizationId).aggregatorFeed.updateMany({ where: { id: feed.id }, data: { status, ...(status === "ACTIVE" && feed.frequency !== "MANUAL" ? { nextRunAt: new Date() } : {}) } });
  await audit(viewer, status === "PAUSED" ? "aggregator.feed.paused" : "aggregator.feed.resumed", "aggregator_feed", feed.id);
  go(`/aggregator/${feed.id}`, { notice: status === "PAUSED" ? "Paused. Nothing new is collected until you resume." : "Resumed." });
}

export async function deleteFeed(formData: FormData) {
  await assertAgentMay("delete", "aggregator");
  const { viewer, feed } = await feedOrBack(text(formData, "feedId", 40), "manage");
  if (text(formData, "confirm", 120) !== feed.name) go(`/aggregator/${feed.id}/settings`, { error: "Type the feed name exactly to delete it." });
  await tenantDb(viewer.organizationId).aggregatorFeed.updateMany({ where: { id: feed.id }, data: { deletedAt: new Date(), status: "ENDED", nextRunAt: null } });
  await audit(viewer, "aggregator.feed.deleted", "aggregator_feed", feed.id);
  go("/aggregator", { notice: "Feed deleted." });
}

export async function setFeedSharing(formData: FormData) {
  const { viewer, feed } = await feedOrBack(text(formData, "feedId", 40), "manage");
  const visibility = on(formData, "shareOrg") ? "ORG" : "PRIVATE";
  await tenantDb(viewer.organizationId).aggregatorFeed.updateMany({ where: { id: feed.id }, data: { visibility } });
  await audit(viewer, "aggregator.feed.visibility", "aggregator_feed", feed.id, { visibility });
  go(`/aggregator/${feed.id}/settings`, { notice: visibility === "ORG" ? "Everyone in the organization with the app can now view this feed." : "Only you and the people below can see this feed." });
}

export async function addFeedShare(formData: FormData) {
  const { viewer, feed } = await feedOrBack(text(formData, "feedId", 40), "manage");
  const email = normalizeEmail(text(formData, "email", 254));
  if (!isEmail(email)) go(`/aggregator/${feed.id}/settings`, { error: "Enter a valid email address." });
  const permission = text(formData, "permission", 10) === "edit" ? "edit" : "view";
  const db = tenantDb(viewer.organizationId);
  const updated = await db.aggregatorShare.updateMany({ where: { feedId: feed.id, email }, data: { permission } });
  if (!updated.count) await db.aggregatorShare.create({ data: { organizationId: viewer.organizationId, feedId: feed.id, email, permission, createdById: viewer.actorId } });
  await audit(viewer, "aggregator.feed.shared", "aggregator_feed", feed.id, { permission });
  go(`/aggregator/${feed.id}/settings`, { notice: "Shared." });
}

export async function removeFeedShare(formData: FormData) {
  const { viewer, feed } = await feedOrBack(text(formData, "feedId", 40), "manage");
  await tenantDb(viewer.organizationId).aggregatorShare.deleteMany({ where: { feedId: feed.id, id: text(formData, "shareId", 40) } });
  await audit(viewer, "aggregator.feed.unshared", "aggregator_feed", feed.id);
  go(`/aggregator/${feed.id}/settings`, { notice: "Removed." });
}

export async function runFeedNow(formData: FormData) {
  const { viewer, feed } = await feedOrBack(text(formData, "feedId", 40), "edit");
  if (feed.engine === "GROKBOT") go(`/aggregator/${feed.id}`, { error: "Only GrokBot collects for this feed. Change Who collects in Settings to let PubCommand run it." });
  await audit(viewer, "aggregator.feed.run_requested", "aggregator_feed", feed.id);
  after(() => runFeed({ organizationId: viewer.organizationId, feedId: feed.id, kind: "manual", actorId: viewer.actorId }));
  go(`/aggregator/${feed.id}`, { notice: "Running now. New articles appear in a few minutes." });
}

export async function startHistoricalCrawl(formData: FormData) {
  const { viewer, feed } = await feedOrBack(text(formData, "feedId", 40), "edit");
  const window = text(formData, "window", 5) as HistoryWindow;
  const since = text(formData, "since", 10);
  const now = Date.now();
  const from = window in HISTORY_WINDOWS ? new Date(now - HISTORY_WINDOWS[window] * 86_400_000) : /^\d{4}-\d{2}-\d{2}$/.test(since) ? new Date(`${since}T00:00:00Z`) : null;
  if (!from || Number.isNaN(from.getTime()) || from.getTime() >= now) go(`/aggregator/${feed.id}/settings`, { error: "Pick how far back to look." });
  const earliest = new Date(now - 2 * 365 * 86_400_000);
  await tenantDb(viewer.organizationId).aggregatorFeed.updateMany({ where: { id: feed.id }, data: { historyStatus: "QUEUED", historyFrom: from < earliest ? earliest : from, historyCursor: 0, historyError: null } });
  await audit(viewer, "aggregator.feed.history_started", "aggregator_feed", feed.id, { from: from.toISOString().slice(0, 10) });
  go(`/aggregator/${feed.id}/settings`, { notice: "Historical crawl started. It works through one week at a time; older articles appear over the next hours." });
}

// ---------------------------------------------------------------------------
// Articles
// ---------------------------------------------------------------------------

export async function addArticle(formData: FormData) {
  const { viewer, feed } = await feedOrBack(text(formData, "feedId", 40), "edit");
  const url = text(formData, "url", 2000);
  const pasted = String(formData.get("text") ?? "").slice(0, 300_000);
  if (!url && pasted.trim().length < 80) go(`/aggregator/${feed.id}?add=1`, { error: "Paste a link, or at least a few sentences of the article." });
  const full = await tenantDb(viewer.organizationId).aggregatorFeed.findFirst({ where: { id: feed.id } });
  if (!full) go("/aggregator");
  after(async () => {
    const result = await ingestArticle({ organizationId: viewer.organizationId, feed: full, url: url || null, text: pasted || null, title: text(formData, "title", 300) || null, detectedVia: "manual", addedById: viewer.actorId });
    if (result.articleId) await audit(viewer, "aggregator.article.added", "aggregator_article", result.articleId, { status: result.status });
  });
  go(`/aggregator/${feed.id}`, { notice: "Adding the article. It appears in a minute once it has been read." });
}

export async function deleteArticle(formData: FormData) {
  await assertAgentMay("delete", "aggregator");
  const { viewer, feed } = await feedOrBack(text(formData, "feedId", 40), "edit");
  const articleId = text(formData, "articleId", 40);
  const db = tenantDb(viewer.organizationId);
  const article = await db.aggregatorArticle.findFirst({ where: { id: articleId, feedId: feed.id }, select: { url: true, contentHash: true, assets: { select: { originalUrl: true } } } });
  const removed = await db.aggregatorArticle.deleteMany({ where: { id: articleId, feedId: feed.id } });
  if (removed.count) {
    await audit(viewer, "aggregator.article.deleted", "aggregator_article", articleId);
    // A deleted article stops teaching the Content Library (unless another feed still holds the same story).
    if (article) await retireArticleNotes({ id: articleId, url: article.url, contentHash: article.contentHash, chartUrls: article.assets.map((a) => a.originalUrl) });
  }
  go(`/aggregator/${feed.id}`, { notice: "Article removed." });
}

/** Send one or more articles to a Research Extractor project (an existing one, or a new one made here). */
export async function sendToResearch(formData: FormData) {
  const { viewer, feed } = await feedOrBack(text(formData, "feedId", 40), "edit");
  const back = `/aggregator/${feed.id}`;
  if (!viewer.canResearchWrite) go(back, { error: "You need Research Extractor (research.write) to send articles there." });
  const ids = formData.getAll("articleId").map((value) => String(value).slice(0, 40)).filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 25);
  if (!ids.length) go(back, { error: "Pick at least one article." });
  const articles = await tenantDb(viewer.organizationId).aggregatorArticle.findMany({ where: { id: { in: ids }, feedId: feed.id, status: "READY" }, select: { id: true, title: true, url: true, fullText: true, bigIdea: true, author: true } });
  const research = await researchContext();
  if (!research.ok) go(back, { error: research.error });
  const result = await sendArticlesToResearch(research.viewer, {
    target: text(formData, "projectId", 40),
    newProject: { name: text(formData, "newName", 160) || feed.name, kind: text(formData, "kind", 10) === "EDITORIAL" ? "EDITORIAL" : "PROMO", promoProjectId: text(formData, "promoProjectId", 40) || null },
    feedId: feed.id,
    articles,
  });
  if (!result.ok) go(back, { error: result.error });
  for (const article of articles) await audit(viewer, "aggregator.article.sent_to_research", "aggregator_article", article.id, { projectId: result.projectId });
  go(back, { notice: `Sent ${articles.length === 1 ? "the article" : `${articles.length} articles`} to Research Extractor. Its cards appear there in a minute.` });
}

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------

async function trackSource(viewer: AggregatorViewer, feedId: string, raw: string, discoveredBy: "user" | "agent", state: "TRACKED" | "SUGGESTED") {
  const key = parseSourceInput(raw);
  if (!key) return null;
  const db = tenantDb(viewer.organizationId);
  let source = await db.aggregatorSource.findFirst({ where: { kind: key.kind, key: key.key } });
  if (!source) {
    source = await db.aggregatorSource
      .create({ data: { organizationId: viewer.organizationId, kind: key.kind, key: key.key, name: sourceLabel(key), homepage: key.kind === "site" ? `https://${key.key}/` : `https://x.com/${key.key}`, discoveredBy, createdById: viewer.actorId } })
      .catch(() => db.aggregatorSource.findFirst({ where: { kind: key.kind, key: key.key } }));
  }
  if (!source) return null;
  const updated = await db.aggregatorFeedSource.updateMany({ where: { feedId, sourceId: source.id }, data: { state, mutedAt: null, mutedById: null } });
  if (!updated.count) await db.aggregatorFeedSource.create({ data: { organizationId: viewer.organizationId, feedId, sourceId: source.id, state } }).catch(() => undefined);
  return source;
}

export async function addFeedSource(formData: FormData) {
  const { viewer, feed } = await feedOrBack(text(formData, "feedId", 40), "edit");
  const back = `/aggregator/${feed.id}/sources`;
  const source = await trackSource(viewer, feed.id, text(formData, "source", 300), "user", "TRACKED");
  if (!source) go(back, { error: "Enter a website (example.com) or an X account (@name)." });
  await audit(viewer, "aggregator.source.added", "aggregator_source", source.id, { feedId: feed.id });
  go(back, { notice: `${source.name} is tracked. The agent checks it on every run.` });
}

export async function setSourceState(formData: FormData) {
  const { viewer, feed } = await feedOrBack(text(formData, "feedId", 40), "edit");
  const back = text(formData, "back", 200).startsWith(`/aggregator/${feed.id}`) ? text(formData, "back", 200) : `/aggregator/${feed.id}/sources`;
  const raw = text(formData, "state", 10);
  const state = raw === "MUTED" || raw === "TRACKED" || raw === "SUGGESTED" ? raw : null;
  if (!state) go(back);
  const db = tenantDb(viewer.organizationId);
  const where = text(formData, "linkId", 40) ? { id: text(formData, "linkId", 40), feedId: feed.id } : { sourceId: text(formData, "sourceId", 40), feedId: feed.id };
  const link = await db.aggregatorFeedSource.findFirst({ where, select: { id: true, sourceId: true, learnVoice: true, source: { select: { kind: true, key: true } } } });
  if (!link) go(back, { error: "That source is not in this feed." });
  // Learn voice needs a tracked source, so muting or moving back to Suggested turns it off.
  await db.aggregatorFeedSource.updateMany({ where: { id: link.id }, data: { state, ...(state === "MUTED" ? { mutedAt: new Date(), mutedById: viewer.actorId, learnVoice: false } : { mutedAt: null, mutedById: null }), ...(state === "SUGGESTED" ? { learnVoice: false } : {}) } });
  // A muted source's writing-voice note is taken back (unless another feed still learns from it).
  if (state !== "TRACKED" && link.learnVoice) await retireVoiceNote(link.source, sourceLabel(link.source));
  await audit(viewer, `aggregator.source.${state.toLowerCase()}`, "aggregator_source", link.sourceId, { feedId: feed.id });
  go(back, { notice: state === "MUTED" ? "Muted. The agents will not use this source in this feed." : state === "TRACKED" ? "Tracked." : "Saved." });
}

export async function setLearnVoice(formData: FormData) {
  const { viewer, feed } = await feedOrBack(text(formData, "feedId", 40), "edit");
  const learnVoice = on(formData, "learnVoice");
  const db = tenantDb(viewer.organizationId);
  const link = await db.aggregatorFeedSource.findFirst({ where: { id: text(formData, "linkId", 40), feedId: feed.id }, select: { id: true, sourceId: true, state: true, source: { select: { kind: true, key: true } } } });
  if (!link) go(`/aggregator/${feed.id}/sources`, { error: "That source is not in this feed." });
  if (learnVoice && link.state !== "TRACKED") go(`/aggregator/${feed.id}/sources`, { error: "Track the source first." });
  await db.aggregatorFeedSource.updateMany({ where: { id: link.id }, data: { learnVoice } });
  // Turning it off takes back the writing-voice note (unless another feed still learns from this source).
  if (!learnVoice) await retireVoiceNote(link.source, sourceLabel(link.source));
  await audit(viewer, learnVoice ? "aggregator.source.voice_on" : "aggregator.source.voice_off", "aggregator_source", link.sourceId, { feedId: feed.id });
  go(`/aggregator/${feed.id}/sources`, { notice: learnVoice ? "Learn voice is on: new articles from this source teach its writing style." : "Learn voice is off." });
}

// ---------------------------------------------------------------------------
// Data types
// ---------------------------------------------------------------------------

export async function setDataTypeEnabled(formData: FormData) {
  const { viewer, feed } = await feedOrBack(text(formData, "feedId", 40), "edit");
  const enabled = on(formData, "enabled");
  const id = text(formData, "typeId", 40);
  const updated = await tenantDb(viewer.organizationId).aggregatorDataType.updateMany({ where: { id, feedId: feed.id, mergedIntoId: null }, data: { enabled } });
  if (updated.count) await audit(viewer, enabled ? "aggregator.data_type.enabled" : "aggregator.data_type.disabled", "aggregator_data_type", id, { feedId: feed.id });
  go(`/aggregator/${feed.id}/sources`, { notice: enabled ? "Turned on." : "Turned off. New articles will not be filed under it." });
}

export async function addDataType(formData: FormData) {
  const { viewer, feed } = await feedOrBack(text(formData, "feedId", 40), "edit");
  const name = cleanTypeName(text(formData, "name", 60));
  if (!name) go(`/aggregator/${feed.id}/sources`, { error: "Name the data type." });
  const db = tenantDb(viewer.organizationId);
  const existing = (await db.aggregatorDataType.findMany({ where: { feedId: feed.id }, select: { name: true } })).some((row) => typeKey(row.name) === typeKey(name));
  if (existing) go(`/aggregator/${feed.id}/sources`, { error: "This feed already has that data type." });
  const created = await db.aggregatorDataType.create({ data: { organizationId: viewer.organizationId, feedId: feed.id, name, description: text(formData, "description", 300), origin: "USER" }, select: { id: true } });
  await audit(viewer, "aggregator.data_type.created", "aggregator_data_type", created.id, { feedId: feed.id });
  go(`/aggregator/${feed.id}/sources`, { notice: "Added." });
}

export async function renameDataType(formData: FormData) {
  const { viewer, feed } = await feedOrBack(text(formData, "feedId", 40), "edit");
  const id = text(formData, "typeId", 40);
  const name = cleanTypeName(text(formData, "name", 60));
  if (!name) go(`/aggregator/${feed.id}/sources`, { error: "Name the data type." });
  const ok = await tenantDb(viewer.organizationId).aggregatorDataType.updateMany({ where: { id, feedId: feed.id }, data: { name } }).catch(() => ({ count: 0 }));
  if (!ok.count) go(`/aggregator/${feed.id}/sources`, { error: "That name is taken in this feed." });
  await audit(viewer, "aggregator.data_type.renamed", "aggregator_data_type", id, { feedId: feed.id });
  go(`/aggregator/${feed.id}/sources`, { notice: "Renamed." });
}

export async function mergeDataTypes(formData: FormData) {
  const { viewer, feed } = await feedOrBack(text(formData, "feedId", 40), "edit");
  const from = text(formData, "typeId", 40);
  const into = text(formData, "intoId", 40);
  const db = tenantDb(viewer.organizationId);
  const both = await db.aggregatorDataType.count({ where: { id: { in: [from, into] }, feedId: feed.id } });
  if (both !== 2 || !(await mergeDataType(viewer.organizationId, from, into))) go(`/aggregator/${feed.id}/sources`, { error: "Pick two different data types of this feed." });
  await audit(viewer, "aggregator.data_type.merged", "aggregator_data_type", from, { feedId: feed.id, into });
  go(`/aggregator/${feed.id}/sources`, { notice: "Merged. Its articles moved, and new matches go to the kept type." });
}

// ---------------------------------------------------------------------------
// Organization settings and logins
// ---------------------------------------------------------------------------

export async function saveAggregatorSettings(formData: FormData) {
  const viewer = await viewerOrBack();
  if (!viewer.isAdmin) go("/aggregator/settings", { error: "Only organization admins can change these settings." });
  const defaultEngine = isEngine(text(formData, "defaultEngine", 20)) ? text(formData, "defaultEngine", 20) : "PUBCOMMAND";
  const cap = Math.min(100_000, Math.max(0, Number.parseInt(text(formData, "monthlyArticleCap", 7), 10) || 0));
  const grokInstructions = String(formData.get("grokInstructions") ?? "").trim().slice(0, 4000);
  const db = tenantDb(viewer.organizationId);
  const updated = await db.aggregatorSettings.updateMany({ where: { organizationId: viewer.organizationId }, data: { defaultEngine, monthlyArticleCap: cap, grokInstructions } });
  if (!updated.count) await db.aggregatorSettings.create({ data: { organizationId: viewer.organizationId, defaultEngine, monthlyArticleCap: cap, grokInstructions } });
  await appendOrgAudit(viewer.organizationId, { actorId: viewer.actorId, action: "aggregator.settings.updated", targetType: "aggregator_settings", targetId: viewer.organizationId, metadata: { defaultEngine, monthlyArticleCap: cap } });
  go("/aggregator/settings", { notice: "Saved." });
}

export async function addLogin(formData: FormData) {
  const viewer = await viewerOrBack();
  if (!viewer.canWrite) go("/aggregator/settings", { error: "You need aggregator.write to save logins." });
  const domain = loginDomain(text(formData, "domain", 200));
  const method = text(formData, "method", 10);
  const secret = String(formData.get("secret") ?? "").trim().slice(0, 8000);
  const username = text(formData, "username", 200);
  if (!domain) go("/aggregator/settings", { error: "Enter the site, like example.com." });
  if (!(LOGIN_METHODS as readonly string[]).includes(method)) go("/aggregator/settings", { error: "Pick how to sign in." });
  if (!secret) go("/aggregator/settings", { error: method === "cookie" ? "Paste the cookie." : "Enter the password." });
  if (method !== "cookie" && !username) go("/aggregator/settings", { error: "Enter the user name or email." });
  const loginUrl = text(formData, "loginUrl", 2000);
  if (method === "form" && !/^https:\/\//i.test(loginUrl)) go("/aggregator/settings", { error: "Enter the login page address (https://…)." });
  const db = tenantDb(viewer.organizationId);
  const data = {
    method,
    loginUrl: method === "form" ? loginUrl : null,
    userField: method === "form" ? text(formData, "userField", 60) || "username" : null,
    passField: method === "form" ? text(formData, "passField", 60) || "password" : null,
    usernameCipher: username ? seal(username) : null,
    secretCipher: seal(secret),
    sessionCipher: null,
    // Never any part of the password or cookie: the hint is shown to everyone a login is shared with.
    hint: method === "cookie" ? "pasted session" : `${username.slice(0, 2)}…`,
    lastError: null,
  };
  const existing = await db.aggregatorLogin.findFirst({ where: { ownerId: viewer.userId, domain }, select: { id: true } });
  const id = existing ? existing.id : (await db.aggregatorLogin.create({ data: { organizationId: viewer.organizationId, ownerId: viewer.userId, domain, ...data }, select: { id: true } })).id;
  if (existing) await db.aggregatorLogin.updateMany({ where: { id }, data });
  await appendOrgAudit(viewer.organizationId, { actorId: viewer.actorId, action: existing ? "aggregator.login.updated" : "aggregator.login.created", targetType: "aggregator_login", targetId: id, metadata: { domain, method } });
  const test = await testLogin(viewer.organizationId, id);
  go("/aggregator/settings", test.ok ? { notice: `Saved. ${test.message}` } : { error: `Saved, but the test failed: ${test.message}` });
}

async function loginOrBack(viewer: AggregatorViewer, loginId: string) {
  const login = await tenantDb(viewer.organizationId).aggregatorLogin.findFirst({ where: { id: loginId }, select: { id: true, ownerId: true, domain: true } });
  if (!login || (login.ownerId !== viewer.userId && !viewer.isAdmin)) go("/aggregator/settings", { error: "That login is not yours." });
  return login;
}

export async function testLoginAction(formData: FormData) {
  const viewer = await viewerOrBack();
  const login = await loginOrBack(viewer, text(formData, "loginId", 40));
  const result = await testLogin(viewer.organizationId, login.id, text(formData, "testUrl", 2000) || null);
  go("/aggregator/settings", result.ok ? { notice: result.message } : { error: result.message });
}

export async function deleteLogin(formData: FormData) {
  await assertAgentMay("delete", "aggregator");
  const viewer = await viewerOrBack();
  const login = await loginOrBack(viewer, text(formData, "loginId", 40));
  await tenantDb(viewer.organizationId).aggregatorLogin.deleteMany({ where: { id: login.id } });
  await appendOrgAudit(viewer.organizationId, { actorId: viewer.actorId, action: "aggregator.login.deleted", targetType: "aggregator_login", targetId: login.id, metadata: { domain: login.domain } });
  go("/aggregator/settings", { notice: "Login deleted." });
}

export async function shareLogin(formData: FormData) {
  const viewer = await viewerOrBack();
  if (!viewer.isAdmin) go("/aggregator/settings", { error: "Only organization admins can share a login." });
  const login = await loginOrBack(viewer, text(formData, "loginId", 40));
  const shared = on(formData, "shared");
  const db = tenantDb(viewer.organizationId);
  await db.aggregatorLogin.updateMany({ where: { id: login.id }, data: { sharedWithOrg: shared } });
  // The organization's sources show "signs in with a saved login" only for logins everyone's feeds may use.
  if (shared) await db.aggregatorSource.updateMany({ where: { kind: "site", key: login.domain, loginId: null }, data: { loginId: login.id } });
  else await db.aggregatorSource.updateMany({ where: { loginId: login.id }, data: { loginId: null } });
  await appendOrgAudit(viewer.organizationId, { actorId: viewer.actorId, action: shared ? "aggregator.login.shared" : "aggregator.login.unshared", targetType: "aggregator_login", targetId: login.id });
  go("/aggregator/settings", { notice: shared ? "Everyone's feeds may now use this login." : "Only its owner's feeds use this login now." });
}
