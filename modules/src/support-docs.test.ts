import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { KB_FEATURE_KEYS, parseChangelog, parseTutorial } from "../support/platform-kb";
import { moduleManifests } from "./index";

/**
 * PubCommand Support cannot go stale silently: every app with a manifest has a tutorial in
 * docs/tutorials (front matter `app: <module id>`), and every tutorial and changelog file parses.
 * Rules: AGENTS.md ("Support tutorials and the changelog").
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const tutorialsDir = path.join(root, "docs", "tutorials");
const changelogDir = path.join(root, "docs", "changelog");

function markdown(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(".md") && name.toLowerCase() !== "readme.md").sort() : [];
}

/** Apps without a tutorial on purpose: the reference stub. */
const NO_TUTORIAL = new Set(["example"]);

describe("PubCommand Support tutorials", () => {
  const files = markdown(tutorialsDir);
  const parsed = files.map((name) => ({ name, result: parseTutorial(name, readFileSync(path.join(tutorialsDir, name), "utf8")) }));

  it("parse (front matter: title, summary, audience, order, optional app)", () => {
    const errors = parsed.flatMap(({ result }) => (result.ok ? [] : result.errors));
    expect(errors).toEqual([]);
    expect(files.length).toBeGreaterThan(0);
  });

  it("cover every app with a manifest", () => {
    const covered = new Set(parsed.flatMap(({ result }) => (result.ok && result.value.moduleId ? [result.value.moduleId] : [])));
    const missing = moduleManifests.map((manifest) => manifest.id).filter((id) => !NO_TUTORIAL.has(id) && !covered.has(id));
    expect(missing, `Add docs/tutorials/<app>.md with "app: <id>" for: ${missing.join(", ")}`).toEqual([]);
  });

  it("name only real apps or features", () => {
    const ids = new Set([...moduleManifests.map((manifest) => manifest.id), ...KB_FEATURE_KEYS]);
    const unknown = parsed.flatMap(({ name, result }) => (result.ok && result.value.moduleId && !ids.has(result.value.moduleId) ? [`${name}: ${result.value.moduleId}`] : []));
    expect(unknown).toEqual([]);
  });
});

describe("Changelog entries", () => {
  it("parse (front matter: title, date, summary, apps) and their date matches the file name", () => {
    const errors: string[] = [];
    for (const name of markdown(changelogDir)) {
      const result = parseChangelog(name, readFileSync(path.join(changelogDir, name), "utf8"));
      if (!result.ok) errors.push(...result.errors);
      else if (!name.startsWith(result.value.date)) errors.push(`${name}: date ${result.value.date} does not match the file name.`);
    }
    expect(errors).toEqual([]);
    expect(markdown(changelogDir).length).toBeGreaterThan(0);
  });
});
