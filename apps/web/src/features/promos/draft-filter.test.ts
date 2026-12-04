import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { NOT_DRAFT_PROMO } from "@pubcommand/db";

/**
 * Draft promos (`promos.lifecycle = 'draft'`, a promo project's promo before launch) never reach the Brain, the Promo
 * Model, results, best performers, market views, dedupe or any count or list of promos (docs/DATA-MODEL.md "Promo
 * projects, drafts and Copy tools"). This test reads the source and fails when a promo reader forgets that:
 *
 * - every Prisma `promo.findMany/findFirst/findUnique/count/groupBy/aggregate(...)` call must name `NOT_DRAFT_PROMO`,
 *   `lifecycle`, or one of the shared filters below that include it;
 * - every raw SQL `FROM promos` / `JOIN promos` (upper-case keywords, as all SQL here is written) must say `lifecycle`
 *   in the same query;
 * - or the call carries a `draft-promos: <reason>` comment (on it or the two lines above) saying why drafts belong
 *   there (a write path that must move every promo, a lookup by id of a row the caller already filtered…).
 */

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "../../../../..");
const roots = ["apps/web/src", "apps/worker/src", "modules", "packages"].map((r) => join(repo, r));

/** Shared where-fragments that already leave drafts out (each is checked below to really contain the filter). */
const SHARED_FILTERS: Record<string, string> = {
  MARKET_WHERE: "apps/web/src/features/promo-model/market.ts",
  LIVE_PROMO: "apps/web/src/features/publications/records.ts",
};
const OK_TOKENS = ["NOT_DRAFT_PROMO", "lifecycle", ...Object.keys(SHARED_FILTERS)];
const MARKER = "draft-promos:";

function sourceFiles(dir: string, out: string[] = []): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of entries) {
    if (name === "node_modules" || name === "migrations" || name === ".next" || name === "dist" || name === "generated") continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith(".d.ts")) out.push(full);
  }
  return out;
}

/** The text of the call starting at the "(" at `open`, through its matching ")". */
function callText(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    const c = text[i];
    if (c === "(") depth += 1;
    else if (c === ")") {
      depth -= 1;
      if (depth === 0) return text.slice(open, i + 1);
    }
  }
  return text.slice(open);
}

const lineOf = (text: string, index: number) => text.slice(0, index).split("\n").length;

/** The two lines above `index` and the line it is on. */
function leadIn(text: string, index: number): string {
  const lines = text.slice(0, index).split("\n");
  return lines.slice(-3).join("\n");
}

type Finding = { file: string; line: number; what: string };

function scan(): { missing: Finding[]; checked: number } {
  const missing: Finding[] = [];
  let checked = 0;
  for (const file of roots.flatMap((r) => sourceFiles(r))) {
    const text = readFileSync(file, "utf8");
    const rel = relative(repo, file);
    if (rel === "packages/db/src/promo-lifecycle.ts") continue;
    for (const m of text.matchAll(/\.promo\s*\.\s*(findMany|findFirst|findUnique|findFirstOrThrow|findUniqueOrThrow|count|groupBy|aggregate)\s*\(/g)) {
      checked += 1;
      const open = m.index! + m[0].length - 1;
      const call = callText(text, open);
      if (OK_TOKENS.some((t) => call.includes(t)) || call.includes(MARKER) || leadIn(text, m.index!).includes(MARKER)) continue;
      missing.push({ file: rel, line: lineOf(text, m.index!), what: `promo.${m[1]}` });
    }
    for (const m of text.matchAll(/\b(FROM|JOIN)\s+"?promos"?(?=[\s)`"]|$)/g)) {
      const before = text.slice(Math.max(0, m.index! - 12), m.index!);
      if (/DELETE\s+$/i.test(before)) continue;
      // Only SQL inside a template literal: from the match to the closing backtick.
      const end = text.indexOf("`", m.index!);
      if (end < 0) continue;
      const start = text.lastIndexOf("`", m.index!);
      if (start < 0) continue;
      checked += 1;
      const query = text.slice(start, end);
      if (query.includes("lifecycle") || query.includes(MARKER) || leadIn(text, start).includes(MARKER)) continue;
      missing.push({ file: rel, line: lineOf(text, m.index!), what: `SQL ${m[0].trim()}` });
    }
  }
  return { missing, checked };
}

describe("draft promos are left out of every promo reader", () => {
  it("NOT_DRAFT_PROMO leaves out lifecycle 'draft'", () => {
    expect(NOT_DRAFT_PROMO).toEqual({ lifecycle: { not: "draft" } });
  });

  it("the shared filters the scan trusts contain the draft filter", () => {
    for (const [name, file] of Object.entries(SHARED_FILTERS)) {
      const text = readFileSync(join(repo, file), "utf8");
      const def = text.match(new RegExp(`const ${name}\\b[^;]*;`));
      expect(def, `${name} is defined in ${file}`).not.toBeNull();
      expect(def![0], `${name} includes NOT_DRAFT_PROMO`).toMatch(/NOT_DRAFT_PROMO|lifecycle/);
    }
  });

  it("every promo.find*/count/groupBy and raw FROM promos filters drafts or says why not", () => {
    const { missing, checked } = scan();
    expect(checked).toBeGreaterThan(100);
    expect(
      missing.map((f) => `${f.file}:${f.line} ${f.what}`),
      "Add ...NOT_DRAFT_PROMO (Prisma) or `AND p.lifecycle <> 'draft'` (SQL), or a `// draft-promos: <reason>` comment",
    ).toEqual([]);
  });
});
