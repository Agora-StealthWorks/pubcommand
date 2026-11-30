/**
 * Python `re` semantics for the patterns the promo model was built with.
 *
 * The book traits (traits.ts) and the copy cleaner (clean.ts) are line-by-line ports of
 * Python code. Python 3 regexes are Unicode-aware (`\w`, `\b`, `\d`, `\s`), and Python string
 * lengths count code points, while JavaScript's defaults are ASCII and UTF-16. `py()` translates a
 * Python pattern so it matches exactly what Python matched; the helpers below count the same way.
 */

const WORD = "\\p{L}\\p{N}_";
/** Characters Python's str.isspace() accepts (what `str.split()` and `\s` use). */
export const PY_SPACE =
  "\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const BOUNDARY = `(?:(?<=[${WORD}])(?![${WORD}])|(?<![${WORD}])(?=[${WORD}]))`;
const SYNTAX = new Set("^$\\.*+?()[]{}|/-".split(""));

/** Translate a Python regex source (with optional leading `(?m)`, `(?s)`) to a JavaScript RegExp. */
export function py(source: string, opts: { ignoreCase?: boolean; dotAll?: boolean; global?: boolean } = {}): RegExp {
  let src = source;
  let multiline = false;
  let dotAll = Boolean(opts.dotAll);
  for (;;) {
    if (src.startsWith("(?m)")) multiline = true;
    else if (src.startsWith("(?s)")) dotAll = true;
    else break;
    src = src.slice(4);
  }
  let out = "";
  let inClass = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (ch === "\\") {
      const next = src[++i]!;
      if (next === "b") out += inClass ? "\\x08" : BOUNDARY;
      else if (next === "w") out += inClass ? WORD : `[${WORD}]`;
      else if (next === "W" && !inClass) out += `[^${WORD}]`;
      else if (next === "d") out += "\\p{Nd}";
      else if (next === "s") out += inClass ? PY_SPACE : `[${PY_SPACE}]`;
      else if (next === "S" && !inClass) out += `[^${PY_SPACE}]`;
      else if (/[A-Za-z0-9]/.test(next) || (SYNTAX.has(next) && (inClass || next !== "-"))) out += `\\${next}`;
      else out += next; // Python allows escaping any punctuation; unicode-mode JS does not
      continue;
    }
    if (inClass) {
      if (ch === "]") inClass = false;
      out += ch;
      continue;
    }
    if (ch === "[") {
      inClass = true;
      out += ch;
      if (src[i + 1] === "^") out += src[++i];
      continue;
    }
    if (ch === "^") out += multiline ? "(?<![^\\n])" : "^";
    else if (ch === "$") out += multiline ? "(?![^\\n])" : "(?![^\\n]|\\n[\\s\\S])";
    else if (ch === "." ) out += dotAll ? "[\\s\\S]" : "[^\\n]";
    else out += ch;
  }
  return new RegExp(out, `${opts.global === false ? "" : "g"}u${opts.ignoreCase ? "i" : ""}`);
}

/** Python `len(s)`: code points, not UTF-16 units. */
export function cpLen(s: string): number {
  let n = s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        n--;
        i++;
      }
    }
  }
  return n;
}

/** Python `s[:n]` by code points. */
export function cpSlice(s: string, n: number): string {
  if (s.length <= n) return s;
  return Array.from(s).slice(0, n).join("");
}

const SPLIT = new RegExp(`[${PY_SPACE}]+`, "u");

/** Python `s.split()`. */
export function pySplit(s: string): string[] {
  return s.split(SPLIT).filter((w) => w.length > 0);
}

/** Python `len(re.findall(p, t))`. */
export function count(re: RegExp, text: string): number {
  re.lastIndex = 0;
  let n = 0;
  for (const _m of text.matchAll(re)) n++;
  return n;
}
