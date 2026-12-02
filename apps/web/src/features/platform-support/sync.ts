import { platformTx } from "@pubcommand/db";
import { planArticleSync, planCounts, type ChangelogEntry, type Tutorial } from "../../../../../modules/support/platform-kb";
import { repoRoot } from "../usage/reference";
import { repoChangelog, repoTutorials } from "./files";
import { regenerateOrgAppsArticle } from "./org-apps";

/**
 * Repository → database (plus the generated organization-apps article), on every boot and every night (usage.insights), and from the
 * console's "Re-sync from repo". Tutorials: a super admin's console edit is kept; when the
 * repository file changes after that edit, the new version is held for review ("repo updated,
 * review") instead of overwriting. Removed files archive their article. Changelog entries are
 * repository-only: they follow the files exactly.
 */

export type SupportSyncResult = {
  tutorials: { create: number; update: number; flag: number; restore: number; archive: number; keep: number };
  changelog: { created: number; updated: number; archived: number };
  orgApps?: "created" | "updated" | "unchanged" | "failed";
  errors: string[];
  skipped?: string;
};

function articleData(tutorial: Tutorial) {
  return {
    title: tutorial.title,
    summary: tutorial.summary,
    body: tutorial.body,
    moduleId: tutorial.moduleId,
    category: tutorial.category,
    audience: tutorial.audience,
    order: tutorial.order,
    sourcePath: tutorial.sourcePath,
    sourceHash: tutorial.hash,
  };
}

function entryData(entry: ChangelogEntry) {
  return { title: entry.title, date: new Date(`${entry.date}T00:00:00Z`), summary: entry.summary, body: entry.body, apps: entry.apps, sourceHash: entry.hash };
}

export async function syncPlatformSupport(root: string | null = repoRoot()): Promise<SupportSyncResult> {
  const empty: SupportSyncResult = { tutorials: { create: 0, update: 0, flag: 0, restore: 0, archive: 0, keep: 0 }, changelog: { created: 0, updated: 0, archived: 0 }, errors: [] };
  const tutorials = repoTutorials(root);
  const changelog = repoChangelog(root);
  // No docs folder at all (an unusual build): never archive everything because of it.
  // The generated organization-apps article does not depend on the files.
  const orgApps = await regenerateOrgAppsArticle().catch((error: unknown) => {
    console.warn("[support] organization apps article failed", error);
    return "failed" as const;
  });
  if (!tutorials.found && !changelog.found) return { ...empty, orgApps, skipped: "No docs/tutorials or docs/changelog folder found." };
  const errors = [...tutorials.errors, ...changelog.errors];

  return platformTx(async (tx) => {
    const result: SupportSyncResult = { ...empty, orgApps, errors };
    if (tutorials.found) {
      const rows = await tx.platformSupportArticle.findMany({ select: { id: true, slug: true, sourceHash: true, sourcePath: true, editedAt: true, pendingHash: true, archivedAt: true, generated: true, retiredAt: true, title: true, summary: true, body: true, audience: true, moduleId: true, category: true, order: true } });
      const actions = planArticleSync(tutorials.items, rows);
      result.tutorials = planCounts(actions);
      for (const action of actions) {
        if (action.kind === "create") await tx.platformSupportArticle.create({ data: { slug: action.tutorial.slug, ...articleData(action.tutorial) } });
        else if (action.kind === "update")
          await tx.platformSupportArticle.update({ where: { id: action.row.id }, data: { ...articleData(action.tutorial), archivedAt: null, editedAt: null, editedById: null, repoChangedAt: null, pendingTitle: null, pendingSummary: null, pendingBody: null, pendingHash: null } });
        else if (action.kind === "flag")
          await tx.platformSupportArticle.update({
            where: { id: action.row.id },
            data: { repoChangedAt: new Date(), pendingTitle: action.tutorial.title, pendingSummary: action.tutorial.summary, pendingBody: action.tutorial.body, pendingHash: action.tutorial.hash, archivedAt: null },
          });
        else if (action.kind === "restore") await tx.platformSupportArticle.update({ where: { id: action.row.id }, data: { archivedAt: null } });
        else if (action.kind === "archive") await tx.platformSupportArticle.update({ where: { id: action.row.id }, data: { archivedAt: new Date() } });
      }
    }
    if (changelog.found) {
      const rows = await tx.platformChangelogEntry.findMany({ select: { id: true, slug: true, sourceHash: true, archivedAt: true } });
      const bySlug = new Map(rows.map((row) => [row.slug, row]));
      for (const entry of changelog.items) {
        const row = bySlug.get(entry.slug);
        bySlug.delete(entry.slug);
        if (!row) {
          await tx.platformChangelogEntry.create({ data: { slug: entry.slug, ...entryData(entry) } });
          result.changelog.created += 1;
        } else if (row.sourceHash !== entry.hash || row.archivedAt) {
          await tx.platformChangelogEntry.update({ where: { id: row.id }, data: { ...entryData(entry), archivedAt: null } });
          result.changelog.updated += 1;
        }
      }
      const gone = [...bySlug.values()].filter((row) => !row.archivedAt).map((row) => row.id);
      if (gone.length) await tx.platformChangelogEntry.updateMany({ where: { id: { in: gone } }, data: { archivedAt: new Date() } });
      result.changelog.archived = gone.length;
    }
    return result;
  });
}
