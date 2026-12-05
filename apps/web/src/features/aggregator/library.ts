import { createHash } from "node:crypto";
import { rawPrisma, type Prisma } from "@pubcommand/db";

/**
 * The Content Library: a Brain area kept apart from every PubCommand business (platform tables
 * content_library_*, no organization or brand, row-level security allows only this bypass transaction).
 * The Content Aggregator writes article distillations, chart descriptions, daily summaries and voice notes here,
 * for future content-generation tools. Nothing here is pushed to a brand Brain or the Master Brain, and no
 * note names the organization, brand, feed or person it came from. Org code never reads it.
 */
export async function contentLibrary<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return rawPrisma().$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
      return fn(tx);
    },
    { timeout: 20_000, maxWait: 10_000 },
  );
}

export type LibraryKind = "article" | "voice" | "digest" | "chart";

/** One-way reference: lets the same thing update its note without storing where it came from. */
export function libraryRef(kind: LibraryKind, ...parts: string[]): string {
  return createHash("sha256").update([kind, ...parts].join("\u0000")).digest("hex");
}

/** Write (or refresh) one note. Never throws: learning must not break collecting. */
export async function writeLibraryNote(note: {
  kind: LibraryKind;
  ref: string;
  title: string;
  body: string;
  topics?: string[];
  tickers?: string[];
  sourceUrl?: string | null;
  sourceKey?: string | null;
}): Promise<void> {
  const data = {
    kind: note.kind,
    title: note.title.slice(0, 300),
    body: note.body.slice(0, 20_000),
    topics: [...new Set((note.topics ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 20),
    tickers: (note.tickers ?? []).slice(0, 20),
    sourceUrl: libraryUrl(note.sourceUrl),
    sourceKey: note.sourceKey ?? null,
    // Writing a note again (the article collected again, Learn voice turned back on) brings a taken-back note back.
    deletedAt: null,
  };
  // The same article collected by two organizations: topics and tickers add up instead of replacing each other.
  await contentLibrary(async (tx) => {
    const existing = await tx.contentLibraryNote.findUnique({ where: { originRef: note.ref }, select: { topics: true, tickers: true } });
    if (!existing) return tx.contentLibraryNote.create({ data: { ...data, originRef: note.ref } });
    return tx.contentLibraryNote.update({
      where: { originRef: note.ref },
      data: { ...data, topics: [...new Set([...existing.topics, ...data.topics])].slice(0, 30), tickers: [...new Set([...existing.tickers, ...data.tickers])].slice(0, 30) },
    });
  }).catch((error) =>
    console.error("[content-library] could not write a note", error instanceof Error ? error.message : error),
  );
}

export type LibraryNote = {
  id: string;
  kind: string;
  title: string;
  body: string;
  topics: string[];
  tickers: string[];
  sourceUrl: string | null;
  sourceKey: string | null;
  createdAt: Date;
  updatedAt: Date;
};

const NOTE_SELECT = { id: true, kind: true, title: true, body: true, topics: true, tickers: true, sourceUrl: true, sourceKey: true, createdAt: true, updatedAt: true } as const;

export type LibrarySearch = {
  query?: string;
  kind?: LibraryKind | null;
  ticker?: string | null;
  /** YYYY-MM-DD, by when the note was last written. */
  since?: string | null;
  until?: string | null;
  limit?: number;
  offset?: number;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Search the Content Library (the console's Aggregator content page, the platform agents' search_content_library tool,
 * and future content-generation tools). Taken-back notes are never returned.
 * - With words: full-text search over title and body (indexed), plus an exact topic or site match, best first.
 * - Without: newest first (by when the note was last written).
 * Returns one page and whether there are more.
 */
export async function searchContentLibrary(input: LibrarySearch): Promise<{ notes: LibraryNote[]; more: boolean }> {
  const query = input.query?.replace(/\s+/g, " ").trim().slice(0, 200) ?? "";
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 200);
  const offset = Math.min(Math.max(input.offset ?? 0, 0), 5000);
  const ticker = input.ticker?.trim().toUpperCase() || null;
  const since = input.since && DAY.test(input.since) ? new Date(`${input.since}T00:00:00Z`) : null;
  const until = input.until && DAY.test(input.until) ? new Date(`${input.until}T23:59:59.999Z`) : null;
  if (!query) {
    const rows = await contentLibrary((tx) =>
      tx.contentLibraryNote.findMany({
        where: {
          deletedAt: null,
          ...(input.kind ? { kind: input.kind } : {}),
          ...(ticker ? { tickers: { has: ticker } } : {}),
          ...(since || until ? { updatedAt: { ...(since ? { gte: since } : {}), ...(until ? { lte: until } : {}) } } : {}),
        },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        skip: offset,
        take: limit + 1,
        select: NOTE_SELECT,
      }),
    );
    return { notes: rows.slice(0, limit), more: rows.length > limit };
  }
  // Inline SQL with plain parameters (never Prisma.sql fragments: AGENTS.md).
  const values: unknown[] = [];
  const param = (value: unknown, cast = "") => {
    values.push(value);
    return `$${values.length}${cast}`;
  };
  const words = param(query);
  const exact = param(query.toLowerCase());
  // A search for "CCJ" also finds notes tagged with that ticker.
  const asTicker = /^[A-Za-z0-9.]{1,10}$/.test(query) ? param(query.toUpperCase()) : null;
  const filters = [
    input.kind ? `n.kind = ${param(input.kind)}` : null,
    // Array containment (@>) so the GIN indexes on tickers and topics are used.
    ticker ? `n.tickers @> ARRAY[${param(ticker)}]::text[]` : null,
    // Plain UTC text, not a Date: a Date is sent as timestamptz and would shift with the session's time zone.
    since ? `n.updated_at >= ${param(`${input.since} 00:00:00`, "::timestamp")}` : null,
    until ? `n.updated_at <= ${param(`${input.until} 23:59:59.999`, "::timestamp")}` : null,
  ].filter(Boolean);
  const rows = await contentLibrary((tx) =>
    tx.$queryRawUnsafe<{ id: string }[]>(
      `SELECT n.id
       FROM content_library_notes n, websearch_to_tsquery('english', ${words}) AS w(query)
       WHERE n.deleted_at IS NULL${filters.map((f) => ` AND ${f}`).join("")}
         AND (n.search_vector @@ w.query OR n.topics @> ARRAY[${exact}]::text[] OR lower(n.source_key) = ${exact}${asTicker ? ` OR n.tickers @> ARRAY[${asTicker}]::text[]` : ""})
       ORDER BY (ts_rank_cd(n.search_vector, w.query, 32) + CASE WHEN n.topics @> ARRAY[${exact}]::text[] OR lower(n.source_key) = ${exact} THEN 1 ELSE 0 END) DESC, n.updated_at DESC, n.id
       OFFSET ${param(offset, "::int")} LIMIT ${param(limit + 1, "::int")}`,
      ...values,
    ),
  );
  if (!rows.length) return { notes: [], more: false };
  const ids = rows.slice(0, limit).map((row) => row.id);
  const notes = await contentLibrary((tx) => tx.contentLibraryNote.findMany({ where: { id: { in: ids } }, select: NOTE_SELECT }));
  const byId = new Map(notes.map((note) => [note.id, note]));
  return { notes: ids.flatMap((id) => (byId.get(id) ? [byId.get(id)!] : [])), more: rows.length > limit };
}

/**
 * Take back what a deleted article taught the library: its article note and its chart notes, unless another feed
 * (in any organization) still holds the same article or chart. Call after the article row is deleted. Never throws.
 */
export async function retireArticleNotes(article: { id: string; url: string | null; contentHash: string | null; chartUrls: string[] }): Promise<void> {
  await contentLibrary(async (tx) => {
    const retire = (ref: string) => tx.contentLibraryNote.updateMany({ where: { originRef: ref, deletedAt: null }, data: { deletedAt: new Date() } });
    // The same key the pipeline wrote the note under: contentHash, else the URL, else the article itself.
    const key = article.contentHash ?? article.url;
    if (key) {
      const live = { feed: { deletedAt: null } };
      const stillHeld = await tx.aggregatorArticle.count({ where: article.contentHash ? { contentHash: article.contentHash, ...live } : { url: article.url, contentHash: null, ...live } });
      if (!stillHeld) await retire(libraryRef("article", key));
    } else {
      await retire(libraryRef("article", article.id));
    }
    // Chart notes are keyed by the image address without its query string, so any size or cache variant still holds it.
    for (const path of [...new Set(article.chartUrls.map((src) => src.split("?")[0] ?? src))].slice(0, 20)) {
      const stillHeld = await tx.aggregatorAsset.count({ where: { OR: [{ originalUrl: path }, { originalUrl: { startsWith: `${path}?` } }], article: { feed: { deletedAt: null } } } });
      if (!stillHeld) await retire(libraryRef("chart", path));
    }
  }).catch((error) => console.error("[content-library] could not take notes back", error instanceof Error ? error.message : error));
}

/**
 * Take back a source's writing-voice note when it is muted or Learn voice is turned off, unless another feed (in any organization) still tracks it
 * with Learn voice on. `label` is the source's label (`sourceLabel`). Never throws.
 */
export async function retireVoiceNote(source: { kind: string; key: string }, label: string): Promise<void> {
  await contentLibrary(async (tx) => {
    const stillLearning = await tx.aggregatorFeedSource.count({ where: { learnVoice: true, state: "TRACKED", source: { kind: source.kind, key: source.key }, feed: { deletedAt: null } } });
    if (!stillLearning) await tx.contentLibraryNote.updateMany({ where: { originRef: libraryRef("voice", label), deletedAt: null }, data: { deletedAt: new Date() } });
  }).catch((error) => console.error("[content-library] could not take a voice note back", error instanceof Error ? error.message : error));
}

/**
 * A source address for the library: scheme, host and path only. Query strings can carry subscriber tokens or emails
 * (logged-in and emailed links), so they never reach the shared library.
 */
export function libraryUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return `${url.protocol}//${url.host}${url.pathname}`.slice(0, 2000);
  } catch {
    return null;
  }
}

/** Counts by kind, for the console. */
export async function libraryCounts(): Promise<Record<LibraryKind, number>> {
  const rows = await contentLibrary((tx) => tx.contentLibraryNote.groupBy({ by: ["kind"], where: { deletedAt: null }, _count: { _all: true } }));
  const out: Record<LibraryKind, number> = { article: 0, voice: 0, digest: 0, chart: 0 };
  for (const row of rows) if (row.kind in out) out[row.kind as LibraryKind] = row._count._all;
  return out;
}
