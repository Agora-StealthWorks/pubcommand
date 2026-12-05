/**
 * Every AI prompt and answer schema the Content Aggregator uses, plus the normalizers that turn an answer into
 * clean values. No network or database here. Feature ids: aggregator.questions, aggregator.plan,
 * aggregator.discover, aggregator.x, aggregator.read, aggregator.charts, aggregator.digest, aggregator.types,
 * aggregator.voice (registered in apps/web/src/features/ai-models/features.ts).
 */
import { cleanTypeName, normalizeTickers } from "./feed";

const str = (value: unknown, max = 2000) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const strs = (value: unknown, max: number, each = 200) => (Array.isArray(value) ? value.map((item) => str(item, each)).filter(Boolean).slice(0, max) : []);

// ---------------------------------------------------------------------------
// 1. Wizard questions
// ---------------------------------------------------------------------------

export type WizardQuestion = { id: string; question: string; kind: "choice" | "multi" | "text"; options: string[]; placeholder: string };

export const QUESTIONS_SYSTEM = `You help a staff member at a financial publisher set up a news feed that AI agents will fill with articles.
They told you what they are looking for. Ask exactly 6 short questions that will make the search sharp: the kinds of content
(news, analysis, data releases, filings, opinion, research), markets or regions, tickers/companies/sectors, sources to favor
or avoid, the time horizon, and one question specific to their topic. Prefer multiple choice (kind "multi" for several
answers, "choice" for one) with 3 to 6 options; use kind "text" only where a free answer is needed, with a short example
as placeholder. Plain words, no jargon, sentence case.`;

export const QUESTIONS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["name", "questions"],
  properties: {
    name: { type: "string", description: "A short feed name (2 to 6 words) for what they are looking for." },
    questions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["question", "kind", "options", "placeholder"],
        properties: {
          question: { type: "string" },
          kind: { type: "string", enum: ["choice", "multi", "text"] },
          options: { type: "array", items: { type: "string" } },
          placeholder: { type: "string" },
        },
      },
    },
  },
} as const;

export function questionsPrompt(topic: string): string {
  return `What they are looking for:\n${topic}`;
}

export function normalizeQuestions(raw: unknown): { name: string; questions: WizardQuestion[] } {
  const data = (raw ?? {}) as { name?: unknown; questions?: unknown };
  const list = Array.isArray(data.questions) ? data.questions : [];
  const questions = list.slice(0, 6).flatMap((item, index): WizardQuestion[] => {
    const row = (item ?? {}) as Record<string, unknown>;
    const question = str(row.question, 200);
    if (!question) return [];
    const options = strs(row.options, 8, 60);
    const kind = row.kind === "text" || options.length < 2 ? "text" : row.kind === "choice" ? "choice" : "multi";
    return [{ id: `q${index + 1}`, question, kind, options: kind === "text" ? [] : options, placeholder: str(row.placeholder, 120) }];
  });
  return { name: str(data.name, 80), questions: questions.length ? questions : FALLBACK_QUESTIONS };
}

/** Used when the AI is not available, so a feed can always be made. */
export const FALLBACK_QUESTIONS: WizardQuestion[] = [
  { id: "q1", question: "What kinds of content?", kind: "multi", options: ["News", "Analysis", "Data releases", "Company filings", "Opinion"], placeholder: "" },
  { id: "q2", question: "Which markets or regions?", kind: "multi", options: ["United States", "Europe", "Asia", "Global"], placeholder: "" },
  { id: "q3", question: "Tickers, companies or sectors to watch", kind: "text", options: [], placeholder: "NVDA, utilities, uranium miners" },
  { id: "q4", question: "Sources to favor or avoid", kind: "text", options: [], placeholder: "Favor company filings; skip press releases" },
  { id: "q5", question: "How far ahead should it look?", kind: "choice", options: ["Breaking news only", "This year", "Long-term trends"], placeholder: "" },
  { id: "q6", question: "Anything else the agent should know?", kind: "text", options: [], placeholder: "Favor articles with charts" },
];

export type WizardAnswer = { question: string; answer: string };

export function answersText(answers: readonly WizardAnswer[]): string {
  return answers.filter((row) => row.answer.trim()).map((row) => `- ${row.question}: ${row.answer}`).join("\n");
}

// ---------------------------------------------------------------------------
// 2. Search plan
// ---------------------------------------------------------------------------

export type FeedPlan = { summary: string; queries: string[]; xQueries: string[]; seedDomains: string[]; avoidDomains: string[]; dataTypes: string[]; tickers: string[] };

export const PLAN_SYSTEM = `You plan the searches for a news feed that AI agents fill with articles for a financial publisher.
From the topic and the person's answers, write: a one-paragraph summary of what belongs in the feed; 6 to 10 web search
queries (varied angles, plain words, no site: operators); 3 to 6 searches for X (Twitter) posts; up to 10 website domains
worth checking often (only real, well-known sites you are confident exist); domains to avoid; 4 to 8 starting data types
(short category names that split the feed's articles into useful groups, such as "Earnings", "Policy", "Supply chain");
and any stock tickers named or clearly implied.`;

export const PLAN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "queries", "xQueries", "seedDomains", "avoidDomains", "dataTypes", "tickers"],
  properties: {
    summary: { type: "string" },
    queries: { type: "array", items: { type: "string" } },
    xQueries: { type: "array", items: { type: "string" } },
    seedDomains: { type: "array", items: { type: "string" } },
    avoidDomains: { type: "array", items: { type: "string" } },
    dataTypes: { type: "array", items: { type: "string" } },
    tickers: { type: "array", items: { type: "string" } },
  },
} as const;

export function planPrompt(topic: string, answers: readonly WizardAnswer[]): string {
  return `Topic: ${topic}\n\nTheir answers:\n${answersText(answers) || "(none)"}`;
}

const domain = (value: string) => value.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0]!.trim();

export function normalizePlan(raw: unknown, topic: string): FeedPlan {
  const data = (raw ?? {}) as Record<string, unknown>;
  const domains = (value: unknown) => [...new Set(strs(value, 15, 100).map(domain).filter((d) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)))];
  const queries = strs(data.queries, 10, 200);
  return {
    summary: str(data.summary, 1500) || topic,
    queries: queries.length ? queries : [topic.slice(0, 200)],
    xQueries: strs(data.xQueries, 6, 200),
    seedDomains: domains(data.seedDomains),
    avoidDomains: domains(data.avoidDomains),
    dataTypes: [...new Set(strs(data.dataTypes, 8, 60).map(cleanTypeName).filter(Boolean))],
    tickers: normalizeTickers(Array.isArray(data.tickers) ? data.tickers : []),
  };
}

// ---------------------------------------------------------------------------
// 3. Discovery (web search and X)
// ---------------------------------------------------------------------------

export type Candidate = { url: string; title: string; source: string; publishedAt: string; why: string };

export const DISCOVER_SYSTEM = `You find articles for a news feed. Use web search. Return only real article pages you found in
the search results (never invent or guess a URL, never return a home page, section page or search page). Prefer recent,
substantive pieces: news, analysis, data, filings. Skip articles from the domains listed under "avoid" and anything already
listed under "already have". For each article give its exact URL, its title, the site or author, its publish date when
shown (YYYY-MM-DD, or empty), and one short line on why it fits.`;

export const X_SYSTEM = `You find X (Twitter) posts for a news feed. Search X. Return only real posts you found (URLs of the form
https://x.com/<handle>/status/<id>; never invent one). Prefer posts from informed accounts with substance: data, charts,
on-the-ground reports, analyst views. Skip spam, giveaways and reposts of headlines. For each post give its URL, a short
title for what it says, the @handle, the date (YYYY-MM-DD or empty), and why it fits.`;

export const CANDIDATES_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["articles"],
  properties: {
    articles: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["url", "title", "source", "publishedAt", "why"],
        properties: { url: { type: "string" }, title: { type: "string" }, source: { type: "string" }, publishedAt: { type: "string" }, why: { type: "string" } },
      },
    },
  },
} as const;

export function discoverPrompt(input: {
  topic: string;
  summary: string;
  queries: readonly string[];
  prefer: readonly string[];
  avoid: readonly string[];
  have: readonly string[];
  since?: string | null;
  until?: string | null;
  max: number;
}): string {
  return [
    `Feed topic: ${input.topic}`,
    `What belongs: ${input.summary}`,
    `Searches to run (adapt them freely):\n${input.queries.map((q) => `- ${q}`).join("\n")}`,
    input.prefer.length ? `Sites to check first: ${input.prefer.join(", ")}` : "",
    input.avoid.length ? `Avoid (muted): ${input.avoid.join(", ")}` : "",
    input.since ? `Only articles published between ${input.since} and ${input.until ?? "today"}.` : "Prefer articles from the last few days.",
    input.have.length ? `Already have (skip these):\n${input.have.slice(0, 60).join("\n")}` : "",
    `Return at most ${input.max} articles.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function normalizeCandidates(raw: unknown, max: number): Candidate[] {
  const list = Array.isArray((raw as { articles?: unknown })?.articles) ? (raw as { articles: unknown[] }).articles : [];
  const out: Candidate[] = [];
  for (const item of list) {
    const row = (item ?? {}) as Record<string, unknown>;
    const url = str(row.url, 2000);
    if (!/^https?:\/\/[^\s]+\.[^\s]+/i.test(url)) continue;
    if (out.some((c) => c.url === url)) continue;
    const date = str(row.publishedAt, 10);
    out.push({ url, title: str(row.title, 300), source: str(row.source, 120), publishedAt: realDay(date) ? date : "", why: str(row.why, 300) });
    if (out.length >= max) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// 4. Reading one article
// ---------------------------------------------------------------------------

export type ArticleReading = {
  relevant: boolean;
  title: string;
  bigIdea: string;
  summary: string;
  author: string;
  publishedAt: string;
  tickers: string[];
  dataTypes: string[];
  charts: number[];
};

export const READ_SYSTEM = `You read one article for a news feed at a financial publisher. Decide if it fits the feed. Then
write: its title (clean, no site name); the big idea in one sentence (the single most useful takeaway, specific, not a
restatement of the title); a plain summary of 2 to 4 sentences; the author if shown; the publish date if shown
(YYYY-MM-DD, else empty); stock tickers of companies or funds the article is materially about (not every name dropped);
and 1 or 2 data types from the feed's list. Use an existing data type whenever one fits; suggest a new short name only
when none fits. If images are listed, give the numbers of the ones that are charts, graphs, tables or infographics
carrying data (not photos, logos, author headshots or ads). Facts come from the article only.`;

export const READ_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["relevant", "title", "bigIdea", "summary", "author", "publishedAt", "tickers", "dataTypes", "charts"],
  properties: {
    relevant: { type: "boolean" },
    title: { type: "string" },
    bigIdea: { type: "string" },
    summary: { type: "string" },
    author: { type: "string" },
    publishedAt: { type: "string" },
    tickers: { type: "array", items: { type: "string" } },
    dataTypes: { type: "array", items: { type: "string" } },
    charts: { type: "array", items: { type: "integer" } },
  },
} as const;

export type ImageCandidate = { src: string; alt: string; caption: string };

/** Cut long articles: the reading needs the opening and enough of the body. */
export const READ_MAX_CHARS = 24_000;

export function readPrompt(input: { topic: string; summary: string; types: readonly string[]; title: string; url: string | null; text: string; images: readonly ImageCandidate[] }): string {
  return [
    `Feed topic: ${input.topic}`,
    `What belongs: ${input.summary}`,
    `Feed data types: ${input.types.length ? input.types.join(", ") : "(none yet)"}`,
    `Article: ${input.title}${input.url ? `\nURL: ${input.url}` : ""}`,
    input.images.length ? `Images in the article:\n${input.images.map((img, i) => `${i + 1}. ${img.alt || "(no alt text)"}${img.caption ? ` — caption: ${img.caption}` : ""} (${img.src.split("/").pop()?.slice(0, 80)})`).join("\n")}` : "",
    `Article text:\n${input.text.slice(0, READ_MAX_CHARS)}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** A real calendar day as YYYY-MM-DD (not 2026-02-30), between 1990 and next year. */
export function realDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value && date.getUTCFullYear() > 1990 && date.getUTCFullYear() <= new Date().getUTCFullYear() + 1;
}

export function normalizeReading(raw: unknown, imageCount: number): ArticleReading {
  const data = (raw ?? {}) as Record<string, unknown>;
  const date = str(data.publishedAt, 10);
  return {
    relevant: data.relevant !== false,
    title: str(data.title, 300),
    bigIdea: str(data.bigIdea, 400),
    summary: str(data.summary, 1500),
    author: str(data.author, 120),
    publishedAt: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "",
    tickers: normalizeTickers(Array.isArray(data.tickers) ? data.tickers : []),
    dataTypes: strs(data.dataTypes, 3, 60),
    charts: Array.isArray(data.charts) ? [...new Set(data.charts.filter((n): n is number => Number.isInteger(n) && n >= 1 && n <= imageCount))].slice(0, 6) : [],
  };
}

// ---------------------------------------------------------------------------
// 5. Charts (vision)
// ---------------------------------------------------------------------------

export const CHART_SYSTEM = `You look at one image from a financial article. Say whether it is a chart (a graph or table of data)
or an infographic (a designed graphic that explains with numbers or steps), or neither (a photo, logo, headshot, ad).
For a chart or infographic, describe what it shows in 1 to 3 plain sentences with the key numbers and dates you can read,
and list tickers it is about.`;

export const CHART_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["kind", "description", "tickers"],
  properties: {
    kind: { type: "string", enum: ["chart", "infographic", "neither"] },
    description: { type: "string" },
    tickers: { type: "array", items: { type: "string" } },
  },
} as const;

// ---------------------------------------------------------------------------
// 6. Daily summary
// ---------------------------------------------------------------------------

export const DIGEST_SYSTEM = `You write the daily summary of a news feed for staff at a financial publisher. In 3 to 6 short
sentences say what moved today: the main themes, what is new versus earlier, and anything surprising. Name sources in
parentheses. Plain words, no hype, no investment advice, no bullet points.`;

export const DIGEST_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary"],
  properties: { summary: { type: "string" } },
} as const;

export function digestPrompt(topic: string, articles: readonly { title: string; bigIdea: string; source: string }[]): string {
  return `Feed topic: ${topic}\n\nToday's articles:\n${articles.map((a) => `- ${a.title} (${a.source}): ${a.bigIdea}`).join("\n")}`;
}

// ---------------------------------------------------------------------------
// 7. Data type tidy and voice
// ---------------------------------------------------------------------------

export const TYPES_SYSTEM = `You keep a news feed's data types tidy. Given the list (with article counts), find types that mean
the same thing and should be merged. Only merge true duplicates or one type that is fully part of another. For each merge
give the name to fold in and the name to keep (the clearer, more used one). Return an empty list when nothing should merge.`;

export const TYPES_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["merges"],
  properties: {
    merges: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["from", "into"], properties: { from: { type: "string" }, into: { type: "string" } } },
    },
  },
} as const;

export const VOICE_SYSTEM = `You study the writing style of one source for a library of writing voices. From the excerpts,
describe the voice in plain words: tone, sentence length and rhythm, how it opens, how it uses numbers and evidence,
signature phrases or moves, and what it avoids. Then pick 2 or 3 short representative excerpts (under 60 words each)
from the text exactly as written.`;

export const VOICE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["style", "excerpts"],
  properties: { style: { type: "string" }, excerpts: { type: "array", items: { type: "string" } } },
} as const;

/** Readable reason for a failed AI answer. */
export function aiFailure(reason: string): string {
  return /ran out of room|max_tokens/i.test(reason) ? "The AI answer was cut off. It will try again on the next run." : reason.slice(0, 300);
}
