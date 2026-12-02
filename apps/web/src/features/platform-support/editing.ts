import { appendPlatformAudit, platformTx } from "@pubcommand/db";
import { moduleRegistry } from "@pubcommand/modules";
import { CONSOLE_SOURCE, KB_CATEGORIES, LINKS_SLUG, ORG_APPS_SLUG, TUTORIAL_SLUG, appFeatureOptions } from "../../../../../modules/support/platform-kb";

/**
 * Writing and editing Platform Support guides, shared by the console (super admins) and platform AI
 * agents with "Can make admin changes" (MCP tools support_tutorial_create / _update / _retire).
 * A new guide is live at once; it has no repository file (sourcePath CONSOLE_SOURCE), so the sync
 * keeps it, and if a file with its slug is added later that file waits for review like an edit.
 * An edit is kept when the repository syncs (the file changing later asks for a review); a guide
 * taken down stays down until it is restored. Generated articles cannot be changed. Every change is
 * written to the platform audit log (target platform_support_article).
 */

export type ArticleEdit = { title: string; summary: string; body: string; audience: string; app: string | null; category: string; order: number };
export type EditResult = { ok: true; id: string; slug: string } | { ok: false; error: string };

export const BODY_MAX = 100_000;

async function liveAudienceSlugs(): Promise<Set<string>> {
  const rows = await platformTx((tx) => tx.platformSupportAudience.findMany({ where: { archivedAt: null }, select: { slug: true } }));
  return new Set(rows.map((row) => row.slug));
}

/** Plain-language problems with an edit, or null. */
export async function articleEditProblem(edit: ArticleEdit): Promise<string | null> {
  if (!edit.title || !edit.summary || edit.body.length < 20) return "A tutorial needs a title, a one-line summary and some steps.";
  if (edit.title.length > 200 || edit.summary.length > 400 || edit.body.length > BODY_MAX) return "That is too long (title 200, summary 400, text 100,000 characters).";
  if (!(await liveAudienceSlugs()).has(edit.audience)) return "Choose who can read it (an audience that exists).";
  if (edit.app && !appFeatureOptions(moduleRegistry.all()).some((option) => option.key === edit.app)) return "Choose an app or feature from the list.";
  if (!(KB_CATEGORIES as readonly string[]).includes(edit.category)) return `Choose a section: ${KB_CATEGORIES.join(", ")}.`;
  if (!Number.isInteger(edit.order)) return "Order must be a whole number.";
  return null;
}

async function findArticle(where: { id?: string; slug?: string }) {
  return platformTx((tx) => tx.platformSupportArticle.findFirst({ where: where.id ? { id: where.id } : { slug: where.slug ?? "" } }));
}

/**
 * Saves an edit. `changes` may hold only the fields to change; the rest keep their current value.
 * `via` (e.g. the agent's id) goes into the audit metadata.
 */
export async function editArticle(input: { id?: string; slug?: string; changes: Partial<ArticleEdit>; actorId: string; via?: Record<string, string> }): Promise<EditResult> {
  const row = await findArticle(input);
  if (!row) return { ok: false, error: "No tutorial with that slug." };
  if (row.generated) return { ok: false, error: "This article is made by PubCommand on every sync and cannot be edited." };
  const next: ArticleEdit = {
    title: (input.changes.title ?? row.title).trim(),
    summary: (input.changes.summary ?? row.summary).trim(),
    body: (input.changes.body ?? row.body).replace(/\r\n/g, "\n").trim(),
    audience: input.changes.audience ?? row.audience,
    app: input.changes.app === undefined ? row.moduleId : input.changes.app || null,
    category: input.changes.category ?? row.category,
    order: input.changes.order ?? row.order,
  };
  const problem = await articleEditProblem(next);
  if (problem) return { ok: false, error: problem };
  await platformTx((tx) =>
    tx.platformSupportArticle.update({
      where: { id: row.id },
      data: { title: next.title, summary: next.summary, body: next.body, audience: next.audience, moduleId: next.app, category: next.category, order: next.order, editedById: input.actorId, editedAt: new Date() },
    }),
  );
  await appendPlatformAudit({
    actorId: input.actorId,
    action: "platform_support.article.updated",
    targetType: "platform_support_article",
    targetId: row.id,
    metadata: { slug: row.slug, audience: next.audience, app: next.app, fields: Object.keys(input.changes).join(","), ...(input.via ?? {}) },
  });
  return { ok: true, id: row.id, slug: row.slug };
}

/** Publishes a new guide (live at once). Same checks as an edit; the slug must be new. */
export async function createArticle(input: { slug: string; article: ArticleEdit; actorId: string; via?: Record<string, string> }): Promise<EditResult> {
  const slug = input.slug.trim().toLowerCase();
  if (!TUTORIAL_SLUG.test(slug) || slug.length > 80) return { ok: false, error: "The slug must be lowercase words joined by hyphens (80 characters at most), e.g. exporting-form-results." };
  if (slug === ORG_APPS_SLUG || slug === LINKS_SLUG) return { ok: false, error: "That slug is reserved." };
  const next: ArticleEdit = {
    title: input.article.title.trim(),
    summary: input.article.summary.trim(),
    body: input.article.body.replace(/\r\n/g, "\n").trim(),
    audience: input.article.audience.trim(),
    app: input.article.app?.trim() || null,
    category: input.article.category,
    order: input.article.order,
  };
  const problem = await articleEditProblem(next);
  if (problem) return { ok: false, error: problem };
  if (await findArticle({ slug })) return { ok: false, error: `A tutorial with the slug "${slug}" already exists. Edit it instead, or choose another slug.` };
  const now = new Date();
  let id: string;
  try {
    const row = await platformTx((tx) =>
      tx.platformSupportArticle.create({
        data: { slug, title: next.title, summary: next.summary, body: next.body, audience: next.audience, moduleId: next.app, category: next.category, order: next.order, sourcePath: CONSOLE_SOURCE, sourceHash: "", editedById: input.actorId, editedAt: now },
        select: { id: true },
      }),
    );
    id = row.id;
  } catch (error) {
    if ((error as { code?: string } | null)?.code === "P2002") return { ok: false, error: `A tutorial with the slug "${slug}" already exists.` };
    throw error;
  }
  await appendPlatformAudit({
    actorId: input.actorId,
    action: "platform_support.article.created",
    targetType: "platform_support_article",
    targetId: id,
    metadata: { slug, audience: next.audience, app: next.app, section: next.category, ...(input.via ?? {}) },
  });
  return { ok: true, id, slug };
}

/** Takes a guide down (hidden everywhere, kept out of the sync) or restores it. */
export async function retireArticle(input: { id?: string; slug?: string; retire: boolean; actorId: string; via?: Record<string, string> }): Promise<EditResult> {
  const row = await findArticle(input);
  if (!row) return { ok: false, error: "No tutorial with that slug." };
  if (row.generated) return { ok: false, error: "This article is made by PubCommand on every sync and cannot be taken down." };
  const now = new Date();
  await platformTx((tx) =>
    tx.platformSupportArticle.update({
      where: { id: row.id },
      // Restoring keeps archivedAt only when the repository file is gone (the sync sets that).
      data: input.retire ? { retiredAt: now, retiredById: input.actorId, archivedAt: row.archivedAt ?? now } : { retiredAt: null, retiredById: null, archivedAt: row.sourcePath.startsWith("docs/") || row.sourcePath === CONSOLE_SOURCE ? null : row.archivedAt },
    }),
  );
  await appendPlatformAudit({
    actorId: input.actorId,
    action: input.retire ? "platform_support.article.retired" : "platform_support.article.restored",
    targetType: "platform_support_article",
    targetId: row.id,
    metadata: { slug: row.slug, ...(input.via ?? {}) },
  });
  return { ok: true, id: row.id, slug: row.slug };
}
