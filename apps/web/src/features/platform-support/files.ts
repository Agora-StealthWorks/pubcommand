import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { parseChangelog, parseTutorial, type ChangelogEntry, type Tutorial } from "../../../../../modules/support/platform-kb";
import { repoRoot } from "../usage/reference";

/**
 * The repository's PubCommand Support tutorials (docs/tutorials/*.md) and changelog entries
 * (docs/changelog/*.md). Files that do not parse are reported, never half-loaded.
 * The Master Brain's reference sync (usage/reference.ts) reads only top-level docs/*.md, so
 * these sub-folders do not also land there as platform docs.
 */

export type RepoFiles<T> = { items: T[]; errors: string[]; found: boolean };

function readFolder<T>(root: string | null, folder: string, parse: (name: string, text: string) => { ok: true; value: T } | { ok: false; errors: string[] }): RepoFiles<T> {
  const dir = root ? path.join(root, "docs", folder) : null;
  if (!dir || !existsSync(dir)) return { items: [], errors: [], found: false };
  const items: T[] = [];
  const errors: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith(".md") || name.toLowerCase() === "readme.md") continue;
    const parsed = parse(name, readFileSync(path.join(dir, name), "utf8"));
    if (parsed.ok) items.push(parsed.value);
    else errors.push(...parsed.errors);
  }
  return { items, errors, found: true };
}

export function repoTutorials(root: string | null = repoRoot()): RepoFiles<Tutorial> {
  return readFolder(root, "tutorials", parseTutorial);
}

export function repoChangelog(root: string | null = repoRoot()): RepoFiles<ChangelogEntry> {
  return readFolder(root, "changelog", parseChangelog);
}
