import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "@/features/usage/reference";

/**
 * Minimal reader for docs/changelog/*.md (frontmatter: title, date, summary, apps), newest first.
 * Placeholder with the agreed signature so the app home's "What's new" works; the changelog
 * builder's full version replaces this file.
 */
export type ChangelogEntry = { slug: string; title: string; date: string; summary: string; apps: string[] };

function frontmatter(markdown: string): Record<string, string> {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown);
  if (!match) return {};
  const out: Record<string, string> = {};
  for (const line of match[1]!.split(/\r?\n/)) {
    const pair = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (pair) out[pair[1]!] = pair[2]!.trim().replace(/^["']|["']$/g, "");
  }
  return out;
}

function listValue(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .replace(/^\[|\]$/g, "")
    .split(",")
    .map((item) => item.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
}

export async function latestChangelog(limit: number): Promise<ChangelogEntry[]> {
  const root = repoRoot();
  const dir = root ? join(root, "docs", "changelog") : null;
  if (!dir || !existsSync(dir)) return [];
  const entries: ChangelogEntry[] = [];
  for (const file of readdirSync(dir)) {
    if (!file.endsWith(".md") || file.toLowerCase() === "readme.md") continue;
    const markdown = readFileSync(join(dir, file), "utf8");
    const meta = frontmatter(markdown);
    const heading = /^#\s+(.+)$/m.exec(markdown)?.[1]?.trim();
    entries.push({
      slug: file.replace(/\.md$/, ""),
      title: meta.title || heading || file.replace(/\.md$/, ""),
      date: meta.date || file.slice(0, 10),
      summary: meta.summary || "",
      apps: listValue(meta.apps),
    });
  }
  return entries.sort((a, b) => b.date.localeCompare(a.date)).slice(0, Math.max(0, limit));
}
