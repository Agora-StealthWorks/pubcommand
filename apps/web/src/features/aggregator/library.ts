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

/** Search the Content Library (for content-generation tools and the console). Newest first. */
export async function searchContentLibrary(input: { query?: string; kind?: LibraryKind | null; ticker?: string | null; limit?: number }) {
  const query = input.query?.trim().slice(0, 200);
  return contentLibrary((tx) =>
    tx.contentLibraryNote.findMany({
      where: {
        ...(input.kind ? { kind: input.kind } : {}),
        ...(input.ticker ? { tickers: { has: input.ticker.toUpperCase() } } : {}),
        ...(query
          ? { OR: [{ title: { contains: query, mode: "insensitive" } }, { body: { contains: query, mode: "insensitive" } }, { topics: { has: query } }, { sourceKey: query.toLowerCase() }] }
          : {}),
      },
      orderBy: { createdAt: "desc" },
      take: Math.min(Math.max(input.limit ?? 50, 1), 200),
    }),
  );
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
  const rows = await contentLibrary((tx) => tx.contentLibraryNote.groupBy({ by: ["kind"], _count: { _all: true } }));
  const out: Record<LibraryKind, number> = { article: 0, voice: 0, digest: 0, chart: 0 };
  for (const row of rows) if (row.kind in out) out[row.kind as LibraryKind] = row._count._all;
  return out;
}
