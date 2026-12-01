/**
 * "Latest results" on the Promo Model page: each model version's five-period test numbers, read from the version's
 * artifact (`validation` block) or its `promo_model_versions.metrics`, whatever shape they were written in. Pure.
 */

export type Cell = { all: number | null; fe: number | null; be: number | null };
export const VALIDATION_PARTS = ["final", "copy", "productAverage", "headToHead"] as const;
export type ValidationPart = (typeof VALIDATION_PARTS)[number];
export type Validation = { parts: Partial<Record<ValidationPart, Cell>>; n: number | null; cuts: number | null; source: string };

const ALIASES: Record<ValidationPart, string[]> = {
  final: ["final", "finalScore", "final_score", "model", "C"],
  copy: ["copy", "copyV3b", "copy_v3b", "copyScore", "copy_score", "A"],
  productAverage: ["productAverage", "product_average", "productAvg", "product_avg", "pa", "B"],
  headToHead: ["headToHead", "head_to_head", "h2h", "ph", "hc"],
};
const ALL = ["all", "mean", "overall", "r", "rho", "spearman", "value", "fiveCut", "five_cut", "fivePeriod", "five_period"];
const FE = ["fe", "frontEnd", "front_end", "frontend"];
const BE = ["be", "backEnd", "back_end", "backend"];
const NESTS = ["validation", "fivePeriod", "five_period", "fiveCut", "five_cut", "test", "backtest", "parts", "metrics"];

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const pick = (o: Record<string, unknown>, keys: string[]) => {
  for (const k of keys) if (k in o) return o[k];
  return undefined;
};

function cell(v: unknown, flat?: Record<string, unknown>, part?: string): Cell | null {
  if (num(v) !== null) {
    const c: Cell = { all: num(v), fe: null, be: null };
    if (flat && part) {
      for (const k of FE) c.fe ??= num(flat[`${part}_${k}`] ?? flat[`${part}${k[0]!.toUpperCase()}${k.slice(1)}`]);
      for (const k of BE) c.be ??= num(flat[`${part}_${k}`] ?? flat[`${part}${k[0]!.toUpperCase()}${k.slice(1)}`]);
    }
    return c;
  }
  if (v && typeof v === "object" && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    const all = num(pick(o, ALL)) ?? (o.mean && typeof o.mean === "object" ? num(pick(o.mean as Record<string, unknown>, ALL)) : null);
    const c: Cell = { all, fe: num(pick(o, FE)), be: num(pick(o, BE)) };
    // { mean: { all, fe, be } } or { all: { mean } }
    for (const k of ALL) {
      const inner = o[k];
      if (inner && typeof inner === "object") {
        const i = inner as Record<string, unknown>;
        c.all ??= num(pick(i, ALL));
        c.fe ??= num(pick(i, FE));
        c.be ??= num(pick(i, BE));
      }
    }
    return c.all === null && c.fe === null && c.be === null ? null : c;
  }
  return null;
}

/** Read five-period numbers out of whatever object holds them. Null when none are found. */
export function normalizeValidation(raw: unknown, source: string, depth = 0): Validation | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || depth > 3) return null;
  const o = raw as Record<string, unknown>;
  const parts: Partial<Record<ValidationPart, Cell>> = {};
  for (const part of VALIDATION_PARTS) {
    for (const alias of ALIASES[part]) {
      if (!(alias in o)) continue;
      const c = cell(o[alias], o, alias);
      if (c) {
        parts[part] = c;
        break;
      }
    }
  }
  if (Object.keys(parts).length) return { parts, n: num(o.n ?? o.nPromos ?? o.promos), cuts: num(o.cuts ?? o.nCuts ?? (Array.isArray(o.cutDates) ? o.cutDates.length : null)), source };
  for (const k of NESTS) {
    const inner = normalizeValidation(o[k], source, depth + 1);
    if (inner) return { ...inner, n: inner.n ?? num(o.n), cuts: inner.cuts ?? num(o.cuts) };
  }
  return null;
}

/**
 * v1's five-period numbers from the documents, for the parts v1's stored metrics lack. Final and front-end/back-end:
 * tools/promo-model/reader-compare/RESULTS.md Part 2 (production row, five cuts); copy score: reproduce.py COPY v3b;
 * product average: MODEL_SPEC.md section 1 (model B); head-to-head: not reported as a five-period number (within the
 * same product the judge correlates +0.32, MODEL_SPEC.md section 6).
 */
export const V1_DOC_VALIDATION: Validation = {
  parts: {
    final: { all: 0.618, fe: 0.56, be: 0.44 },
    copy: { all: 0.538, fe: 0.5, be: 0.42 },
    productAverage: { all: 0.479, fe: 0.42, be: 0.2 },
  },
  n: 158,
  cuts: 5,
  source: "docs/PROMO-MODEL.md and tools/promo-model/reader-compare/RESULTS.md (reproduce.py)",
};

/** Fill the parts a version's own numbers lack from a fallback, keeping track of where each came from. */
export function withFallback(own: Validation | null, fallback: Validation | null): (Validation & { filledFrom: string | null }) | null {
  if (!own && !fallback) return null;
  if (!own) return { ...fallback!, filledFrom: null };
  if (!fallback) return { ...own, filledFrom: null };
  const parts = { ...own.parts };
  let filled = false;
  for (const p of VALIDATION_PARTS) {
    const o = parts[p], f = fallback.parts[p];
    if (!f) continue;
    if (!o) {
      parts[p] = f;
      filled = true;
    } else if (o.fe === null || o.be === null) {
      parts[p] = { all: o.all ?? f.all, fe: o.fe ?? f.fe, be: o.be ?? f.be };
      filled = true;
    }
  }
  return { ...own, parts, n: own.n ?? fallback.n, cuts: own.cuts ?? fallback.cuts, filledFrom: filled ? fallback.source : null };
}
