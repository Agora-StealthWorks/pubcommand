/**
 * Copy cleaning for Promo Model v1: a port of `clean()` in the testbed's copymodel.py.
 *
 * It strips front matter, catalog header lines (`## File:` blocks and the metadata above
 * `### Full text`), source-note header bullets, HTML, image tags, wiki links and URLs. This
 * matters: header notes once leaked the product code into the copy and inflated a lead-only model
 * from +0.24 to +0.46. `leakTokens()` then checks the cleaned text for metadata the readers must
 * not see (promo code, file name, title words) and returns what it finds for the caller to strip.
 */
import { PY_SPACE, pySplit, py } from "./pyregex";

const FRONT = /^---\n([\s\S]*?)\n---\n([\s\S]*)/u;
const GURU = py(String.raw`(?m)^guru:\s*"?([^"\n]*)`, { global: false });
const FILE_HEADER = py(String.raw`(?m)^## File:.*$`, { global: false });
const SOURCE_HEADER = py(String.raw`(?m)^- \*\*Creative Code:\*\*.*$`, { global: false });
const LEADING_RULE = py(String.raw`^\s*---\s*`, { global: false });
const HTML = py(String.raw`<[^>]{0,400}>`);
const JUNK = py(String.raw`!\[[^\]]*\]\([^)]*\)|\[\[.*?\]\]|https?://\S+|\b(?:img|src|png|gif|jpg|style|width|height|span|class)\b`);
const FULL_TEXT = "### Full text";
const LSTRIP = new RegExp(`^[${PY_SPACE}]+`, "u");

export type CleanedCopy = { text: string; guru: string };

/** Split like Python `re.split` on a non-capturing pattern. */
function splitAll(text: string, re: RegExp): string[] {
  const g = new RegExp(re.source, `${re.flags.replace("g", "")}g`);
  const out: string[] = [];
  let last = 0;
  for (const m of text.matchAll(g)) {
    out.push(text.slice(last, m.index));
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

/** Python `clean()` from copymodel.py, applied to a note's raw text instead of a file path. */
export function cleanCopy(raw: string): CleanedCopy {
  let t = raw;
  const fm = FRONT.exec(t);
  const front = fm ? fm[1]! : "";
  if (fm) t = fm[2]!;
  const g = GURU.exec(front);
  if (t.includes(FULL_TEXT)) {
    // Catalog note: one or more files, each with a metadata block, then the copy. Keep the longest.
    const parts = splitAll(t, FILE_HEADER).slice(1);
    const bodies = parts.filter((p) => p.includes(FULL_TEXT)).map((p) => p.slice(p.indexOf(FULL_TEXT) + FULL_TEXT.length));
    if (bodies.length) {
      let best = bodies[0]!;
      for (const b of bodies) if (pySplit(b).length > pySplit(best).length) best = b;
      t = best;
    } else {
      t = t.slice(t.indexOf(FULL_TEXT) + FULL_TEXT.length);
    }
  } else {
    // Source-copy note: header bullets, a rule, then the copy.
    const cut = SOURCE_HEADER.exec(t);
    if (cut) t = t.slice(cut.index + cut[0].length);
    t = t.replace(LSTRIP, "").replace(LEADING_RULE, "");
  }
  t = t.replace(HTML, " ").replace(JUNK, "");
  return { text: t, guru: g ? g[1]! : "" };
}

const WORD = "\\p{L}\\p{N}_";
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const tokenRe = (token: string, flags: string) => new RegExp(`(?<![${WORD}])${escape(token)}(?![${WORD}])`, flags);

/**
 * Metadata tokens a reader must never see: the promo code (and its stem before `-N`), the file
 * name (with and without extension, and its longer parts) and the title's longer words.
 */
export function metadataTokens(meta: { promoCode?: string | null; fileName?: string | null; title?: string | null }): string[] {
  const out = new Set<string>();
  const add = (s: string | null | undefined) => {
    const v = s?.trim();
    if (v && v.length >= 3 && !/^\d+$/.test(v)) out.add(v);
  };
  if (meta.promoCode) {
    add(meta.promoCode);
    add(meta.promoCode.replace(/-\d+$/, ""));
  }
  if (meta.fileName) {
    const base = meta.fileName.split(/[\\/]/).pop()!;
    add(base);
    add(base.replace(/\.[A-Za-z0-9]{1,5}$/, ""));
    for (const part of base.replace(/\.[A-Za-z0-9]{1,5}$/, "").split(/[_\-. ]+/)) if (part.length >= 4) add(part);
  }
  if (meta.title) for (const word of meta.title.split(/[^\p{L}\p{N}]+/u)) if (word.length >= 5) add(word);
  return [...out];
}

/** The tokens (case-insensitive, whole-token) that occur in the text. Empty means no leak. */
export function leakTokens(text: string, tokens: readonly string[]): string[] {
  return tokens.filter((t) => t.trim().length > 0 && tokenRe(t.trim(), "iu").test(text));
}

/** Remove every occurrence of the given tokens (whole-token, case-insensitive). */
export function stripTokens(text: string, tokens: readonly string[]): string {
  let out = text;
  for (const t of tokens) if (t.trim()) out = out.replace(tokenRe(t.trim(), "giu"), " ");
  return out;
}
