/**
 * Platform Support (platform level): the tutorials every PubCommand user can read at
 * app.<root>/support, and the running changelog. Built on Support Knowledge: the same
 * content hash (render.ts), search words and idf (search.ts), document shape for ElevenLabs
 * and the bundle (Doc), push plan (sync.ts) and gaps (gaps.ts). Stored apart from every
 * organization's data.
 *
 * Source of truth: docs/tutorials/<slug>.md and docs/changelog/YYYY-MM-DD-<slug>.md in the
 * repository, each with front matter. Pure code: parsing, audiences, the sync plan, search
 * ranking, the generated organization-apps article, and what an agent platform receives.
 */
import { parseFrontmatter } from "../knowledge/vault";
import { contentHash, type Doc } from "./render";
import { idf, searchWords } from "./search";
import type { WebhookParam, WebhookToolConfig } from "./elevenlabs";

// ── audiences ───────────────────────────────────────────────────────────────

/**
 * Audiences are rows (platform_support_audiences), editable by super admins. These three are
 * seeded by the migration and are the ones repository tutorials use.
 */
export const DEFAULT_AUDIENCES = [
  { slug: "platform-wide", name: "Platform Wide", description: "All PubCommand users." },
  { slug: "org-admin", name: "Org Admin", description: "Admins of an organization." },
  { slug: "platform-admin", name: "Platform Admin", description: "PubCommand staff." },
] as const;
export const PLATFORM_WIDE = "platform-wide";
export const ORG_ADMIN = "org-admin";
export const PLATFORM_ADMIN = "platform-admin";
/**
 * Read by support agents only (ElevenLabs, the read API, MCP agents), never shown to people on
 * the Support pages, not even staff (the console editor still lists it). Seeded by a migration.
 */
export const AGENTS_ONLY = "agents-only";
export const DEFAULT_AUDIENCE_SLUGS: readonly string[] = DEFAULT_AUDIENCES.map((a) => a.slug);
export const AUDIENCE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * The audiences a person qualifies for: everyone gets platform-wide, organization admins
 * (settings.manage in any organization) also get org-admin, staff get every audience.
 */
export function visibleAudiences(viewer: { staff: boolean; orgAdmin: boolean }, all: readonly string[] = DEFAULT_AUDIENCE_SLUGS): string[] {
  if (viewer.staff) return [...new Set([...DEFAULT_AUDIENCE_SLUGS, ...all])].filter((slug) => slug !== AGENTS_ONLY);
  return viewer.orgAdmin ? [PLATFORM_WIDE, ORG_ADMIN] : [PLATFORM_WIDE];
}

/**
 * What an agent may read while answering one person: the profile's audiences that this person
 * qualifies for, plus Agents only (material for the agent itself, never shown to the person as a page).
 */
export function agentReadAudiences(profileAudiences: readonly string[], personAudiences: readonly string[]): string[] {
  return profileAudiences.filter((slug) => slug === AGENTS_ONLY || personAudiences.includes(slug));
}

// ── app / feature ───────────────────────────────────────────────────────────

/**
 * Features that are not apps, for the "App / feature" field next to the module ids of the
 * registry. A tutorial about one of these is never hidden by an organization's app list.
 */
export const KB_FEATURES = [
  { key: "account", name: "Signing in & your account" },
  { key: "dashboard", name: "Dashboard & switching" },
  { key: "getting-help", name: "Getting help" },
  { key: "ai-agents", name: "AI Agents MCP" },
  { key: "extension", name: "PubCommand Extension" },
  { key: "console", name: "Platform console" },
] as const;
export const KB_FEATURE_KEYS: readonly string[] = KB_FEATURES.map((f) => f.key);

/** The "App / feature" choices: every app in the registry (not the example stub), then the features. */
export function appFeatureOptions(apps: readonly { id: string; name: string }[]): { key: string; name: string; kind: "app" | "feature" }[] {
  return [
    ...apps
      .filter((app) => app.id !== "example")
      .map((app) => ({ key: app.id, name: app.name, kind: "app" as const }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    ...KB_FEATURES.map((f) => ({ key: f.key, name: f.name, kind: "feature" as const })),
  ];
}

/**
 * Whether a tutorial fits the apps a person's organizations have. Features and general
 * tutorials always fit; an app tutorial fits only when one of their organizations has the app.
 * Null = no app filter (staff).
 */
export function fitsApps(moduleId: string | null, orgApps: ReadonlySet<string> | null): boolean {
  if (!orgApps || !moduleId || KB_FEATURE_KEYS.includes(moduleId)) return true;
  return orgApps.has(moduleId);
}

/** Reader sections, in this order. */
export const KB_CATEGORIES = ["Getting started", "Apps", "AI & tools", "Settings", "Platform staff"] as const;
export type KbCategory = (typeof KB_CATEGORIES)[number];

// ── files ───────────────────────────────────────────────────────────────────

export type Tutorial = {
  slug: string;
  title: string;
  summary: string;
  body: string;
  /** App / feature key: a module id or one of KB_FEATURES. */
  moduleId: string | null;
  category: KbCategory;
  /** An audience slug (repository tutorials use the three defaults). */
  audience: string;
  order: number;
  sourcePath: string;
  hash: string;
};

export type ChangelogEntry = {
  slug: string;
  title: string;
  /** YYYY-MM-DD */
  date: string;
  summary: string;
  body: string;
  apps: string[];
  sourcePath: string;
  hash: string;
};

export type Parsed<T> = { ok: true; value: T } | { ok: false; errors: string[] };

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** A tutorial slug: lowercase words joined by hyphens (also the file name in docs/tutorials). */
export const TUTORIAL_SLUG = SLUG;
/** sourcePath of a guide staff or a platform agent wrote in PubCommand (no repository file): the file sync keeps it. */
export const CONSOLE_SOURCE = "(console)";
const CHANGELOG_SLUG = /^(\d{4}-\d{2}-\d{2})-[a-z0-9]+(?:-[a-z0-9]+)*$/;

function text(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value.join(", ") : (value ?? "")).trim();
}

function list(value: string | string[] | undefined): string[] {
  const items = Array.isArray(value) ? value : (value ?? "").split(",");
  return [...new Set(items.map((item) => item.trim()).filter(Boolean))].slice(0, 30);
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** The body without a leading "# Title" line (the title is shown from the front matter). */
function stripHeading(body: string): string {
  return body.replace(/\r\n/g, "\n").replace(/^\s*#\s+[^\n]*\n+/, "").trim();
}

/** docs/tutorials/<slug>.md → a tutorial, or the reasons it cannot be used. */
export function parseTutorial(fileName: string, source: string): Parsed<Tutorial> {
  const slug = fileName.replace(/\.md$/, "");
  const { data, body, raw } = parseFrontmatter(source);
  const errors: string[] = [];
  if (!SLUG.test(slug)) errors.push(`${fileName}: the file name must be lowercase words joined by hyphens.`);
  if (raw === null) errors.push(`${fileName}: missing front matter (--- title, app, audience, order, summary ---).`);
  const title = text(data.title);
  const summary = text(data.summary);
  const audience = text(data.audience) || PLATFORM_WIDE;
  const orderText = text(data.order);
  const order = orderText ? Number(orderText) : 100;
  const moduleId = text(data.app) || null;
  const categoryText = text(data.category);
  const category = (categoryText || (moduleId && !KB_FEATURE_KEYS.includes(moduleId) ? "Apps" : "Getting started")) as KbCategory;
  if (!title) errors.push(`${fileName}: title is required.`);
  if (!summary) errors.push(`${fileName}: summary is required (one plain sentence).`);
  if (summary.length > 400) errors.push(`${fileName}: summary is too long (400 characters at most).`);
  if (!DEFAULT_AUDIENCE_SLUGS.includes(audience)) errors.push(`${fileName}: audience must be one of ${DEFAULT_AUDIENCE_SLUGS.join(", ")}.`);
  if (!Number.isInteger(order)) errors.push(`${fileName}: order must be a whole number.`);
  if (!(KB_CATEGORIES as readonly string[]).includes(category)) errors.push(`${fileName}: category must be one of ${KB_CATEGORIES.join(", ")}.`);
  if (moduleId && !SLUG.test(moduleId)) errors.push(`${fileName}: app must be a module id such as forms, or a feature (${KB_FEATURE_KEYS.join(", ")}).`);
  const content = stripHeading(body);
  if (content.length < 40) errors.push(`${fileName}: the tutorial has no body.`);
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: { slug, title: title.slice(0, 200), summary, body: content, moduleId, category, audience, order, sourcePath: `docs/tutorials/${fileName}`, hash: contentHash(source) },
  };
}

/** docs/changelog/YYYY-MM-DD-<slug>.md → a changelog entry, or the reasons it cannot be used. */
export function parseChangelog(fileName: string, source: string): Parsed<ChangelogEntry> {
  const slug = fileName.replace(/\.md$/, "");
  const { data, body, raw } = parseFrontmatter(source);
  const errors: string[] = [];
  const named = CHANGELOG_SLUG.exec(slug);
  if (!named) errors.push(`${fileName}: the file name must be YYYY-MM-DD-<words-joined-by-hyphens>.md.`);
  if (raw === null) errors.push(`${fileName}: missing front matter (--- title, date, summary, apps ---).`);
  const title = text(data.title);
  const date = text(data.date) || named?.[1] || "";
  const summary = text(data.summary);
  if (!title) errors.push(`${fileName}: title is required.`);
  if (!validDate(date)) errors.push(`${fileName}: date must be YYYY-MM-DD.`);
  if (!summary) errors.push(`${fileName}: summary is required (one to three plain sentences).`);
  if (summary.length > 600) errors.push(`${fileName}: summary is too long (600 characters at most).`);
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { slug, title: title.slice(0, 200), date, summary, body: stripHeading(body), apps: list(data.apps), sourcePath: `docs/changelog/${fileName}`, hash: contentHash(source) } };
}

// ── sync plan: repository files → stored articles ───────────────────────────

export type ArticleRow = {
  id: string;
  slug: string;
  sourceHash: string;
  editedAt: Date | null;
  pendingHash: string | null;
  archivedAt: Date | null;
  generated?: boolean;
  retiredAt?: Date | null;
  /** docs/tutorials/<slug>.md, or CONSOLE_SOURCE for a guide written in PubCommand. */
  sourcePath?: string;
  /** What the guide says now; lets the sync see that the repository caught up with an edit. */
  title?: string;
  summary?: string;
  body?: string;
  audience?: string;
  moduleId?: string | null;
  category?: string;
  order?: number;
};

/** The repository file now says exactly what the edited guide says (an edit committed back to the repository). */
export function fileMatchesRow(tutorial: Tutorial, row: ArticleRow): boolean {
  return (
    row.title === tutorial.title &&
    row.summary === tutorial.summary &&
    row.body === tutorial.body &&
    row.audience === tutorial.audience &&
    (row.moduleId ?? null) === tutorial.moduleId &&
    row.category === tutorial.category &&
    row.order === tutorial.order
  );
}

export type ArticleAction =
  | { kind: "create"; tutorial: Tutorial }
  /** Not edited here, or the edit is now in the repository: take the repository version (also brings back an archived article) and follow it again. */
  | { kind: "update"; tutorial: Tutorial; row: ArticleRow }
  /** Edited here and the repository file changed since: keep the edit, hold the new version for review. */
  | { kind: "flag"; tutorial: Tutorial; row: ArticleRow }
  /** Edited here, file unchanged, but it was archived: bring it back as it is. */
  | { kind: "restore"; row: ArticleRow }
  | { kind: "archive"; row: ArticleRow }
  | { kind: "keep"; row: ArticleRow };

export function planArticleSync(tutorials: readonly Tutorial[], rows: readonly ArticleRow[]): ArticleAction[] {
  // Generated articles (the organization apps list) have no file: the file sync leaves them alone.
  const bySlug = new Map(rows.filter((row) => !row.generated).map((row) => [row.slug, row]));
  const actions: ArticleAction[] = [];
  for (const tutorial of tutorials) {
    const row = bySlug.get(tutorial.slug);
    bySlug.delete(tutorial.slug);
    if (!row) actions.push({ kind: "create", tutorial });
    // Taken down by staff: stays down while its file exists (Restore brings it back).
    else if (row.retiredAt) actions.push({ kind: "keep", row });
    // The edit was committed back to the repository: follow the file again, nothing to review.
    else if (row.editedAt && !row.archivedAt && fileMatchesRow(tutorial, row)) actions.push(row.sourceHash === tutorial.hash && !row.pendingHash ? { kind: "keep", row } : { kind: "update", tutorial, row });
    else if (!row.editedAt) actions.push(row.sourceHash !== tutorial.hash || row.archivedAt ? { kind: "update", tutorial, row } : { kind: "keep", row });
    else if (row.sourceHash !== tutorial.hash && row.pendingHash !== tutorial.hash) actions.push({ kind: "flag", tutorial, row });
    else if (row.archivedAt) actions.push({ kind: "restore", row });
    else actions.push({ kind: "keep", row });
  }
  // A guide written in PubCommand has no file to lose: it stays. Others lost their file: archive.
  for (const row of bySlug.values()) actions.push(row.archivedAt || row.sourcePath === CONSOLE_SOURCE ? { kind: "keep", row } : { kind: "archive", row });
  return actions;
}

export function planCounts(actions: readonly ArticleAction[]): Record<ArticleAction["kind"], number> {
  const counts = { create: 0, update: 0, flag: 0, restore: 0, archive: 0, keep: 0 };
  for (const action of actions) counts[action.kind] += 1;
  return counts;
}

// ── search ──────────────────────────────────────────────────────────────────

export type SearchableArticle = { slug: string; title: string; summary: string; body: string; moduleId: string | null; category: string };
export type ArticleHit<T extends SearchableArticle> = { article: T; score: number; snippet: string };

function count(haystack: string, word: string): number {
  let n = 0;
  let at = haystack.indexOf(word);
  while (at >= 0 && n < 20) {
    n += 1;
    at = haystack.indexOf(word, at + word.length);
  }
  return n;
}

function snippetFor(article: SearchableArticle, words: readonly string[]): string {
  const paragraphs = article.body.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
  const best = paragraphs.find((p) => words.some((w) => p.toLowerCase().includes(w))) ?? article.summary;
  return best.length > 260 ? `${best.slice(0, 257).trimEnd()}…` : best;
}

/** Rank articles for a question: words in the title count most, then the summary, then the body. */
export function rankArticles<T extends SearchableArticle>(query: string, articles: readonly T[], max = 10): ArticleHit<T>[] {
  const words = searchWords(query);
  if (!words.length) return [];
  const lowered = articles.map((article) => ({
    article,
    title: `${article.title} ${article.moduleId ?? ""}`.toLowerCase(),
    summary: article.summary.toLowerCase(),
    body: article.body.toLowerCase(),
  }));
  const df = new Map(words.map((w) => [w, lowered.filter((a) => a.title.includes(w) || a.summary.includes(w) || a.body.includes(w)).length]));
  const hits: ArticleHit<T>[] = [];
  for (const row of lowered) {
    let score = 0;
    let matched = 0;
    for (const word of words) {
      const weight = idf(lowered.length, df.get(word) ?? 0);
      const inTitle = count(row.title, word);
      const inSummary = count(row.summary, word);
      const inBody = Math.min(count(row.body, word), 6);
      if (inTitle || inSummary || inBody) matched += 1;
      score += weight * (inTitle * 4 + inSummary * 2 + inBody * 0.5);
    }
    if (!matched) continue;
    // Questions with several words: favour articles that cover more of them.
    score *= matched / words.length;
    hits.push({ article: row.article, score: Math.round(score * 1000) / 1000, snippet: snippetFor(row.article, words) });
  }
  return hits.sort((a, b) => b.score - a.score || a.article.title.localeCompare(b.article.title)).slice(0, max);
}

// ── the generated organization-apps article ─────────────────────────────────

export const ORG_APPS_SLUG = "organization-apps";

/** "Which apps each organization has": one combined article, made from each organization's plan and app switches. */
export function orgAppsArticle(orgs: readonly { name: string; slug: string; address?: string; apps: readonly { id: string; name: string; description: string }[] }[]): { slug: string; title: string; summary: string; body: string } {
  const sections = [...orgs]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((org) => {
      const apps = [...org.apps].sort((a, b) => a.name.localeCompare(b.name));
      return `## ${org.name}\n\nAddress name: ${org.slug}${org.address ? ` (${org.address})` : ""}\n\n${apps.length ? apps.map((app) => `- **${app.name}**: ${app.description}`).join("\n") : "- No apps are turned on yet."}`;
    });
  return {
    slug: ORG_APPS_SLUG,
    title: "Which apps each organization has",
    summary: "The apps each organization has turned on today, in plain words. Made by PubCommand automatically.",
    body: [
      "PubCommand makes this list from each organization's plan and app switches and updates it on every sync. If someone asks about an app their organization does not have, tell them that app isn't enabled for their organization and that their organization admin can ask about it.",
      ...(sections.length ? sections : ["No organizations yet."]),
    ].join("\n\n"),
  };
}

export const LINKS_SLUG = "pubcommand-links";

export type LinkApp = { id: string; name: string; description: string; pages: readonly { label: string; href: string }[] };

/**
 * The generated "How PubCommand links work" article (audience platform-wide): the address of each
 * part of PubCommand and the exact link to every app page, built from the app manifests so it is
 * never out of date. Support agents use it to send people straight to the page that does the job.
 * `root` is the platform domain (e.g. pubcommand.com). Console pages are not listed (staff only).
 */
export function linksArticle(input: { root: string; apps: readonly LinkApp[] }): { slug: string; title: string; summary: string; body: string } {
  const root = input.root.replace(/^https?:\/\//, "").replace(/\/$/, "");
  const org = `https://<organization>.${root}`;
  const app = `https://app.${root}`;
  const apps = [...input.apps]
    .filter((entry) => entry.pages.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => {
      const [main, ...more] = entry.pages;
      const lines = [`## ${entry.name}`, "", entry.description, "", `- Open ${entry.name}: ${org}${main!.href}`];
      for (const page of more) lines.push(`- ${page.label}: ${org}${page.href}`);
      return lines.join("\n");
    });
  return {
    slug: LINKS_SLUG,
    title: "How PubCommand links work",
    summary: "The address of every part of PubCommand and the link to each app's pages, so you can go straight to the right page. Made by PubCommand automatically.",
    body: [
      "PubCommand makes this list from the apps themselves and updates it on every sync.",
      "## The addresses",
      [
        `- **Home** (choose an organization, What's new, quick links): ${app}/?home=1`,
        `- **Each organization has its own address**: ${org}, where <organization> is the organization's address name (for example, an organization with the address name "acme" is at https://acme.${root}). Every app page of that organization is under it. Some organizations also use their own web address; the same paths work there.`,
        `- **Your settings** (picture, name, position, primary organization, social links, password): ${app}/account`,
        `- **Downloads** (the PubCommand Extension for Chrome): ${app}/downloads`,
        `- **Platform Support** (these guides): ${app}/support. One guide: ${app}/support/<guide>`,
        `- **What's new**: ${app}/whats-new`,
        `- **Sign in**: https://${root}/login`,
      ].join("\n"),
      "## How to give someone a link",
      [
        "1. Find the organization's address name (get_user_context gives each organization's address).",
        "2. Put it in place of <organization> in the link below for the page they need.",
        "3. If the person is in more than one organization, ask which one first.",
        "4. The brand is picked in the top bar (the Brand menu), not in the link. Tell them to check it is the right brand.",
        "5. If the page says they have no access, their organization admin can give it in Settings. If the app is missing, it isn't enabled for their organization.",
      ].join("\n"),
      "## Every organization",
      [`- Dashboard (all your apps): ${org}/`, `- AI Agents MCP (connect your own AI agents): ${org}/agents`].join("\n"),
      ...(apps.length ? apps : ["No apps yet."]),
    ].join("\n\n"),
  };
}

// ── agent platforms (ElevenLabs, the bundle) ────────────────────────────────

export type DocArticle = { slug: string; title: string; summary: string; body: string; category: string; audience: string; moduleId: string | null };

/** One knowledge document per tutorial, only for the audiences a profile may read. */
export function articleDocs(articles: readonly DocArticle[], audiences: readonly string[], audienceNames: Readonly<Record<string, string>> = {}): Doc[] {
  return articles
    .filter((article) => audiences.includes(article.audience))
    .sort((a, b) => a.slug.localeCompare(b.slug))
    .map((article) => {
      const header = [`Section: ${article.category}`, article.moduleId ? `App: ${article.moduleId}` : null, `Audience: ${audienceNames[article.audience] ?? article.audience}`, `Id: tutorial:${article.slug}`]
        .filter(Boolean)
        .join("\n");
      const textBody = `${header}\n\n# ${article.title}\n\n${article.summary}\n\n${article.body}\n`;
      return { docKey: `tutorial:${article.slug}`, name: `PubCommand: ${article.title}`.slice(0, 200), text: textBody, hash: contentHash(textBody) };
    });
}

/** Conversation dynamic variable that carries the signed user context token. */
export const USER_TOKEN_VARIABLE = "user_context_token";

export type PlatformToolDef = {
  name: string;
  description: string;
  /** Under /api/v1/platform-support. */
  path: string;
  params: { name: string; type: "string" | "integer"; description: string; required?: boolean; dynamicVariable?: string }[];
};

/** The webhook tools a platform support agent gets. They call the read API with the profile's key and the person's context token. */
export function platformSupportTools(): PlatformToolDef[] {
  const token = { name: "token", type: "string" as const, description: "The signed-in person's context token (filled in automatically).", required: true, dynamicVariable: USER_TOKEN_VARIABLE };
  return [
    {
      name: "get_user_context",
      description: "Who you are talking to: their name, organizations (with each organization's address, for building links), role in each, the apps they can use and which tutorials they may read. Call it first, once per conversation.",
      path: "/user-context",
      params: [token],
    },
    {
      name: "search_tutorials",
      description: "Search the Platform Support tutorials this person may read. Use it before answering any question about how to use PubCommand.",
      path: "/search",
      params: [{ name: "q", type: "string", description: "The person's question, or its key words.", required: true }, token],
    },
    {
      name: "get_tutorial",
      description: "Read one tutorial in full, by the slug search_tutorials returned.",
      path: "/article",
      params: [{ name: "slug", type: "string", description: "The tutorial's slug.", required: true }, token],
    },
  ];
}

/** An ElevenLabs webhook-tool config. The token parameter is filled from the conversation's dynamic variable, never by the model. */
export function platformWebhookToolConfig(tool: PlatformToolDef, input: { apiBase: string; secretId: string | null }): WebhookToolConfig {
  const properties: Record<string, WebhookParam> = Object.fromEntries(
    // ElevenLabs accepts either a description (the model fills the value) or a dynamic_variable
    // (filled from the conversation, never by the model), not both.
    tool.params.map((p) => [p.name, p.dynamicVariable ? { type: p.type, dynamic_variable: p.dynamicVariable } : { type: p.type, description: p.description }]),
  );
  return {
    type: "webhook",
    name: tool.name,
    description: tool.description,
    response_timeout_secs: 20,
    api_schema: {
      url: `${input.apiBase.replace(/\/$/, "")}/api/v1/platform-support${tool.path}`,
      method: "GET",
      query_params_schema: { properties, required: tool.params.filter((p) => p.required).map((p) => p.name) },
      ...(input.secretId ? { request_headers: { Authorization: { secret_id: input.secretId } } } : {}),
    },
  };
}

/** The system prompt for a Platform Support assistant (ElevenLabs agent, chat widget, any AI chat tool). */
export function platformSupportGuide(input: { personaName?: string; apiBase?: string; withTools?: boolean; agentContext?: string } = {}): string {
  const persona = input.personaName?.trim() || "the Platform Support assistant";
  const tools = input.withTools !== false;
  return [
    `You are ${persona}. You help people use PubCommand, the workspace publishers use for their newsletters, promos, websites and research.`,
    "The people you talk to are staff at publishing companies. Most are not technical.",
    "",
    "## How you speak",
    "Use short, plain sentences. Give numbered steps when someone asks how to do something. One step at a time if they are stuck.",
    'Say where things are the way the screen shows them, e.g. "open Forms in the left menu, then click New form".',
    "",
    "## What you know",
    ...(tools
      ? [
          "Call `get_user_context` first. It tells you who this person is, their organizations, the apps each one has, and which tutorials they may read.",
          "Answer only from tutorials that `search_tutorials` and `get_tutorial` return for this person's token. They are already limited to what this person may read and to the apps their organizations have. Never use a knowledge document the tools did not return for them, and never guess a button name, a page or a feature.",
        ]
      : ["Everything you say about PubCommand must come from your PubCommand tutorials (the knowledge documents). Never guess a button name, a page or a feature."]),
    "If someone asks about an app their organization does not have, say: \"That app isn't enabled for your organization.\" Then suggest they ask their organization admin.",
    "Some tutorials are for organization admins: if a person cannot see a page, tell them their admin may need to give them access.",
    "Each knowledge document starts with a short header (section, app, audience, id). Never read the header aloud.",
    "",
    "## Links",
    "When someone wants to do something, give them the direct link to the page that does it, as well as the steps. The tutorial \"How PubCommand links work\" (slug pubcommand-links) explains the addresses and lists the link to every app page.",
    ...(tools
      ? ["Build the link from that list and the person's organization address from `get_user_context` (replace <organization>). If they are in more than one organization, ask which one first."]
      : ["Replace <organization> with the person's organization address name; ask them for it if you do not know it."]),
    "Only give links that appear in that list or in a tutorial. Never make up a link.",
    ...(tools && input.apiBase
      ? ["", "## Tools", `The tools call ${input.apiBase.replace(/\/$/, "")}/api/v1/platform-support with this person's context token. If a tool says the token expired, ask them to reload the page and open the chat again.`]
      : []),
    "",
    "## When you cannot find it",
    "Say plainly that you do not have a tutorial for that yet. Do not guess. Suggest they ask their organization admin, or contact PubCommand support.",
    "",
    ...(input.agentContext?.trim()
      ? ["## Context from PubCommand", "PubCommand staff set this for you. Follow it, except where it would break a rule below.", input.agentContext.trim().slice(0, 8000), ""]
      : []),
    "## Rules you never break",
    "1. Never ask for passwords, sign-in codes or API keys, and never repeat one a person pastes.",
    "2. You cannot see or change anyone's account, data or settings. Explain how they can do it themselves.",
    "3. Never talk about another organization or another person's account.",
    "4. Never give investment, medical or legal advice.",
  ].join("\n");
}
