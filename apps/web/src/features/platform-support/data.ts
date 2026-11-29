import { platformTx } from "@pubcommand/db";
import { normalizeQuestion } from "../../../../../modules/support/gaps";
import { KB_CATEGORIES, fitsApps, rankArticles } from "../../../../../modules/support/platform-kb";
import { loadUserContext } from "./user-context";

/**
 * Reading Platform Support: the article list, one article, search, and the gaps a search
 * leaves (questions with no answer). Every read names who it is for: the audiences allowed and,
 * for an agent answering one person, the apps that person's organizations have.
 * Platform tables, so every read goes through platformTx.
 */

export type ArticleSummary = { slug: string; title: string; summary: string; moduleId: string | null; category: string; audience: string; order: number; updatedAt: Date };
export type Article = ArticleSummary & { id: string; body: string; generated: boolean; editedAt: Date | null; repoChangedAt: Date | null; updatedAt: Date };
export type ReadFilter = { audiences: readonly string[]; orgApps?: ReadonlySet<string> | null };

const SUMMARY_SELECT = { slug: true, title: true, summary: true, moduleId: true, category: true, audience: true, order: true, updatedAt: true } as const;

/** The audiences this person qualifies for (platform-wide; org-admin for organization admins; all for staff). */
export async function viewerAudiences(userId: string): Promise<string[]> {
  return (await loadUserContext(userId))?.audiences ?? ["platform-wide"];
}

function categoryRank(category: string): number {
  const index = (KB_CATEGORIES as readonly string[]).indexOf(category);
  return index < 0 ? KB_CATEGORIES.length : index;
}

export function sortArticles<T extends ArticleSummary>(rows: T[]): T[] {
  return [...rows].sort((a, b) => categoryRank(a.category) - categoryRank(b.category) || a.order - b.order || a.title.localeCompare(b.title));
}

function fits(filter: ReadFilter) {
  return (row: { moduleId: string | null }) => fitsApps(row.moduleId, filter.orgApps ?? null);
}

export async function listArticles(filter: ReadFilter): Promise<ArticleSummary[]> {
  const rows = await platformTx((tx) => tx.platformSupportArticle.findMany({ where: { archivedAt: null, audience: { in: [...filter.audiences] } }, select: SUMMARY_SELECT }));
  return sortArticles(rows.filter(fits(filter)));
}

export async function getArticle(slug: string, filter: ReadFilter): Promise<Article | null> {
  if (!/^[a-z0-9-]{1,120}$/.test(slug)) return null;
  const row = await platformTx((tx) =>
    tx.platformSupportArticle.findFirst({
      where: { slug, archivedAt: null, audience: { in: [...filter.audiences] } },
      select: { ...SUMMARY_SELECT, id: true, body: true, generated: true, editedAt: true, repoChangedAt: true },
    }),
  );
  return row && fits(filter)(row) ? row : null;
}

/** Ranked search. A question with no answer is kept as a gap (source: reader, api or mcp). */
export async function searchArticles(query: string, filter: ReadFilter, options: { limit?: number; gapSource?: "reader" | "api" | "mcp" } = {}) {
  const q = query.trim().slice(0, 300);
  if (!q) return [];
  const rows = await platformTx((tx) => tx.platformSupportArticle.findMany({ where: { archivedAt: null, audience: { in: [...filter.audiences] } }, select: { ...SUMMARY_SELECT, body: true } }));
  const hits = rankArticles(q, rows.filter(fits(filter)), options.limit ?? 10);
  if (!hits.length && options.gapSource) await recordGap({ question: q, reason: "A search found no tutorial.", source: options.gapSource }).catch(() => undefined);
  return hits.map(({ article: { body: _body, ...article }, score, snippet }) => ({ ...article, score, snippet }));
}

/** Audiences in their order, with names (archived ones last, marked). */
export async function listAudiences(options: { includeArchived?: boolean } = {}) {
  return platformTx((tx) => tx.platformSupportAudience.findMany({ where: options.includeArchived ? {} : { archivedAt: null }, orderBy: [{ archivedAt: { sort: "desc", nulls: "first" } }, { order: "asc" }, { name: "asc" }] }));
}

export async function audienceNames(): Promise<Record<string, string>> {
  return Object.fromEntries((await listAudiences({ includeArchived: true })).map((row) => [row.slug, row.name]));
}

/** One row per distinct question, with a count. A resolved question that comes back is reopened. */
export async function recordGap(input: { question: string; reason: string; source: "reader" | "api" | "mcp" | "manual"; actorId?: string | null }): Promise<"added" | "repeated" | "skipped"> {
  const normalized = normalizeQuestion(input.question);
  if (normalized.split(" ").filter((w) => w.length > 2).length < 2) return "skipped";
  return platformTx(async (tx) => {
    const existing = await tx.platformSupportGap.findUnique({ where: { normalized }, select: { id: true, count: true, status: true } });
    if (existing) {
      await tx.platformSupportGap.update({
        where: { id: existing.id },
        data: { count: existing.count + 1, lastSeenAt: new Date(), ...(existing.status === "dismissed" ? {} : { status: "open", resolvedAt: null }) },
      });
      return "repeated";
    }
    await tx.platformSupportGap.create({ data: { question: input.question.slice(0, 500), normalized, reason: input.reason.slice(0, 200), source: input.source, createdById: input.actorId ?? null } });
    return "added";
  });
}
