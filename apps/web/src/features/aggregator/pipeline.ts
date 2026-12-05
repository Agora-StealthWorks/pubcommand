import { aiProvider, runStructured } from "@pubcommand/ai";
import { appendOrgAudit, organizationsWithModule, rawPrisma, tenantDb } from "@pubcommand/db";
import { logAiUsage } from "../ai/usage";
import { FetchRefused, safeFetch } from "../research/fetch";
import { ingestUrl, ingestX } from "../research/ingest";
import { htmlTitle, htmlToText, normalizeText } from "../../../../../modules/research/ingest";
import { parsePostUrl } from "../../../../../modules/research/x";
import {
  easternDay,
  matchTypes,
  nextRunAfter,
  normalizeArticleUrl,
  obviousMerges,
  sourceKeyFor,
  sourceLabel,
  typeKey,
  isFrequency,
  type DetectedVia,
} from "../../../../../modules/aggregator/feed";
import { contentHash } from "../../../../../modules/aggregator/hash";
import { articleLinks, imageCandidates, publishedDate } from "../../../../../modules/aggregator/html";
import {
  aiFailure,
  CANDIDATES_SCHEMA,
  CHART_SCHEMA,
  CHART_SYSTEM,
  DIGEST_SCHEMA,
  DIGEST_SYSTEM,
  digestPrompt,
  DISCOVER_SYSTEM,
  discoverPrompt,
  normalizeCandidates,
  normalizeReading,
  READ_SCHEMA,
  READ_SYSTEM,
  readPrompt,
  TYPES_SCHEMA,
  TYPES_SYSTEM,
  VOICE_SCHEMA,
  VOICE_SYSTEM,
  X_SYSTEM,
  type Candidate,
  type FeedPlan,
  type ImageCandidate,
} from "../../../../../modules/aggregator/prompts";
import { libraryRef, writeLibraryNote } from "./library";
import { loginFor, loginHeaders } from "./logins";

/** Articles one scheduled or manual run reads at most; a historical batch reads a few more. */
export const MAX_PER_RUN = 12;
export const MAX_PER_HISTORY_BATCH = 20;
const MAX_CHARTS_PER_ARTICLE = 4;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
/** Grok searches X natively through OpenRouter. An admin can choose another model for "aggregator.x" in AI Models. */
export const X_MODEL = process.env.AGGREGATOR_X_MODEL?.trim() || "x-ai/grok-4";

type Feed = {
  id: string;
  organizationId: string;
  ownerId: string;
  name: string;
  topic: string;
  brief: unknown;
  scanX: boolean;
  collectCharts: boolean;
  frequency: string;
};

export function feedPlan(brief: unknown, topic: string): FeedPlan {
  const plan = ((brief ?? {}) as { plan?: Partial<FeedPlan> }).plan ?? {};
  const list = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
  return {
    summary: typeof plan.summary === "string" && plan.summary ? plan.summary : topic,
    queries: list(plan.queries).length ? list(plan.queries) : [topic],
    xQueries: list(plan.xQueries),
    seedDomains: list(plan.seedDomains),
    avoidDomains: list(plan.avoidDomains),
    dataTypes: list(plan.dataTypes),
    tickers: list(plan.tickers),
  };
}

async function track(organizationId: string, feature: string, actorId: string | null, answer: { usage?: { model: string; inputTokens: number; outputTokens: number } } | object) {
  const usage = (answer as { usage?: { model: string; inputTokens: number; outputTokens: number } }).usage;
  if (usage) await logAiUsage({ organizationId, moduleId: "aggregator", feature, actorId, usage });
}

/** Articles read this calendar month in the organization, against the cap in Content Aggregator settings. */
export async function monthlyRoomLeft(organizationId: string): Promise<number> {
  const db = tenantDb(organizationId);
  const settings = await db.aggregatorSettings.findFirst({ where: { organizationId }, select: { monthlyArticleCap: true } });
  const cap = settings?.monthlyArticleCap ?? 3000;
  if (!cap) return Number.POSITIVE_INFINITY;
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const used = await db.aggregatorArticle.count({ where: { createdAt: { gte: start }, detectedVia: { notIn: ["manual", "grokbot"] } } });
  return Math.max(0, cap - used);
}

// ---------------------------------------------------------------------------
// Reading one article
// ---------------------------------------------------------------------------

export type IngestInput = {
  organizationId: string;
  feed: Feed;
  url?: string | null;
  /** Pasted text (manual adds, GrokBot) wins over fetching. */
  text?: string | null;
  title?: string | null;
  detectedVia: DetectedVia;
  addedById?: string | null;
  runId?: string | null;
  /** The source a person picked or GrokBot named (otherwise the URL's site). */
  hint?: Partial<Candidate>;
};

export type IngestResult = { status: "added" | "duplicate" | "skipped" | "failed"; articleId?: string; reason?: string };

type Page = { text: string; title: string; html: string | null; finalUrl: string | null; readVia: string; publishedAt: string | null };

/** The address as given, if it is a web address (fetched as is: some sites need www. or http:). */
function fetchableUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

/** Fetch an article: X posts through X's embed data, sites with a saved login when there is one, readers as a fallback. */
async function fetchArticle(organizationId: string, ownerId: string, url: string): Promise<Page | { error: string }> {
  if (parsePostUrl(url)) {
    const outcome = await ingestX(url, "", "");
    return "error" in outcome ? outcome : { text: outcome.text, title: outcome.title, html: null, finalUrl: outcome.sourceRef, readVia: "x", publishedAt: null };
  }
  const login = await loginFor(organizationId, ownerId, url);
  if (login) {
    try {
      const page = await safeFetch(url, await loginHeaders(organizationId, login));
      const html = page.body.toString("utf8");
      const text = htmlToText(html);
      if (text.length > 400) return { text, title: htmlTitle(html) ?? "", html, finalUrl: page.url, readVia: "login", publishedAt: publishedDate(html) };
    } catch (error) {
      if (!(error instanceof FetchRefused)) throw error;
      await tenantDb(organizationId).aggregatorLogin.updateMany({ where: { id: login.id }, data: { lastError: error.message.slice(0, 300) } });
    }
  }
  // Read the page ourselves first so we keep its HTML (images, publish date); fall back to Research's readers.
  try {
    const page = await safeFetch(url);
    const type = page.contentType.toLowerCase();
    if (type.includes("html")) {
      const html = page.body.toString("utf8");
      const text = htmlToText(html);
      if (text.length > 1200) return { text, title: htmlTitle(html) ?? "", html, finalUrl: page.url, readVia: "direct", publishedAt: publishedDate(html) };
    }
  } catch {
    // Fall through to the readers.
  }
  const outcome = await ingestUrl(url, "");
  if ("error" in outcome) return outcome;
  return { text: outcome.text, title: outcome.title, html: null, finalUrl: outcome.sourceRef, readVia: outcome.readVia ?? "direct", publishedAt: null };
}

async function sourceFor(organizationId: string, feedId: string, url: string | null, discoveredBy: string, actorId: string | null, name?: string) {
  if (!url) return null;
  const key = sourceKeyFor(url);
  if (!key) return null;
  const db = tenantDb(organizationId);
  let source = await db.aggregatorSource.findFirst({ where: { kind: key.kind, key: key.key } });
  if (!source) {
    source = await db.aggregatorSource
      .create({ data: { organizationId, kind: key.kind, key: key.key, name: (name || sourceLabel(key)).slice(0, 120), homepage: key.kind === "site" ? `https://${key.key}/` : `https://x.com/${key.key}`, discoveredBy, createdById: actorId } })
      .catch(() => db.aggregatorSource.findFirst({ where: { kind: key.kind, key: key.key } }));
  }
  if (!source) return null;
  let link = await db.aggregatorFeedSource.findFirst({ where: { feedId, sourceId: source.id } });
  if (!link) {
    link = await db.aggregatorFeedSource
      .create({ data: { organizationId, feedId, sourceId: source.id, state: discoveredBy === "user" ? "TRACKED" : "SUGGESTED" } })
      .catch(() => db.aggregatorFeedSource.findFirst({ where: { feedId, sourceId: source!.id } }));
  }
  return link ? { source, link } : null;
}

/**
 * Add one article to a feed: fetch it (unless text was given), skip duplicates and muted sources, read it with the
 * AI (big idea, summary, tickers, data types, charts), store charts, and teach the Content Library. Never throws.
 */
export async function ingestArticle(input: IngestInput): Promise<IngestResult> {
  const db = tenantDb(input.organizationId);
  const feed = input.feed;
  const actor = input.addedById ?? null;
  const url = input.url ? normalizeArticleUrl(input.url) : null;
  if (input.url && !url) return { status: "failed", reason: "That is not a web address we can read." };
  const pasted = input.text ? normalizeText(input.text) : "";
  if (!url && pasted.length < 80) return { status: "failed", reason: "Paste a link or at least a few sentences." };
  if (url && (await db.aggregatorArticle.count({ where: { feedId: feed.id, url } }))) return { status: "duplicate" };

  // Muted sources are never used by the agents (a person may still add one by hand).
  const people = input.detectedVia === "manual";
  const linked = await sourceFor(input.organizationId, feed.id, url, people ? "user" : input.detectedVia === "grokbot" ? "grokbot" : "agent", actor, input.hint?.source);
  if (linked?.link.state === "MUTED" && !people) return { status: "skipped", reason: "That source is muted in this feed." };

  let article: { id: string };
  try {
    article = await db.aggregatorArticle.create({
      data: {
        organizationId: input.organizationId,
        feedId: feed.id,
        sourceId: linked?.source.id ?? null,
        url,
        title: (input.title || input.hint?.title || url || "Pasted article").slice(0, 300),
        detectedVia: input.detectedVia,
        addedById: actor,
        runId: input.runId ?? null,
        status: "QUEUED",
      },
      select: { id: true },
    });
  } catch {
    return { status: "duplicate" };
  }
  const fail = async (reason: string): Promise<IngestResult> => {
    await db.aggregatorArticle.updateMany({ where: { id: article.id }, data: { status: "FAILED", error: reason.slice(0, 300) } });
    return { status: "failed", articleId: article.id, reason };
  };

  try {
    let page: Page;
    if (pasted.length >= 80) {
      page = { text: pasted, title: input.title ?? "", html: null, finalUrl: url, readVia: "pasted", publishedAt: null };
    } else {
      // Scheduled runs use the feed owner's logins; an article someone adds uses only their own (or org-shared) logins.
      // The original address is fetched; the normalized one is only for spotting duplicates.
      const loginOwner = input.detectedVia === "manual" || input.detectedVia === "grokbot" ? (input.addedById ?? "") : feed.ownerId;
      const fetched = await fetchArticle(input.organizationId, loginOwner, fetchableUrl(input.url!) ?? url!);
      if ("error" in fetched) return fail(fetched.error);
      page = fetched;
    }
    const hash = contentHash(page.text);
    if (hash && (await db.aggregatorArticle.count({ where: { feedId: feed.id, contentHash: hash, id: { not: article.id } } }))) {
      await db.aggregatorArticle.deleteMany({ where: { id: article.id } });
      return { status: "duplicate" };
    }

    const types = await db.aggregatorDataType.findMany({ where: { feedId: feed.id }, select: { id: true, name: true, enabled: true, mergedIntoId: true } });
    const images: ImageCandidate[] = feed.collectCharts && page.html && page.finalUrl ? imageCandidates(page.html, page.finalUrl) : [];
    const plan = feedPlan(feed.brief, feed.topic);
    const answer = await runStructured<unknown>({
      feature: "aggregator.read",
      system: READ_SYSTEM,
      input: [{ type: "text", text: readPrompt({ topic: feed.topic, summary: plan.summary, types: types.filter((t) => t.enabled && !t.mergedIntoId).map((t) => t.name), title: page.title, url: page.finalUrl, text: page.text, images }) }],
      schema: READ_SCHEMA,
      effort: "low",
      maxTokens: 4000,
    });
    await track(input.organizationId, "aggregator.read", actor, answer);
    if (answer.status !== "ok") return fail(aiFailure(answer.reason));
    const reading = normalizeReading(answer.data, images.length);
    if (!reading.relevant && !people && input.detectedVia !== "grokbot") {
      await db.aggregatorArticle.deleteMany({ where: { id: article.id } });
      return { status: "skipped", reason: "Not about this feed's topic." };
    }

    const matched = matchTypes(reading.dataTypes, types);
    for (const name of matched.create) {
      const created = await db.aggregatorDataType.create({ data: { organizationId: input.organizationId, feedId: feed.id, name, origin: "AI" }, select: { id: true } }).catch(() => null);
      if (created) matched.ids.push(created.id);
    }
    for (const dataTypeId of matched.ids.slice(0, 3)) {
      await db.aggregatorArticleType.create({ data: { organizationId: input.organizationId, articleId: article.id, dataTypeId } }).catch(() => undefined);
    }
    const published = reading.publishedAt || page.publishedAt;
    await db.aggregatorArticle.updateMany({
      where: { id: article.id },
      data: {
        title: (reading.title || page.title || input.hint?.title || url || "Article").slice(0, 300),
        bigIdea: reading.bigIdea,
        summary: reading.summary,
        fullText: page.text,
        author: reading.author || null,
        publishedAt: published ? new Date(`${published}T12:00:00Z`) : null,
        contentHash: hash,
        readVia: page.readVia,
        tickers: reading.tickers,
        status: "READY",
        error: null,
      },
    });
    if (linked) await db.aggregatorFeedSource.updateMany({ where: { id: linked.link.id }, data: { articleCount: { increment: 1 } } });

    const charts = reading.charts.map((n) => images[n - 1]).filter((img): img is ImageCandidate => Boolean(img)).slice(0, MAX_CHARTS_PER_ARTICLE);
    // The Content Library learns only from on-topic articles, never from a source someone muted in this feed (even when
    // added by hand). Charts are still saved to the feed either way.
    const teach = reading.relevant && linked?.link.state !== "MUTED";
    for (const image of charts) await saveChart(input.organizationId, feed, article.id, image, actor, page.readVia === "login" ? null : url, teach);

    // The Content Library learns only on-topic articles, and never the organization's own words: its topics are the
    // generic data-type names (not the feed's typed topic), its body the AI's summary (no quotes), and no query strings.
    const typeNames = types.filter((t) => matched.ids.includes(t.id)).map((t) => t.name).concat(matched.create);
    const fromLogin = page.readVia === "login";
    if (teach) {
      await writeLibraryNote({
        kind: "article",
        ref: libraryRef("article", hash ?? url ?? article.id),
        title: reading.title || page.title || "Article",
        body: [reading.bigIdea && `Big idea: ${reading.bigIdea}`, reading.summary].filter(Boolean).join("\n\n"),
        topics: typeNames,
        tickers: reading.tickers,
        sourceUrl: fromLogin ? null : url,
        sourceKey: linked ? sourceLabel(linked.source) : null,
      });
      // Voice samples quote the writer, so only from pages anyone can read (never a subscription read with a login).
      if (linked?.link.learnVoice && linked.link.state === "TRACKED" && !fromLogin && page.text.length > 1500) await learnVoice(input.organizationId, linked.source, page.text, actor);
    }
    return { status: "added", articleId: article.id };
  } catch (error) {
    return fail(error instanceof Error ? error.message : "The article could not be read.");
  }
}

function imageType(contentType: string, body: Buffer): "image/png" | "image/jpeg" | "image/webp" | null {
  const type = contentType.toLowerCase();
  if (type.includes("png") || body.subarray(0, 4).toString("hex") === "89504e47") return "image/png";
  if (type.includes("jpeg") || type.includes("jpg") || body.subarray(0, 3).toString("hex") === "ffd8ff") return "image/jpeg";
  if (type.includes("webp") || (body.subarray(0, 4).toString("latin1") === "RIFF" && body.subarray(8, 12).toString("latin1") === "WEBP")) return "image/webp";
  return null;
}

/** Download one image, confirm with the AI that it is a chart or infographic, and keep it. */
async function saveChart(organizationId: string, feed: Feed, articleId: string, image: ImageCandidate, actorId: string | null, articleUrl: string | null, teach: boolean): Promise<void> {
  const db = tenantDb(organizationId);
  try {
    if (await db.aggregatorAsset.count({ where: { articleId, originalUrl: image.src } })) return;
    const file = await safeFetch(image.src, { accept: "image/png,image/jpeg,image/webp,*/*;q=0.5" });
    const mediaType = imageType(file.contentType, file.body);
    if (!mediaType || file.body.length > MAX_IMAGE_BYTES || file.body.length < 4000) return;
    const answer = await runStructured<{ kind: string; description: string; tickers: string[] }>({
      feature: "aggregator.charts",
      system: CHART_SYSTEM,
      input: [
        { type: "image", base64: file.body.toString("base64"), mediaType },
        { type: "text", text: `Alt text: ${image.alt || "(none)"}\nCaption: ${image.caption || "(none)"}` },
      ],
      schema: CHART_SCHEMA,
      effort: "low",
      maxTokens: 1500,
    });
    await track(organizationId, "aggregator.charts", actorId, answer);
    if (answer.status !== "ok" || (answer.data.kind !== "chart" && answer.data.kind !== "infographic")) return;
    const description = String(answer.data.description ?? "").slice(0, 1500);
    const tickers = (answer.data.tickers ?? []).filter((t) => typeof t === "string").map((t) => t.toUpperCase()).slice(0, 10);
    await db.aggregatorAsset.create({
      data: { organizationId, feedId: feed.id, articleId, kind: answer.data.kind, originalUrl: image.src.slice(0, 2000), mimeType: mediaType, size: file.body.length, data: new Uint8Array(file.body), caption: image.caption || image.alt, description, tickers },
    });
    const firstClause = description.split(/[.;:]/)[0]?.trim().slice(0, 140);
    if (teach) await writeLibraryNote({ kind: "chart", ref: libraryRef("chart", image.src.split("?")[0] ?? image.src), title: firstClause || image.caption || image.alt || "Chart", body: [description, image.caption && `Caption: ${image.caption}`].filter(Boolean).join("\n\n"), tickers, sourceUrl: articleUrl });
  } catch {
    // A chart that cannot be read is skipped; the article stays.
  }
}

/** Study a source's writing style (only when someone turned Learn voice on for it). One note per source, refreshed. */
async function learnVoice(organizationId: string, source: { kind: string; key: string; name: string }, text: string, actorId: string | null): Promise<void> {
  const answer = await runStructured<{ style: string; excerpts: string[] }>({
    feature: "aggregator.voice",
    system: VOICE_SYSTEM,
    input: [{ type: "text", text: `Source: ${source.name}\n\nExcerpts:\n${text.slice(0, 12_000)}` }],
    schema: VOICE_SCHEMA,
    effort: "low",
    maxTokens: 2500,
  });
  await track(organizationId, "aggregator.voice", actorId, answer);
  if (answer.status !== "ok") return;
  const label = sourceLabel(source);
  await writeLibraryNote({
    kind: "voice",
    ref: libraryRef("voice", label),
    title: `Writing voice: ${source.name}`,
    body: [answer.data.style, ...(answer.data.excerpts ?? []).slice(0, 3).map((line) => `> ${String(line).slice(0, 500)}`)].join("\n\n"),
    sourceKey: label,
  });
}

// ---------------------------------------------------------------------------
// One run
// ---------------------------------------------------------------------------

async function discover(organizationId: string, feed: Feed, input: { plan: FeedPlan; prefer: string[]; avoid: string[]; have: string[]; since?: string | null; until?: string | null; max: number }, actorId: string | null) {
  const answer = await runStructured<unknown>({
    feature: "aggregator.discover",
    system: DISCOVER_SYSTEM,
    input: [{ type: "text", text: discoverPrompt({ topic: feed.topic, summary: input.plan.summary, queries: input.plan.queries, prefer: input.prefer, avoid: input.avoid, have: input.have, since: input.since ?? null, until: input.until ?? null, max: input.max }) }],
    schema: CANDIDATES_SCHEMA,
    effort: "low",
    maxTokens: 6000,
    webSearch: { maxUses: 6 },
  });
  await track(organizationId, "aggregator.discover", actorId, answer);
  return answer.status === "ok" ? normalizeCandidates(answer.data, input.max) : [];
}

async function scanX(organizationId: string, feed: Feed, plan: FeedPlan, avoid: string[], have: string[], max: number, actorId: string | null) {
  const queries = plan.xQueries.length ? plan.xQueries : plan.queries.slice(0, 3);
  const answer = await runStructured<unknown>({
    feature: "aggregator.x",
    system: X_SYSTEM,
    input: [{ type: "text", text: discoverPrompt({ topic: feed.topic, summary: plan.summary, queries, prefer: [], avoid, have, max }) }],
    schema: CANDIDATES_SCHEMA,
    effort: "low",
    maxTokens: 5000,
    webSearch: { maxUses: 4 },
    ...(aiProvider() === "openrouter" ? { model: X_MODEL } : {}),
  });
  await track(organizationId, "aggregator.x", actorId, answer);
  return answer.status === "ok" ? normalizeCandidates(answer.data, max).filter((c) => parsePostUrl(c.url)) : [];
}

/** Newest article links on tracked sites, least recently visited first (with the owner's saved login when there is one). */
async function revisitSources(organizationId: string, feed: Feed, max: number): Promise<Candidate[]> {
  const db = tenantDb(organizationId);
  const tracked = await db.aggregatorFeedSource.findMany({
    where: { feedId: feed.id, state: "TRACKED", source: { kind: "site" } },
    select: { source: { select: { id: true, key: true, homepage: true, name: true } } },
    orderBy: { source: { lastVisitedAt: { sort: "asc", nulls: "first" } } },
    take: 4,
  });
  const out: Candidate[] = [];
  for (const { source } of tracked) {
    const home = source.homepage || `https://${source.key}/`;
    try {
      const login = await loginFor(organizationId, feed.ownerId, home);
      const page = await safeFetch(home, login ? await loginHeaders(organizationId, login) : {});
      for (const link of articleLinks(page.body.toString("utf8"), page.url, 4)) out.push({ url: link, title: "", source: source.name, publishedAt: "", why: "" });
    } catch {
      // A site that cannot be opened is skipped this time.
    }
    await db.aggregatorSource.updateMany({ where: { id: source.id }, data: { lastVisitedAt: new Date() } });
    if (out.length >= max) break;
  }
  return out.slice(0, max);
}

/** Organizations whose jobs may run: not deleted or suspended, and the app is on. */
export async function aggregatorOrganizations(): Promise<string[]> {
  const ids = (await rawPrisma().organization.findMany({ where: { deletedAt: null, suspendedAt: null }, select: { id: true } })).map((o) => o.id);
  if (!ids.length) return [];
  const on = await organizationsWithModule(ids, "aggregator");
  return ids.filter((id) => on.has(id));
}

export type RunKind = "scheduled" | "manual" | "historical";
/** Feeds running in this process. On globalThis: jobs (boot) and server actions are bundled apart (AGENTS.md). */
const running: Set<string> = ((globalThis as Record<symbol, unknown>)[Symbol.for("pubcommand.aggregator.running")] ??= new Set<string>()) as Set<string>;
/** A run started this recently and not finished counts as still going (another process may be running it). */
const RUN_STALE_MS = 20 * 60_000;

/**
 * Collect for one feed: web search, X (when on), revisits of tracked sources, then read each new article.
 * `window` limits a historical batch to a date range. Returns the run's counts. Never throws.
 */
export async function runFeed(input: { organizationId: string; feedId: string; kind: RunKind; actorId: string | null; window?: { since: string; until: string } }) {
  const key = input.feedId;
  if (running.has(key)) return null;
  running.add(key);
  const db = tenantDb(input.organizationId);
  let runId: string | null = null;
  try {
    const feed = await db.aggregatorFeed.findFirst({ where: { id: input.feedId, deletedAt: null } });
    if (!feed) return null;
    // One run per feed at a time, across processes: Run now while the scheduled run is going does nothing.
    if (await db.aggregatorRun.count({ where: { feedId: feed.id, status: "RUNNING", startedAt: { gt: new Date(Date.now() - RUN_STALE_MS) } } })) return null;
    const room = await monthlyRoomLeft(input.organizationId);
    const run = await db.aggregatorRun.create({ data: { organizationId: input.organizationId, feedId: feed.id, kind: input.kind, startedById: input.actorId }, select: { id: true } });
    runId = run.id;
    const now = new Date();
    if (input.kind !== "historical") {
      await db.aggregatorFeed.updateMany({ where: { id: feed.id }, data: { lastRunAt: now, nextRunAt: isFrequency(feed.frequency) ? nextRunAfter(feed.frequency, now) : null } });
    }
    if (room <= 0) {
      await db.aggregatorRun.updateMany({ where: { id: run.id }, data: { status: "DONE", finishedAt: new Date(), note: "This month's article limit is reached (Content Aggregator settings)." } });
      return { found: 0, added: 0, capped: true };
    }
    const plan = feedPlan(feed.brief, feed.topic);
    const sources = await db.aggregatorFeedSource.findMany({ where: { feedId: feed.id, state: { in: ["TRACKED", "MUTED"] } }, select: { state: true, source: { select: { kind: true, key: true } } } });
    const muted = sources.filter((s) => s.state === "MUTED").map((s) => sourceLabel(s.source));
    const prefer = [...new Set([...sources.filter((s) => s.state === "TRACKED" && s.source.kind === "site").map((s) => s.source.key), ...plan.seedDomains])].slice(0, 15);
    const avoid = [...new Set([...muted, ...plan.avoidDomains])];
    const have = (await db.aggregatorArticle.findMany({ where: { feedId: feed.id, url: { not: null } }, select: { url: true }, orderBy: { createdAt: "desc" }, take: 60 })).map((a) => a.url!);
    const max = Math.min(input.kind === "historical" ? MAX_PER_HISTORY_BATCH : MAX_PER_RUN, room);

    const found: (Candidate & { via: DetectedVia })[] = [];
    const web = await discover(input.organizationId, feed, { plan, prefer, avoid, have, since: input.window?.since, until: input.window?.until, max }, input.actorId);
    found.push(...web.map((c) => ({ ...c, via: (input.kind === "historical" ? "historical" : "web_search") as DetectedVia })));
    if (feed.scanX && input.kind !== "historical") found.push(...(await scanX(input.organizationId, feed, plan, avoid, have, 6, input.actorId)).map((c) => ({ ...c, via: "x" as const })));
    if (input.kind !== "historical") found.push(...(await revisitSources(input.organizationId, feed, 6)).map((c) => ({ ...c, via: "source_revisit" as const })));

    const mutedKeys = new Set(sources.filter((s) => s.state === "MUTED").map((s) => `${s.source.kind}:${s.source.key}`));
    const seen = new Set(have);
    const queue = found.filter((c) => {
      const url = normalizeArticleUrl(c.url);
      const source = url ? sourceKeyFor(url) : null;
      if (!url || seen.has(url) || (source && mutedKeys.has(`${source.kind}:${source.key}`))) return false;
      seen.add(url);
      return true;
    });
    const counts = { found: found.length, added: 0, duplicates: 0, failed: 0 };
    for (const candidate of queue.slice(0, max)) {
      const result = await ingestArticle({ organizationId: input.organizationId, feed, url: candidate.url, detectedVia: candidate.via, addedById: input.actorId, runId: run.id, hint: candidate });
      if (result.status === "added") counts.added += 1;
      else if (result.status === "duplicate") counts.duplicates += 1;
      else if (result.status === "failed") counts.failed += 1;
    }
    await db.aggregatorRun.updateMany({ where: { id: run.id }, data: { status: "DONE", finishedAt: new Date(), found: counts.found, added: counts.added, duplicates: counts.duplicates, failed: counts.failed, ...(found.length ? {} : { note: "The search found nothing new this time." }) } });
    if (counts.added) await db.aggregatorFeed.updateMany({ where: { id: feed.id }, data: { updatedAt: new Date() } });
    await appendOrgAudit(input.organizationId, { actorId: input.actorId, action: "aggregator.feed.collected", targetType: "aggregator_feed", targetId: feed.id, metadata: { kind: input.kind, runId: run.id, added: counts.added, found: counts.found } });
    return counts;
  } catch (error) {
    if (runId) await db.aggregatorRun.updateMany({ where: { id: runId }, data: { status: "FAILED", finishedAt: new Date(), error: (error instanceof Error ? error.message : "The run failed.").slice(0, 300) } }).catch(() => undefined);
    return null;
  } finally {
    running.delete(key);
  }
}

// ---------------------------------------------------------------------------
// Historical crawl, daily summary, data type tidy
// ---------------------------------------------------------------------------

const WEEK = 7 * 86_400_000;
const isoDay = (at: Date) => at.toISOString().slice(0, 10);

/** One batch (one week) of a feed's historical crawl. Marks the crawl DONE when it reaches today. */
export async function runHistoryBatch(organizationId: string, feedId: string): Promise<"done" | "more" | "skipped"> {
  const db = tenantDb(organizationId);
  const feed = await db.aggregatorFeed.findFirst({ where: { id: feedId, deletedAt: null, historyStatus: { in: ["QUEUED", "RUNNING"] } }, select: { id: true, historyFrom: true, historyCursor: true, status: true, engine: true, historyError: true } });
  if (!feed?.historyFrom) return "skipped";
  // Paused, ended or GrokBot-only feeds wait: PubCommand does not search for them.
  if (feed.status !== "ACTIVE" || feed.engine === "GROKBOT") return "skipped";
  const since = new Date(feed.historyFrom.getTime() + feed.historyCursor * WEEK);
  if (since.getTime() >= Date.now()) {
    await db.aggregatorFeed.updateMany({ where: { id: feed.id }, data: { historyStatus: "DONE" } });
    return "done";
  }
  await db.aggregatorFeed.updateMany({ where: { id: feed.id }, data: { historyStatus: "RUNNING" } });
  const until = new Date(Math.min(since.getTime() + WEEK, Date.now()));
  const result = await runFeed({ organizationId, feedId: feed.id, kind: "historical", actorId: null, window: { since: isoDay(since), until: isoDay(until) } });
  if (result && "capped" in result) {
    // The monthly limit: the crawl waits (same week again next time) instead of skipping weeks.
    await db.aggregatorFeed.updateMany({ where: { id: feed.id }, data: { historyError: "Waiting: this month's article limit is reached." } });
    return "more";
  }
  if (!result) {
    const failures = Number(/^Failed (\d+)/.exec(feed.historyError ?? "")?.[1] ?? 0) + 1;
    if (failures >= 5) {
      await db.aggregatorFeed.updateMany({ where: { id: feed.id }, data: { historyStatus: "FAILED", historyError: "Stopped after 5 failed tries. Start the crawl again in Settings." } });
      return "done";
    }
    await db.aggregatorFeed.updateMany({ where: { id: feed.id }, data: { historyError: `Failed ${failures} time${failures === 1 ? "" : "s"}; it will try again.` } });
    return "more";
  }
  const finished = until.getTime() >= Date.now() - 3_600_000;
  await db.aggregatorFeed.updateMany({ where: { id: feed.id }, data: { historyCursor: { increment: 1 }, historyError: null, ...(finished ? { historyStatus: "DONE" } : {}) } });
  return finished ? "done" : "more";
}

/** Write (or rewrite) a feed's summary for an Eastern day from that day's articles. Returns false when there was nothing. */
export async function writeDigest(organizationId: string, feedId: string, at = new Date()): Promise<boolean> {
  const db = tenantDb(organizationId);
  const feed = await db.aggregatorFeed.findFirst({ where: { id: feedId, deletedAt: null }, select: { id: true, topic: true, name: true } });
  if (!feed) return false;
  const { day } = easternDay(at);
  const since = new Date(at.getTime() - 24 * 3_600_000);
  const articles = await db.aggregatorArticle.findMany({
    where: { feedId: feed.id, status: "READY", createdAt: { gte: since } },
    select: { id: true, title: true, bigIdea: true, source: { select: { name: true } }, url: true },
    orderBy: { createdAt: "desc" },
    take: 40,
  });
  if (!articles.length) return false;
  const answer = await runStructured<{ summary: string }>({
    feature: "aggregator.digest",
    system: DIGEST_SYSTEM,
    input: [{ type: "text", text: digestPrompt(feed.topic, articles.map((a) => ({ title: a.title, bigIdea: a.bigIdea, source: a.source?.name ?? (a.url ? new URL(a.url).hostname : "pasted") }))) }],
    schema: DIGEST_SCHEMA,
    effort: "low",
    maxTokens: 2000,
  });
  await track(organizationId, "aggregator.digest", null, answer);
  if (answer.status !== "ok" || !answer.data.summary?.trim()) return false;
  const summary = answer.data.summary.trim().slice(0, 4000);
  const articleIds = articles.map((a) => a.id);
  const existing = await db.aggregatorDigest.findFirst({ where: { feedId: feed.id, day }, select: { id: true } });
  if (existing) await db.aggregatorDigest.updateMany({ where: { id: existing.id }, data: { summary, articleIds } });
  else await db.aggregatorDigest.create({ data: { organizationId, feedId: feed.id, day, summary, articleIds } }).catch(() => undefined);
  // Titled by the feed's generic data types, never its typed topic (which can name a business or strategy).
  const typeNames = (await db.aggregatorDataType.findMany({ where: { feedId: feed.id, enabled: true, mergedIntoId: null }, orderBy: { name: "asc" }, take: 6, select: { name: true } })).map((t) => t.name);
  await writeLibraryNote({ kind: "digest", ref: libraryRef("digest", feed.id, day), title: `Daily summary ${day}${typeNames.length ? `: ${typeNames.slice(0, 3).join(", ")}` : ""}`, body: summary, topics: typeNames });
  return true;
}

/** Fold one data type into another: its articles move, it stops being used, and later matches go to the kept type. */
export async function mergeDataType(organizationId: string, fromId: string, intoId: string): Promise<boolean> {
  if (fromId === intoId) return false;
  const db = tenantDb(organizationId);
  const [from, into] = await Promise.all([db.aggregatorDataType.findFirst({ where: { id: fromId } }), db.aggregatorDataType.findFirst({ where: { id: intoId } })]);
  if (!from || !into || from.feedId !== into.feedId) return false;
  const links = await db.aggregatorArticleType.findMany({ where: { dataTypeId: from.id }, select: { articleId: true } });
  for (const link of links) await db.aggregatorArticleType.create({ data: { organizationId, articleId: link.articleId, dataTypeId: into.id } }).catch(() => undefined);
  await db.aggregatorArticleType.deleteMany({ where: { dataTypeId: from.id } });
  await db.aggregatorDataType.updateMany({ where: { id: from.id }, data: { mergedIntoId: into.id, enabled: false } });
  await db.aggregatorDataType.updateMany({ where: { mergedIntoId: from.id }, data: { mergedIntoId: into.id } });
  return true;
}

/** Keep a feed's data types organized: same-name duplicates always merge; with many types the AI suggests merges. */
export async function tidyDataTypes(organizationId: string, feedId: string): Promise<number> {
  const db = tenantDb(organizationId);
  const types = await db.aggregatorDataType.findMany({ where: { feedId }, select: { id: true, name: true, enabled: true, mergedIntoId: true, _count: { select: { articles: true } } } });
  let merged = 0;
  for (const merge of obviousMerges(types)) if (await mergeDataType(organizationId, merge.from, merge.into)) merged += 1;
  const live = types.filter((t) => t.enabled && !t.mergedIntoId);
  if (live.length < 9) return merged;
  const answer = await runStructured<{ merges: { from: string; into: string }[] }>({
    feature: "aggregator.types",
    system: TYPES_SYSTEM,
    input: [{ type: "text", text: live.map((t) => `- ${t.name} (${t._count.articles})`).join("\n") }],
    schema: TYPES_SCHEMA,
    effort: "low",
    maxTokens: 1500,
  });
  await track(organizationId, "aggregator.types", null, answer);
  if (answer.status !== "ok") return merged;
  const byKey = new Map(live.map((t) => [typeKey(t.name), t.id]));
  for (const row of answer.data.merges ?? []) {
    const from = byKey.get(typeKey(String(row.from)));
    const into = byKey.get(typeKey(String(row.into)));
    if (from && into && (await mergeDataType(organizationId, from, into))) merged += 1;
  }
  return merged;
}
