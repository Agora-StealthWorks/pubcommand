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
 * - every Prisma `promo.findMany/findFirst/findUnique/count/groupBy/aggregate(...)` call's `where` must hold
 *   `NOT_DRAFT_PROMO`, a `lifecycle:` condition, or one of the shared filters below that include it;
 * - every child-table read (promo codes, gurus, versions…) that filters on its promo (`promo: { … }`) does the same
 *   inside that filter;
 * - every `FROM promos` / `JOIN promos` in a raw query ($queryRaw/$executeRaw templates, any case) is checked on its
 *   own: `<alias>.lifecycle` (or a bare `lifecycle` when the table has no alias) must appear in the query;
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

/** The text of the object literal starting at the "{" at `open`, through its matching "}". */
function braceText(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    const c = text[i];
    if (c === "{") depth += 1;
    else if (c === "}") {
      depth -= 1;
      if (depth === 0) return text.slice(open, i + 1);
    }
  }
  return text.slice(open);
}

/**
 * The `where` of a Prisma call: the object literal after `where:`, or the expression after it (an identifier such as
 * `where: full`), or "" when the call has no where or uses the shorthand `{ where }`.
 */
function whereOf(call: string): string {
  const m = /\bwhere\s*:\s*/.exec(call);
  if (!m) return "";
  const at = m.index + m[0].length;
  if (call[at] === "{") return braceText(call, at);
  return /^[A-Za-z_$][\w$.]*/.exec(call.slice(at))?.[0] ?? "";
}

/** A where that leaves drafts out: the shared filter, a `lifecycle:` condition, or a shared filter that includes it. */
const filtersDrafts = (where: string) => /\bNOT_DRAFT_PROMO\b|\blifecycle\s*:/.test(where) || Object.keys(SHARED_FILTERS).some((name) => new RegExp(`\\b${name}\\b`).test(where));

/** The SQL of every tagged raw query ($queryRaw`…`, $executeRaw`…`, and the Unsafe forms with a template), with offsets. */
function rawQueries(text: string): { start: number; body: string }[] {
  const out: { start: number; body: string }[] = [];
  for (const m of text.matchAll(/\$(?:queryRaw|executeRaw)(?:Unsafe)?\s*(?:<[^`(]*?>)?\s*\(?\s*`/g)) {
    const start = m.index! + m[0].length;
    // The template ends at the next backtick outside ${…}.
    let depth = 0;
    let i = start;
    for (; i < text.length; i += 1) {
      if (text.startsWith("${", i)) {
        depth += 1;
        i += 1;
      } else if (text[i] === "}" && depth) depth -= 1;
      else if (text[i] === "`" && !depth) break;
    }
    out.push({ start, body: text.slice(start, i) });
  }
  return out;
}

const SQL_WORDS = new Set(["where", "on", "join", "left", "right", "inner", "outer", "cross", "set", "group", "order", "limit", "offset", "using", "union", "returning", "for", "and", "or", "as", "lateral", "natural", "full", "window", "having", "except", "intersect"]);

/** Models whose reads can filter on their promo (`promo: { … }`): such a filter must leave drafts out too. */
const CHILD_READ = /\.(promoCode|promoGuru|promoVersion|promoAnalysis|promoPrediction|promoPull|promoFile|promoPerformance|promoReading|promoTrainingExample|promoDuplicateFlag|promoLesson)\s*\.\s*(findMany|findFirst|findUnique|findFirstOrThrow|findUniqueOrThrow|count|groupBy|aggregate)\s*\(/g;

function scan(): { missing: Finding[]; checked: number } {
  const missing: Finding[] = [];
  let checked = 0;
  for (const file of roots.flatMap((r) => sourceFiles(r))) {
    const text = readFileSync(file, "utf8");
    const rel = relative(repo, file);
    if (rel === "packages/db/src/promo-lifecycle.ts") continue;
    const marked = (index: number, call = "") => call.includes(MARKER) || leadIn(text, index).includes(MARKER);
    for (const m of text.matchAll(/\.promo\s*\.\s*(findMany|findFirst|findUnique|findFirstOrThrow|findUniqueOrThrow|count|groupBy|aggregate)\s*\(/g)) {
      checked += 1;
      const call = callText(text, m.index! + m[0].length - 1);
      if (filtersDrafts(whereOf(call)) || marked(m.index!, call)) continue;
      missing.push({ file: rel, line: lineOf(text, m.index!), what: `promo.${m[1]}` });
    }
    for (const m of text.matchAll(CHILD_READ)) {
      const call = callText(text, m.index! + m[0].length - 1);
      const where = whereOf(call);
      const rel_ = /\bpromo\s*:\s*\{/.exec(where);
      if (!rel_) continue;
      checked += 1;
      if (filtersDrafts(braceText(where, rel_.index + rel_[0].length - 1)) || marked(m.index!, call)) continue;
      missing.push({ file: rel, line: lineOf(text, m.index!), what: `${m[1]}.${m[2]} with a promo: filter` });
    }
    for (const q of rawQueries(text)) {
      for (const m of q.body.matchAll(/\b(from|join)\s+"?promos"?(?:\s+(?:as\s+)?"?([a-z_][a-z0-9_]*)"?)?/gi)) {
        if (/delete\s+$/i.test(q.body.slice(Math.max(0, m.index! - 12), m.index!))) continue;
        checked += 1;
        const alias = m[2] && !SQL_WORDS.has(m[2].toLowerCase()) ? m[2] : null;
        // This occurrence's own rows: `<alias>.lifecycle`, or a bare `lifecycle` when the table has no alias.
        const ok = alias ? new RegExp(`\\b${alias}\\.lifecycle\\b`).test(q.body) : /\blifecycle\b/.test(q.body);
        const at = q.start + m.index!;
        if (ok || q.body.includes(MARKER) || leadIn(text, q.start).includes(MARKER) || leadIn(text, at).includes(MARKER)) continue;
        missing.push({ file: rel, line: lineOf(text, at), what: `SQL ${m[0].trim()}` });
      }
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
