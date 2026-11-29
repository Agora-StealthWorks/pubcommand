import { platformTx } from "@pubcommand/db";

/**
 * The running changelog (docs/changelog/*.md, synced into platform_changelog_entries on boot
 * and nightly by features/platform-support/sync.ts). Newest first.
 */

export type ChangelogSummary = { slug: string; title: string; date: string; summary: string; apps: string[] };
export type ChangelogItem = ChangelogSummary & { body: string };

function day(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** The newest entries, for "What's new" on the app home. Never throws: an empty list on any error. */
export async function latestChangelog(limit = 5): Promise<ChangelogSummary[]> {
  try {
    const rows = await platformTx((tx) =>
      tx.platformChangelogEntry.findMany({
        where: { archivedAt: null },
        orderBy: [{ date: "desc" }, { slug: "desc" }],
        take: Math.max(1, Math.min(50, Math.round(limit))),
        select: { slug: true, title: true, date: true, summary: true, apps: true },
      }),
    );
    return rows.map((row) => ({ ...row, date: day(row.date) }));
  } catch (error) {
    console.warn("[changelog] could not load", error);
    return [];
  }
}

/** Every entry with its "Read more" body, optionally only those touching one app. */
export async function listChangelog(options: { limit?: number; app?: string } = {}): Promise<ChangelogItem[]> {
  const rows = await platformTx((tx) =>
    tx.platformChangelogEntry.findMany({
      where: { archivedAt: null, ...(options.app ? { apps: { has: options.app } } : {}) },
      orderBy: [{ date: "desc" }, { slug: "desc" }],
      take: Math.max(1, Math.min(500, options.limit ?? 200)),
      select: { slug: true, title: true, date: true, summary: true, apps: true, body: true },
    }),
  );
  return rows.map((row) => ({ ...row, date: day(row.date) }));
}
