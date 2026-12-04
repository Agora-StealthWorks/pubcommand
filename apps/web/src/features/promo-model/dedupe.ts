/**
 * One promo, one row (docs/PROMO-MODEL.md, "One promo, one row").
 *
 * `planDedupe()` reads promos (platform access: rows cross organizations) and builds a plan:
 *   a. fold_copy        console copies (copied_from_id) fold into their original;
 *   b. move / merge     console originals published by The Oxford Club or Monument Traders Alliance move into the
 *                       owner organization (oxford-group) onto the brand with the publisher's name, unless the owner
 *                       already has the same promo (same cleaned text; same file name with ≥ 0.9 text similarity; or
 *                       the same creative code with ≥ 0.6 text similarity): then they merge into the owner's row. A
 *                       shared creative code with different text is flagged, never merged;
 *   c. fold_duplicate   identical cleaned text inside one organization: the newer folds into the older (a promo with a
 *                       creative code, then the one with most analyses, wins);
 *   d. flag             near duplicates (same brand, text similarity 0.6+ or the same title) are never merged by code:
 *                       a promo_duplicate_flags row is written for a person;
 *   e. set_ownership    console promos of known market publishers become "external"; copies whose original is gone
 *                       (orphan_copy) and unknown publishers (unknown_publisher) stay "internal" and are listed for a
 *                       person; the owner's promos are "internal".
 * `applyDedupe(plan)` carries it out, one short transaction per line, audited (platform audit log, with every moved
 * row id) so every step can be reversed by hand, and idempotent (a line already done is skipped). Merged rows are
 * soft: merged_into_id points at the winner, deleted_at is set, and old links resolve through `resolveMergedPromo()`.
 */
import { createHash } from "node:crypto";
import { askJev } from "@pubcommand/ai";
import { NOT_DRAFT_PROMO, appendPlatformAudit, isDraftPromo, platformTx, rawPrisma, type Prisma } from "@pubcommand/db";
import { cleanForModel } from "./pipeline";
import { copyHash } from "./readers/run";

export const CONSOLE_SLUG = "pubcommand-console";
export const OWNER_SLUG = "oxford-group";
/** Text rules (hash, similarity) only compare promos with at least this much cleaned copy. */
const MIN_TEXT_CHARS = 1000;
const MIN_TEXT_WORDS = 150;
const SHINGLE = 5;
const SKETCH = 256;
export const NEAR_MIN = 0.6;
export const SAME_FILE_MIN = 0.9;
/** Words of each promo Jev reads (two promos stay well under its 60,000-character limit). */
const JEV_WORDS = 2500;
/** At most this many new flags are scored by Jev after an apply, each call with a timeout, within an overall budget. */
export const JEV_MAX_FLAGS = 50;
const JEV_BUDGET_MS = 90_000;
export const JEV_QUESTION = "Are these two the same promo creative (same lead and offer), not just similar?";

// ---------------------------------------------------------------------------------------------------------
// Publishers

/** Lower case, letters and digits only, no leading "the". */
export function normalizePublisher(name: string | null | undefined): string {
  return (name ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^the\s+/, "")
    .replace(/\s+/g, " ");
}

/** The owner organization's publishers: alias → the canonical name (matched against its brands the same way). */
const OWNER_ALIASES: Record<string, string> = {
  "oxford club": "oxford club",
  "monument traders alliance": "monument traders alliance",
  mta: "monument traders alliance",
};
/** The owner publisher a name stands for (canonical), or null. */
export function ownerPublisher(name: string | null | undefined): string | null {
  return OWNER_ALIASES[normalizePublisher(name)] ?? null;
}

/** Known market publishers: their console promos are external. Anything else is left for a person (unknown_publisher). */
const MARKET_PUBLISHERS = new Set(
  [
    "Paradigm Press", "Paradigm",
    "Banyan Hill", "Banyan Hill Publishing",
    "Legacy Research", "Legacy Research Group", "Legacy",
    "Stansberry Research", "Stansberry",
    "Brownstone Research", "Brownstone",
    "InvestorPlace", "Investor Place",
    "Money Map Press", "Money Map",
    "Behind The Markets",
    "Altimetry",
    "TRADEMONSTER.ai", "TradeMonster", "Trade Monster",
    "TrendLabs", "Trend Labs",
    "Porter & Co.", "Porter and Co", "Porter & Company", "Porter",
    "Manward Press", "Manward",
    "Stocks To Trade", "StocksToTrade",
    "Chaikin Analytics", "Chaiken Analytics", "Chaikin", "Chaiken",
  ].map(normalizePublisher),
);
export const isMarketPublisher = (name: string | null | undefined) => MARKET_PUBLISHERS.has(normalizePublisher(name));

/** A creative code worth matching on: 5+ letters and digits with both in it (never a 3-letter pub code, TBD or NONE). */
export function isCreativeCodeKey(key: string): boolean {
  // Placeholders only ("TBD123", "NA1", "TEST01"): a real code that merely starts with those letters ("NAJMONSTER251",
  // "TESLA1") is a creative code.
  return key.length >= 5 && /[A-Z]/.test(key) && /\d/.test(key) && !/^(TBD|NONE|NA|TEST)\d*$/.test(key);
}

// ---------------------------------------------------------------------------------------------------------
// Text helpers

export type DedupeAction = "fold_copy" | "merge" | "move" | "fold_duplicate" | "flag" | "set_ownership" | "unknown_publisher" | "orphan_copy" | "no_brand";
export type Place = { orgId: string; org: string; brandId: string; brand: string };
export type PlanLine = {
  action: DedupeAction;
  promoId: string;
  title: string;
  from: Place;
  to: Place | null;
  winnerId: string | null;
  rule: string;
  /** flag: the other promo of the pair. */
  otherId?: string;
  /** flag: Jev's probability that the pair is one creative, else the text similarity. */
  score?: number | null;
  /** set_ownership: the new value. */
  ownership?: string;
  /** merge: the loser's promo code, copied onto a winner that has none. */
  promoCode?: string | null;
};
export type DedupePlan = { createdAt: string; consoleOrgId: string | null; ownerOrgId: string | null; counts: Record<string, number>; lines: PlanLine[]; hash: string };

/** The cleaned copy used for identity (no metadata stripping: two rows of one promo can have different titles). */
export function dedupeText(sourceText: string): string {
  return cleanForModel(sourceText ?? "", {});
}

/** Enough copy for a text rule: ~150 words and 1,000 characters. */
export const enoughText = (cleaned: string) => cleaned.length >= MIN_TEXT_CHARS && cleaned.split(/\s+/).filter(Boolean).length >= MIN_TEXT_WORDS;

/** sha256 of the cleaned copy, or null when there is too little text to compare. */
export function textHash(cleaned: string): string | null {
  return enoughText(cleaned) ? copyHash(cleaned.toLowerCase()) : null;
}

function fnv(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** 5-word shingles of the cleaned text (lower case, letters and digits), as 32-bit hashes. */
export function shingles(cleaned: string): Set<number> {
  const words = cleaned.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
  const out = new Set<number>();
  if (words.length < SHINGLE) {
    if (words.length) out.add(fnv(words.join(" ")));
    return out;
  }
  for (let i = 0; i + SHINGLE <= words.length; i += 1) out.add(fnv(words.slice(i, i + SHINGLE).join(" ")));
  return out;
}

/** Exact Jaccard similarity of two shingle sets. */
export function jaccard(a: Set<number>, b: Set<number>): number {
  if (!a.size && !b.size) return 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let both = 0;
  for (const x of small) if (large.has(x)) both += 1;
  return both / (a.size + b.size - both);
}

export function sketchOf(set: Set<number>): number[] {
  return [...set].sort((x, y) => x - y).slice(0, SKETCH);
}

/** Bottom-k estimate of the Jaccard similarity (a cheap pre-filter before the exact one). */
export function sketchJaccard(a: number[], b: number[]): number {
  if (!a.length || !b.length) return 0;
  const sa = new Set(a);
  const sb = new Set(b);
  const union = [...new Set([...a, ...b])].sort((x, y) => x - y).slice(0, SKETCH);
  let both = 0;
  for (const x of union) if (sa.has(x) && sb.has(x)) both += 1;
  return both / union.length;
}

/** A title for comparing: no extension, no "- Copy", letters and digits only. */
export function normalizeTitle(title: string | null | undefined): string {
  return (title ?? "")
    .toLowerCase()
    .replace(/\.(docx?|pdf|txt|md|pptx?)$/i, "")
    .replace(/\s*[-–(]?\s*copy\s*(\(\d+\))?\)?\s*$/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const normalizeFilename = (name: string | null | undefined) => (name ?? "").trim().toLowerCase();

/** The plan's identity: every line without the volatile parts (scores, titles). */
export function planHash(lines: readonly PlanLine[]): string {
  const canonical = lines.map((l) => [l.action, l.promoId, l.winnerId ?? "", l.to?.orgId ?? "", l.to?.brandId ?? "", l.rule, l.otherId ?? "", l.ownership ?? ""].join("|"));
  return createHash("sha256").update(canonical.join("\n")).digest("hex");
}

function firstWords(text: string, n: number): string {
  return text.split(/\s+/).filter(Boolean).slice(0, n).join(" ");
}

/** A platform transaction (row-level security bypassed) with room for a promo's children. */
function bypassTx<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return rawPrisma().$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
      return fn(tx);
    },
    { timeout: 60_000, maxWait: 15_000 },
  );
}

// ---------------------------------------------------------------------------------------------------------
// Planning

type Row = {
  id: string;
  /** It has a promo project: it may win a fold but is never folded, moved or merged away (refuseProjectPromo). */
  hasProject: boolean;
  organizationId: string;
  brandId: string;
  title: string;
  filename: string | null;
  publisher: string | null;
  promoCode: string | null;
  copiedFromId: string | null;
  ownership: string;
  createdAt: Date;
  analyses: number;
  creativeKeys: string[];
  cleaned: string;
  hash: string | null;
  set: Set<number> | null;
  sketch: number[];
};

/** Asks Jev whether two promos are one creative: the yes-probability, or null when Jev is off or fails. */
export type SameCreativeJudge = (left: string, right: string) => Promise<number | null>;

export const jevSameCreative: SameCreativeJudge = async (left, right) => {
  const state = `PROMO A:\n${firstWords(left, JEV_WORDS)}\n\nPROMO B:\n${firstWords(right, JEV_WORDS)}`;
  const result = await askJev(state, { same: { type: "noul", instructions: JEV_QUESTION } }, { timeoutMs: 8000 });
  const answer = result?.answers.same;
  return answer && answer.type === "noul" ? answer.noul : null;
};

export type PlanOptions = {
  consoleSlug?: string;
  ownerSlug?: string;
  /** Only these organizations (ids) are planned. */
  organizationIds?: string[];
  /** Only the console workspace and the owner organization (customer organizations untouched). */
  consoleAndOwnerOnly?: boolean;
  /** Scores flags while planning (tests). Default none: flags are scored after apply (`scoreNewFlags`). */
  judge?: SameCreativeJudge | null;
};

/** Read-only: what would change. */
export async function planDedupe(options: PlanOptions = {}): Promise<DedupePlan> {
  const consoleSlug = options.consoleSlug ?? CONSOLE_SLUG;
  const ownerSlug = options.ownerSlug ?? OWNER_SLUG;
  const judge = options.judge ?? null;

  const data = await bypassTx(async (tx) => {
    const orgs = await tx.organization.findMany({ select: { id: true, slug: true } });
    let scopeIds = options.organizationIds ?? null;
    if (options.consoleAndOwnerOnly) {
      const pair = orgs.filter((o) => o.slug === consoleSlug || o.slug === ownerSlug).map((o) => o.id);
      scopeIds = scopeIds ? scopeIds.filter((id) => pair.includes(id)) : pair;
    }
    const promos = await tx.promo.findMany({
      // Drafts are never deduped. A live promo with a project is planned, but only ever as a winner.
      where: { ...NOT_DRAFT_PROMO, deletedAt: null, mergedIntoId: null, ...(scopeIds ? { organizationId: { in: scopeIds } } : {}) },
      select: { project: { select: { id: true } }, id: true, organizationId: true, brandId: true, title: true, filename: true, publisher: true, promoCode: true, copiedFromId: true, ownership: true, createdAt: true, sourceText: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    // Originals of copies outside the planned organizations.
    const have = new Set(promos.map((p) => p.id));
    const missing = [...new Set(promos.flatMap((p) => (p.copiedFromId && !have.has(p.copiedFromId) ? [p.copiedFromId] : [])))];
    const originals = missing.length
      ? await tx.promo.findMany({ where: { ...NOT_DRAFT_PROMO, id: { in: missing } }, select: { id: true, organizationId: true, brandId: true, deletedAt: true, mergedIntoId: true } })
      : [];
    const ids = promos.map((p) => p.id);
    const analyses = await tx.promoAnalysis.groupBy({ by: ["promoId"], where: { promoId: { in: ids } }, _count: { _all: true } });
    const codes = await tx.promoCode.findMany({ where: { promoId: { in: ids }, kind: "creative" }, select: { promoId: true, codeKey: true } });
    const brands = await tx.brand.findMany({ select: { id: true, organizationId: true, name: true } });
    const flags = await tx.promoDuplicateFlag.findMany({ select: { leftPromoId: true, rightPromoId: true } });
    return { orgs, promos, originals, analyses, codes, brands, flags };
  });

  const orgSlug = new Map(data.orgs.map((o) => [o.id, o.slug]));
  const consoleOrgId = data.orgs.find((o) => o.slug === consoleSlug)?.id ?? null;
  const ownerOrgId = data.orgs.find((o) => o.slug === ownerSlug)?.id ?? null;
  const brandName = new Map(data.brands.map((b) => [b.id, b.name]));
  const analysisCount = new Map(data.analyses.map((a) => [a.promoId, a._count._all]));
  const creative = new Map<string, string[]>();
  // Only promo_codes creative codes with a real creative-code shape (never the free-text promo code field).
  for (const c of data.codes) if (isCreativeCodeKey(c.codeKey)) creative.set(c.promoId, [...(creative.get(c.promoId) ?? []), c.codeKey]);

  const rows: Row[] = data.promos.map((p) => {
    const cleaned = dedupeText(p.sourceText);
    const hash = textHash(cleaned);
    const set = hash ? shingles(cleaned) : null;
    return {
      id: p.id, hasProject: Boolean(p.project), organizationId: p.organizationId, brandId: p.brandId, title: p.title, filename: p.filename, publisher: p.publisher, promoCode: p.promoCode,
      copiedFromId: p.copiedFromId, ownership: p.ownership, createdAt: p.createdAt, analyses: analysisCount.get(p.id) ?? 0, creativeKeys: creative.get(p.id) ?? [], cleaned, hash, set,
      sketch: set ? sketchOf(set) : [],
    };
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const outside = new Map(data.originals.map((o) => [o.id, o]));

  // Where each live promo is after the planned lines; losers leave the pool.
  const at = new Map(rows.map((r) => [r.id, { orgId: r.organizationId, brandId: r.brandId }]));
  const gone = new Map<string, string>();
  const lines: PlanLine[] = [];
  const pendingFlags: { left: Row; right: Row; rule: string; score: number | null }[] = [];
  const place = (orgId: string, brandId: string): Place => ({ orgId, org: orgSlug.get(orgId) ?? orgId, brandId, brand: brandName.get(brandId) ?? "" });
  const placeOf = (r: Row) => place(r.organizationId, r.brandId);
  const placeNow = (id: string) => {
    const a = at.get(id)!;
    return place(a.orgId, a.brandId);
  };
  const better = (a: Row, b: Row) => {
    // The winner: a creative code, then more analyses, then the older row.
    const ca = a.creativeKeys.length ? 1 : 0;
    const cb = b.creativeKeys.length ? 1 : 0;
    if (ca !== cb) return ca > cb ? a : b;
    if (a.analyses !== b.analyses) return a.analyses > b.analyses ? a : b;
    return a.createdAt.getTime() <= b.createdAt.getTime() ? a : b;
  };

  // a. Copies fold into their (live) original; a copy whose original is gone is an orphan and stays.
  const orphans = new Set<string>();
  for (const r of rows) {
    // A promo with a project is never folded away (it stays where it is, even as a copy).
    if (!r.copiedFromId || r.hasProject) continue;
    const inScope = byId.get(r.copiedFromId);
    const other = outside.get(r.copiedFromId);
    let winnerId: string | null = null;
    let winnerPlace: Place | null = null;
    if (inScope) [winnerId, winnerPlace] = [inScope.id, placeOf(inScope)];
    else if (other && !other.deletedAt && !other.mergedIntoId) [winnerId, winnerPlace] = [other.id, place(other.organizationId, other.brandId)];
    else if (other?.mergedIntoId) {
      // The original was itself merged: the copy follows to the survivor.
      winnerId = other.mergedIntoId;
      const survivor = byId.get(winnerId) ?? null;
      winnerPlace = survivor ? placeOf(survivor) : place(other.organizationId, other.brandId);
    }
    if (!winnerId) {
      orphans.add(r.id);
      continue;
    }
    lines.push({ action: "fold_copy", promoId: r.id, title: r.title, from: placeOf(r), to: winnerPlace, winnerId, rule: "copied_from" });
    gone.set(r.id, winnerId);
  }

  // b. The owner's promos in the console move to (or merge into) the owner organization.
  const moved = new Set<string>();
  if (consoleOrgId && ownerOrgId) {
    const ownerBrands = data.brands.filter((b) => b.organizationId === ownerOrgId);
    const brandFor = (publisher: string) => {
      const want = ownerPublisher(publisher);
      return ownerBrands.find((b) => ownerPublisher(b.name) === want) ?? null;
    };
    const ownerRows = rows.filter((r) => r.organizationId === ownerOrgId && !gone.has(r.id));
    for (const r of rows) {
      if (r.organizationId !== consoleOrgId || gone.has(r.id) || orphans.has(r.id) || r.hasProject) continue;
      if (!ownerPublisher(r.publisher)) continue;
      // Same promo already in the owner organization?
      let match: { row: Row; rule: string; rank: number } | null = null;
      const codeOnly: { row: Row; similarity: number }[] = [];
      for (const o of ownerRows) {
        let rule: string | null = null;
        let rank = 0;
        const similarity = r.set && o.set ? jaccard(r.set, o.set) : null;
        const sameCode = r.creativeKeys.some((k) => o.creativeKeys.includes(k));
        if (r.hash && r.hash === o.hash) [rule, rank] = ["same_text", 3];
        else if (r.filename && normalizeFilename(r.filename) === normalizeFilename(o.filename) && similarity != null && similarity >= SAME_FILE_MIN) [rule, rank] = ["same_file_text", 2];
        else if (sameCode && (similarity == null || similarity >= NEAR_MIN)) [rule, rank] = ["same_code", 1];
        else if (sameCode) codeOnly.push({ row: o, similarity: similarity! });
        if (!rule) continue;
        if (!match || rank > match.rank || (rank === match.rank && better(o, match.row) === o)) match = { row: o, rule, rank };
      }
      if (match) {
        lines.push({ action: "merge", promoId: r.id, title: r.title, from: placeOf(r), to: placeOf(match.row), winnerId: match.row.id, rule: match.rule, promoCode: r.promoCode });
        gone.set(r.id, match.row.id);
        continue;
      }
      const brand = brandFor(r.publisher!);
      if (!brand) {
        lines.push({ action: "no_brand", promoId: r.id, title: r.title, from: placeOf(r), to: null, winnerId: null, rule: `no brand for "${r.publisher!.trim()}" in ${ownerSlug}` });
        continue;
      }
      lines.push({ action: "move", promoId: r.id, title: r.title, from: placeOf(r), to: place(ownerOrgId, brand.id), winnerId: null, rule: "owner_publisher" });
      at.set(r.id, { orgId: ownerOrgId, brandId: brand.id });
      moved.add(r.id);
      // Same creative code, different copy: a person decides (it is not merged).
      for (const c of codeOnly) {
        const [left, right] = r.id < c.row.id ? [r, c.row] : [c.row, r];
        pendingFlags.push({ left, right, rule: "same_code", score: Math.round(c.similarity * 1000) / 1000 });
      }
    }
  }

  // c. Exact duplicates inside one organization.
  const live = () => rows.filter((r) => !gone.has(r.id));
  const groups = new Map<string, Row[]>();
  for (const r of live()) {
    if (!r.hash) continue;
    const key = `${at.get(r.id)!.orgId}|${r.hash}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    // A promo with a project wins (it can never be the one folded away); other project promos stay as they are.
    const winner = group.find((r) => r.hasProject) ?? group.reduce((w, r) => better(w, r));
    for (const r of group) {
      if (r === winner || r.hasProject) continue;
      lines.push({ action: "fold_duplicate", promoId: r.id, title: r.title, from: placeNow(r.id), to: placeNow(winner.id), winnerId: winner.id, rule: "same_text" });
      gone.set(r.id, winner.id);
    }
  }

  // Merge chains: every line points at the final winner.
  const finalOf = (id: string) => {
    let cur = id;
    for (let i = 0; i < 20 && gone.has(cur); i += 1) cur = gone.get(cur)!;
    return cur;
  };
  for (const line of lines) {
    if (!line.winnerId) continue;
    const w = finalOf(line.winnerId);
    if (w !== line.winnerId) {
      line.winnerId = w;
      line.to = byId.has(w) ? placeNow(w) : line.to;
    }
  }

  // d. Possible duplicates: flagged for a person, never merged here.
  // Every pair that already has a flag (open or reviewed, either order) is never flagged again: a person's
  // "not a duplicate" or "version" decision stands.
  const flagged = new Set(data.flags.flatMap((f) => [`${f.leftPromoId}|${f.rightPromoId}`, `${f.rightPromoId}|${f.leftPromoId}`]));
  const byBrand = new Map<string, Row[]>();
  for (const r of live()) {
    const a = at.get(r.id)!;
    const key = `${a.orgId}|${a.brandId}`;
    byBrand.set(key, [...(byBrand.get(key) ?? []), r]);
  }
  for (const group of byBrand.values()) {
    for (let i = 0; i < group.length; i += 1) {
      for (let j = i + 1; j < group.length; j += 1) {
        const [left, right] = group[i]!.id < group[j]!.id ? [group[i]!, group[j]!] : [group[j]!, group[i]!];
        let rule: string | null = null;
        let similarity: number | null = null;
        if (left.set && right.set && sketchJaccard(left.sketch, right.sketch) >= NEAR_MIN - 0.15) {
          similarity = jaccard(left.set, right.set);
          if (similarity >= NEAR_MIN) rule = "near_text";
        }
        const t = normalizeTitle(left.title);
        if (!rule && t.length >= 3 && t === normalizeTitle(right.title)) rule = "same_title";
        if (rule) pendingFlags.push({ left, right, rule, score: similarity == null ? null : Math.round(similarity * 1000) / 1000 });
      }
    }
  }
  for (const f of pendingFlags) {
    const key = `${f.left.id}|${f.right.id}`;
    if (flagged.has(key) || gone.has(f.left.id) || gone.has(f.right.id)) continue;
    flagged.add(key);
    let score = f.score;
    if (judge && f.left.hash && f.right.hash) {
      const p = await judge(f.left.cleaned, f.right.cleaned).catch(() => null);
      if (p != null) score = Math.round(p * 1000) / 1000;
    }
    lines.push({ action: "flag", promoId: f.left.id, otherId: f.right.id, title: `${f.left.title} ↔ ${f.right.title}`, from: placeNow(f.left.id), to: placeNow(f.right.id), winnerId: null, rule: f.rule, score });
  }

  // e. Ownership: known market promos in the console are external; the owner's promos are internal.
  for (const r of live()) {
    const a = at.get(r.id)!;
    if (consoleOrgId && a.orgId === consoleOrgId) {
      if (orphans.has(r.id)) {
        lines.push({ action: "orphan_copy", promoId: r.id, title: r.title, from: placeOf(r), to: null, winnerId: null, rule: "copy whose original is gone: left internal in the console" });
        continue;
      }
      if (ownerPublisher(r.publisher)) continue; // no_brand: waits for the brand
      if (!isMarketPublisher(r.publisher)) {
        const what = normalizePublisher(r.publisher) ? `publisher "${r.publisher!.trim()}" is not a known market publisher` : "blank publisher";
        lines.push({ action: "unknown_publisher", promoId: r.id, title: r.title, from: placeOf(r), to: null, winnerId: null, rule: `${what}: left internal in the console` });
        continue;
      }
      if (r.ownership !== "external") lines.push({ action: "set_ownership", promoId: r.id, title: r.title, from: placeOf(r), to: null, winnerId: null, rule: "market_publisher", ownership: "external" });
    } else if (ownerOrgId && a.orgId === ownerOrgId && !moved.has(r.id) && r.ownership !== "internal") {
      lines.push({ action: "set_ownership", promoId: r.id, title: r.title, from: placeOf(r), to: null, winnerId: null, rule: "owner_organization", ownership: "internal" });
    }
  }

  const counts: Record<string, number> = {};
  for (const line of lines) counts[line.action] = (counts[line.action] ?? 0) + 1;
  return { createdAt: new Date().toISOString(), consoleOrgId, ownerOrgId, counts, lines, hash: planHash(lines) };
}

// ---------------------------------------------------------------------------------------------------------
// Applying

export type ApplyResult = {
  done: Record<string, number>;
  skipped: number;
  failed: number;
  errors: string[];
  moved: { analyses: number; files: number; versions: number; codes: number };
  /** Rows (per table) that followed a moved or merged promo. */
  movedRows: Record<string, number>;
  /** Rows that kept their organization id: immutable platform rows (readings, predictions) and, on a move, the organization's own activity records. */
  linksKept: number;
  /** Rows that could not follow and stayed behind (with why). */
  conflicts: string[];
  /** Flags written by this run (scored by Jev afterwards when asked). */
  flagIds: string[];
  /** Master Brain notes of moved or merged promos (not changed here; a follow-up). */
  brainNotesToFollowUp: number;
};

/** What one fold or move changed, for the audit entry (enough to reverse it by hand). */
type Change = {
  movedIds: { analyses: string[]; files: string[]; versions: string[]; codes: string[]; other: Record<string, string[]> };
  versionMap?: Record<string, { from: number; to: number; promoId: string }>;
  renamedFiles?: Record<string, { from: string; to: string }>;
  promoCodeSet?: { promoId: string; value: string } | null;
  previousOwnership?: string;
  winnerId?: string;
};
const emptyChange = (): Change => ({ movedIds: { analyses: [], files: [], versions: [], codes: [], other: {} } });

/** The four tables a promo cannot be without: any failure there rolls the whole promo back. */
const CORE_TABLES = new Set(["promo_analyses", "promo_files", "promo_versions", "promo_codes"]);
/** Immutable platform rows: they keep their organization and promo id. */
const IMMUTABLE_TABLES = new Set(["promo_readings", "promo_predictions"]);
/** The organization's own activity: kept where it is when a promo moves (a merge repoints it). */
const activityTable = (name: string) => name === "ispy_analyzer_sends" || name.startsWith("calendar_");
const SAFE = /^[a-z_][a-z0-9_]*$/;
/**
 * Tables a fold or move never repoints. A promo project is one-to-one with its promo and owns child rows (people,
 * drafts, platforms) and an organization's stage, so moving its promo_id or organization would break or split it.
 */
const NOT_REPOINTED = new Set(["promo_projects"]);

/** Said when a fold or move meets a draft promo or a promo with a promo project. */
export const PROJECT_PROMO_REFUSAL = "That promo belongs to a promo project (or is still a draft), so it cannot be merged or moved here. Change it from its promo project.";

/**
 * A fold or move never takes away or moves a draft promo or a promo with a promo project: the project is one-to-one
 * with its promo and owns its people, drafts and platform (NOT_REPOINTED), so folding or moving the promo would orphan
 * or split it. Checked on the loser of a fold and on a moved promo; a live promo with a project may win a fold (a
 * draft never does).
 */
function refuseProjectPromo(promo: { lifecycle: string; project: { id: string } | null }): void {
  if (isDraftPromo(promo) || promo.project) throw new Error(PROJECT_PROMO_REFUSAL);
}

type TableInfo = { table: string; brand: boolean };

async function promoTables(): Promise<TableInfo[]> {
  const rows = await platformTx((tx) =>
    tx.$queryRaw<{ table_name: string; columns: string[] }[]>`
      SELECT table_name, array_agg(column_name::text) AS columns
      FROM information_schema.columns
      WHERE table_schema = current_schema() AND column_name IN ('promo_id', 'organization_id', 'brand_id')
      GROUP BY table_name`,
  );
  return rows
    .filter(
      (r) =>
        r.columns.includes("promo_id") &&
        r.columns.includes("organization_id") &&
        SAFE.test(r.table_name) &&
        r.table_name !== "promos" &&
        !NOT_REPOINTED.has(r.table_name),
    )
    .map((r) => ({ table: r.table_name, brand: r.columns.includes("brand_id") }))
    .sort((a, b) => a.table.localeCompare(b.table));
}

async function tableExists(tx: Prisma.TransactionClient, table: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = ${table}`;
  return (rows[0]?.n ?? 0) > 0;
}

async function countRefs(tx: Prisma.TransactionClient, table: string, promoId: string): Promise<number> {
  const rows = await tx.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "${table}" WHERE promo_id = $1::uuid`, promoId);
  return rows[0]?.n ?? 0;
}

/**
 * Repoint the rows of one non-core table from `fromPromoId` to the target promo / organization / brand. A row the
 * target cannot take (a unique key) stays behind and is reported. Returns the moved ids.
 */
async function repointRows(tx: Prisma.TransactionClient, info: TableInfo, fromPromoId: string, to: { promoId: string; orgId: string; brandId: string }, result: ApplyResult): Promise<string[]> {
  const { table, brand } = info;
  // Placeholders are numbered by use: Postgres refuses a parameter the statement never references.
  const params: string[] = [];
  const arg = (value: string) => {
    params.push(value);
    return `$${params.length}::uuid`;
  };
  const sets = [`organization_id = ${arg(to.orgId)}`, ...(brand ? [`brand_id = ${arg(to.brandId)}`] : []), `promo_id = ${arg(to.promoId)}`].join(", ");
  let guard = "";
  if (table === "promo_performance") guard = ` AND NOT EXISTS (SELECT 1 FROM promo_performance p2 WHERE p2.brand_id = ${arg(to.brandId)} AND p2.code_key = "${table}".code_key AND p2.id <> "${table}".id)`;
  if (table === "calendar_promo_tracks") guard = ` AND NOT EXISTS (SELECT 1 FROM calendar_promo_tracks t2 WHERE t2.promo_id = ${arg(to.promoId)} AND t2.id <> "${table}".id)`;
  const where = `promo_id = ${arg(fromPromoId)}`;
  const moved = await tx.$queryRawUnsafe<{ id: string }[]>(`UPDATE "${table}" SET ${sets} WHERE ${where}${guard} RETURNING id::text AS id`, ...params);
  if (moved.length) result.movedRows[table] = (result.movedRows[table] ?? 0) + moved.length;
  const left = fromPromoId === to.promoId ? await tx.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "${table}" WHERE promo_id = $1::uuid AND organization_id <> $2::uuid`, fromPromoId, to.orgId) : await tx.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "${table}" WHERE promo_id = $1::uuid`, fromPromoId);
  if (left[0]?.n) result.conflicts.push(`${fromPromoId}: ${left[0].n} ${table} row(s) stayed behind (the target already has that ${table === "promo_performance" ? "code" : "row"})`);
  if (table === "promo_packages" && moved.length) {
    // A package's components and their versions follow the package.
    const ids = moved.map((m) => m.id);
    if (await tableExists(tx, "promo_package_components")) {
      const c = await tx.$executeRawUnsafe(`UPDATE promo_package_components SET organization_id = $1::uuid WHERE package_id = ANY($2::uuid[])`, to.orgId, ids);
      if (c) result.movedRows.promo_package_components = (result.movedRows.promo_package_components ?? 0) + c;
    }
    if (await tableExists(tx, "promo_package_component_versions")) {
      const v = await tx.$executeRawUnsafe(
        `UPDATE promo_package_component_versions SET organization_id = $1::uuid WHERE component_id IN (SELECT id FROM promo_package_components WHERE package_id = ANY($2::uuid[]))`,
        to.orgId,
        ids,
      );
      if (v) result.movedRows.promo_package_component_versions = (result.movedRows.promo_package_component_versions ?? 0) + v;
    }
  }
  return moved.map((m) => m.id);
}

/** "name.pdf" → "name (2).pdf" (the first free number). */
function freeName(name: string, taken: Set<string>): string {
  const dot = name.lastIndexOf(".");
  const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  for (let i = 2; i < 1000; i += 1) {
    const next = `${base} (${i})${ext}`;
    if (!taken.has(next.toLowerCase())) return next;
  }
  return `${base} (${Date.now()})${ext}`;
}

/** Fold `loserId` into `winnerId`: children the winner lacks move over, the loser is soft-deleted with merged_into_id. */
async function foldInto(tx: Prisma.TransactionClient, loserId: string, winnerId: string, promoCode: string | null | undefined, tables: TableInfo[], result: ApplyResult): Promise<Change | null> {
  // draft-promos: selects lifecycle and project; refuseProjectPromo refuses a draft or project loser.
  const loser = await tx.promo.findUnique({ where: { id: loserId }, select: { id: true, mergedIntoId: true, promoCode: true, organizationId: true, lifecycle: true, project: { select: { id: true } } } });
  if (!loser || loser.mergedIntoId) return null;
  refuseProjectPromo(loser);
  const pick = { id: true, organizationId: true, brandId: true, promoCode: true, deletedAt: true, mergedIntoId: true, lifecycle: true } as const;
  // draft-promos: `pick` selects lifecycle; a draft winner is refused below (a live winner with a project is fine).
  let winner = await tx.promo.findUnique({ where: { id: winnerId }, select: pick });
  for (let i = 0; i < 10 && winner?.mergedIntoId; i += 1) winner = await tx.promo.findUnique({ where: { id: winner.mergedIntoId }, select: pick });
  if (!winner || winner.deletedAt) throw new Error(`winner ${winnerId} is gone`);
  if (isDraftPromo(winner)) throw new Error(PROJECT_PROMO_REFUSAL);
  if (winner.id === loser.id) return null;
  const w = winner;
  const change: Change = { ...emptyChange(), winnerId: w.id, versionMap: {}, renamedFiles: {}, promoCodeSet: null };

  // Analyses the winner lacks (a copy's analyses are the original's: same time and model) go first in its history.
  const [mine, theirs] = await Promise.all([
    tx.promoAnalysis.findMany({ where: { promoId: loser.id }, orderBy: { version: "asc" }, select: { id: true, createdAt: true, model: true, version: true } }),
    tx.promoAnalysis.findMany({ where: { promoId: w.id }, orderBy: { version: "asc" }, select: { id: true, createdAt: true, model: true, version: true } }),
  ]);
  const seen = new Set(theirs.map((a) => `${a.createdAt.getTime()}|${a.model}`));
  const take = mine.filter((a) => !seen.has(`${a.createdAt.getTime()}|${a.model}`));
  if (take.length) {
    const m = take.length;
    for (const a of theirs) change.versionMap![a.id] = { from: a.version, to: a.version + m, promoId: w.id };
    await tx.$executeRaw`UPDATE promo_analyses SET version = -(version + ${m}) WHERE promo_id = ${w.id}::uuid AND version > 0`;
    for (const [i, a] of take.entries()) {
      await tx.$executeRaw`UPDATE promo_analyses SET promo_id = ${w.id}::uuid, organization_id = ${w.organizationId}::uuid, version = ${-(i + 1)} WHERE id = ${a.id}::uuid`;
      change.versionMap![a.id] = { from: a.version, to: i + 1, promoId: loser.id };
      change.movedIds.analyses.push(a.id);
    }
    await tx.$executeRaw`UPDATE promo_analyses SET version = -version WHERE promo_id = ${w.id}::uuid AND version < 0`;
    result.moved.analyses += m;
  }

  // Files whose content the winner lacks; a different file with a name the winner already has is renamed.
  const files = await tx.$queryRaw<{ id: string; promo_id: string; filename: string; sha: string }[]>`
    SELECT id::text, promo_id::text, filename,
           CASE WHEN length(data) = 0 AND storage_key IS NOT NULL THEN 'key:' || storage_key ELSE encode(sha256(data), 'hex') || ':' || length(data) END AS sha
    FROM promo_files WHERE promo_id IN (${loser.id}::uuid, ${w.id}::uuid)`;
  const winnerFiles = files.filter((f) => f.promo_id === w.id);
  const shas = new Set(winnerFiles.map((f) => f.sha));
  const names = new Set(winnerFiles.map((f) => f.filename.toLowerCase()));
  for (const f of files) {
    if (f.promo_id !== loser.id) continue;
    if (shas.has(f.sha)) {
      result.conflicts.push(`${loser.id}: file "${f.filename}" stayed on the merged promo (the winner has the same file)`);
      continue;
    }
    const filename = names.has(f.filename.toLowerCase()) ? freeName(f.filename, names) : f.filename;
    if (filename !== f.filename) change.renamedFiles![f.id] = { from: f.filename, to: filename };
    await tx.$executeRaw`UPDATE promo_files SET promo_id = ${w.id}::uuid, organization_id = ${w.organizationId}::uuid, filename = ${filename} WHERE id = ${f.id}::uuid`;
    shas.add(f.sha);
    names.add(filename.toLowerCase());
    change.movedIds.files.push(f.id);
    result.moved.files += 1;
  }

  // Versions of the copy the winner lacks (by copy hash). The winner keeps its primary.
  const [lv, wv] = await Promise.all([
    tx.promoVersion.findMany({ where: { promoId: loser.id }, select: { id: true, copyHash: true, isPrimary: true } }),
    tx.promoVersion.findMany({ where: { promoId: w.id }, select: { copyHash: true, isPrimary: true } }),
  ]);
  const hashes = new Set(wv.map((v) => v.copyHash));
  let hasPrimary = wv.some((v) => v.isPrimary);
  for (const v of lv) {
    if (hashes.has(v.copyHash)) continue;
    const primary = v.isPrimary && !hasPrimary;
    await tx.promoVersion.update({ where: { id: v.id }, data: { promoId: w.id, organizationId: w.organizationId, brandId: w.brandId, isPrimary: primary } });
    if (primary) hasPrimary = true;
    hashes.add(v.copyHash);
    change.movedIds.versions.push(v.id);
    result.moved.versions += 1;
  }

  // Codes the winner lacks.
  const [lc, wc] = await Promise.all([
    tx.promoCode.findMany({ where: { promoId: loser.id }, select: { id: true, kind: true, codeKey: true } }),
    tx.promoCode.findMany({ where: { promoId: w.id }, select: { kind: true, codeKey: true } }),
  ]);
  const keys = new Set(wc.map((c) => `${c.kind}|${c.codeKey}`));
  for (const c of lc) {
    if (keys.has(`${c.kind}|${c.codeKey}`)) continue;
    await tx.promoCode.update({ where: { id: c.id }, data: { promoId: w.id, organizationId: w.organizationId } });
    keys.add(`${c.kind}|${c.codeKey}`);
    change.movedIds.codes.push(c.id);
    result.moved.codes += 1;
  }
  const code = (promoCode ?? loser.promoCode)?.trim();
  if (code && !w.promoCode?.trim()) {
    await tx.promo.update({ where: { id: w.id }, data: { promoCode: code } });
    change.promoCodeSet = { promoId: w.id, value: code };
  }

  // Every other row that belongs to the loser follows it (packages, performance, training examples, bulk jobs, calendar).
  for (const info of tables) {
    if (CORE_TABLES.has(info.table)) continue;
    if (IMMUTABLE_TABLES.has(info.table)) {
      result.linksKept += await countRefs(tx, info.table, loser.id);
      continue;
    }
    const ids = await repointRows(tx, info, loser.id, { promoId: w.id, orgId: w.organizationId, brandId: w.brandId }, result);
    if (ids.length) change.movedIds.other[info.table] = ids;
  }

  await tx.promo.update({ where: { id: loser.id }, data: { mergedIntoId: w.id, deletedAt: new Date() } });
  return change;
}

export type FoldChange = Change;
export const emptyApplyResult = (): ApplyResult => ({ done: {}, skipped: 0, failed: 0, errors: [], moved: { analyses: 0, files: 0, versions: 0, codes: 0 }, movedRows: {}, linksKept: 0, conflicts: [], flagIds: [], brainNotesToFollowUp: 0 });

/**
 * Fold one promo into another in one platform transaction (the console's duplicate review). `before` runs first in
 * the same transaction (claim the flag, turn the loser's copy into a version); if anything throws, nothing changes.
 * Throws when the loser is already merged or is the winner.
 */
export async function foldPromo<T>(
  loserId: string,
  winnerId: string,
  before?: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<{ change: FoldChange; result: ApplyResult; before: T | undefined }> {
  const tables = await promoTables();
  const result = emptyApplyResult();
  return bypassTx(async (tx) => {
    const pre = before ? await before(tx) : undefined;
    const change = await foldInto(tx, loserId, winnerId, null, tables, result);
    if (!change) throw new Error("That promo was already merged.");
    return { change, result, before: pre };
  });
}

/** Move a promo and every row that belongs to it into another organization and brand. Any failure rolls it all back. */
async function moveTo(tx: Prisma.TransactionClient, promoId: string, to: Place, tables: TableInfo[], result: ApplyResult): Promise<Change | null> {
  // draft-promos: selects lifecycle and project; refuseProjectPromo refuses moving a draft or project promo.
  const promo = await tx.promo.findUnique({ where: { id: promoId }, select: { id: true, organizationId: true, brandId: true, mergedIntoId: true, deletedAt: true, ownership: true, lifecycle: true, project: { select: { id: true } } } });
  if (!promo || promo.mergedIntoId || promo.deletedAt) return null;
  refuseProjectPromo(promo);
  if (promo.organizationId === to.orgId && promo.brandId === to.brandId) return null;
  const change: Change = { ...emptyChange(), previousOwnership: promo.ownership };
  await tx.promo.update({ where: { id: promoId }, data: { organizationId: to.orgId, brandId: to.brandId, ownership: "internal" } });
  const core: Record<string, keyof Change["movedIds"]> = { promo_analyses: "analyses", promo_files: "files", promo_versions: "versions", promo_codes: "codes" };
  for (const info of tables) {
    if (IMMUTABLE_TABLES.has(info.table) || activityTable(info.table)) {
      result.linksKept += await countRefs(tx, info.table, promoId);
      continue;
    }
    // No savepoint: a failing update (core table or not) throws and rolls the whole promo back. Only performance
    // rows whose code the new brand already has stay behind (guarded in repointRows) and are reported.
    const ids = await repointRows(tx, info, promoId, { promoId, orgId: to.orgId, brandId: to.brandId }, result);
    const key = core[info.table];
    if (key && key !== "other") (change.movedIds[key] as string[]).push(...ids);
    else if (ids.length) change.movedIds.other[info.table] = ids;
  }
  return change;
}

export type ApplyOptions = {
  actorId: string | null;
  reason?: string | null;
  /** After applying, score the flags this run wrote (at most JEV_MAX_FLAGS, within a time budget). */
  judge?: SameCreativeJudge | null;
};

/** Carry out a plan. Safe to run again: lines already done are skipped. */
export async function applyDedupe(plan: Pick<DedupePlan, "lines">, options: ApplyOptions): Promise<ApplyResult> {
  const result = emptyApplyResult();
  const tables = await promoTables();
  const touched: string[] = [];
  for (const line of plan.lines) {
    try {
      let change: Change | null = null;
      let auditAction: string | null = null;
      let done = false;
      if (line.action === "fold_copy" || line.action === "merge" || line.action === "fold_duplicate") {
        change = await bypassTx((tx) => foldInto(tx, line.promoId, line.winnerId!, line.action === "merge" ? line.promoCode : null, tables, result));
        done = Boolean(change);
        auditAction = "promo.merged";
      } else if (line.action === "move" && line.to) {
        change = await bypassTx((tx) => moveTo(tx, line.promoId, line.to!, tables, result));
        done = Boolean(change);
        auditAction = "promo.moved";
      } else if (line.action === "set_ownership" && line.ownership) {
        const previous = await bypassTx(async (tx) => {
          const row = await tx.promo.findUnique({ where: { ...NOT_DRAFT_PROMO, id: line.promoId }, select: { ownership: true, deletedAt: true, mergedIntoId: true } });
          if (!row || row.deletedAt || row.mergedIntoId || row.ownership === line.ownership) return null;
          await tx.promo.update({ where: { id: line.promoId }, data: { ownership: line.ownership! } });
          return row.ownership;
        });
        done = previous !== null;
        change = done ? { ...emptyChange(), previousOwnership: previous! } : null;
        auditAction = "promo.ownership_set";
      } else if (line.action === "flag" && line.otherId) {
        const id = await bypassTx(async (tx) => {
          const exists = await tx.promoDuplicateFlag.findUnique({ where: { leftPromoId_rightPromoId: { leftPromoId: line.promoId, rightPromoId: line.otherId! } }, select: { id: true } });
          if (exists) return null;
          const row = await tx.promoDuplicateFlag.create({
            data: { leftPromoId: line.promoId, rightPromoId: line.otherId!, leftOrgId: line.from.orgId, rightOrgId: line.to?.orgId ?? null, rule: line.rule, score: line.score ?? null, reason: `Possible duplicate (${line.rule}).` },
            select: { id: true },
          });
          return row.id;
        });
        done = Boolean(id);
        if (id) result.flagIds.push(id);
        auditAction = "promo.duplicate_flagged";
      }
      if (!done) {
        result.skipped += 1;
        continue;
      }
      result.done[line.action] = (result.done[line.action] ?? 0) + 1;
      if (line.action === "fold_copy" || line.action === "merge" || line.action === "fold_duplicate" || line.action === "move") touched.push(line.promoId);
      if (auditAction) {
        await appendPlatformAudit({
          actorId: options.actorId,
          action: auditAction,
          targetType: "promo",
          targetId: line.promoId,
          metadata: {
            dedupe: line.action,
            rule: line.rule,
            winnerId: change?.winnerId ?? line.winnerId,
            otherId: line.otherId ?? null,
            ownership: line.ownership ?? (line.action === "move" ? "internal" : null),
            previousOwnership: change?.previousOwnership ?? null,
            from: { organizationId: line.from.orgId, brandId: line.from.brandId },
            to: line.to ? { organizationId: line.to.orgId, brandId: line.to.brandId } : null,
            ...(change ? { movedIds: change.movedIds, versionMap: change.versionMap ?? {}, renamedFiles: change.renamedFiles ?? {}, promoCodeSet: change.promoCodeSet ?? null } : {}),
            ...(options.reason ? { reason: options.reason } : {}),
          } as Prisma.InputJsonValue,
        });
      }
    } catch (error) {
      result.failed += 1;
      if (result.errors.length < 50) result.errors.push(`${line.action} ${line.promoId}: ${error instanceof Error ? error.message.split("\n").slice(-1)[0]!.slice(0, 200) : String(error)}`);
    }
  }
  if (touched.length) {
    const refs = touched.flatMap((id) => [`promo:${id}`, `promo-copy:${id}`]);
    result.brainNotesToFollowUp = await platformTx((tx) => tx.mainBrainNote.count({ where: { deletedAt: null, originSourceRef: { in: refs } } }));
  }
  if (options.judge && result.flagIds.length) await scoreNewFlags(result.flagIds, options.judge);
  return result;
}

/** Ask the judge (Jev) about flags just written: at most JEV_MAX_FLAGS, stopping when the time budget is spent. */
export async function scoreNewFlags(flagIds: string[], judge: SameCreativeJudge, budgetMs = JEV_BUDGET_MS): Promise<number> {
  const started = Date.now();
  let scored = 0;
  for (const id of flagIds.slice(0, JEV_MAX_FLAGS)) {
    if (Date.now() - started > budgetMs) break;
    const pair = await platformTx(async (tx) => {
      const flag = await tx.promoDuplicateFlag.findUnique({ where: { id }, select: { leftPromoId: true, rightPromoId: true } });
      if (!flag) return null;
      const promos = await tx.promo.findMany({ where: { ...NOT_DRAFT_PROMO, id: { in: [flag.leftPromoId, flag.rightPromoId] } }, select: { sourceText: true } });
      return promos.length === 2 ? promos.map((p) => dedupeText(p.sourceText)) : null;
    });
    if (!pair || !pair.every(enoughText)) continue;
    const p = await judge(pair[0]!, pair[1]!).catch(() => null);
    if (p == null) continue;
    await platformTx((tx) => tx.promoDuplicateFlag.update({ where: { id }, data: { score: Math.round(p * 1000) / 1000, reason: `Jev: ${Math.round(p * 100)}% that these are one creative. ${JEV_QUESTION}` } }));
    scored += 1;
  }
  return scored;
}

/** Plan summary for agents: the counts and up to `max` lines. */
export function summarizePlan(plan: DedupePlan, max = 300) {
  return {
    plan_hash: plan.hash,
    counts: plan.counts,
    total_lines: plan.lines.length,
    lines: plan.lines.slice(0, max).map((l) => ({
      action: l.action,
      promoId: l.promoId,
      title: l.title.slice(0, 120),
      from: { org: l.from.org, brand: l.from.brand },
      to: l.to ? { org: l.to.org, brand: l.to.brand } : null,
      winnerId: l.winnerId,
      rule: l.rule,
      ...(l.otherId ? { otherId: l.otherId } : {}),
      ...(l.score != null ? { score: l.score } : {}),
      ...(l.ownership ? { ownership: l.ownership } : {}),
    })),
    truncated: plan.lines.length > max,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Old links

export type MergedPromo = { winnerId: string; organizationId: string; organizationSlug: string; brandId: string };

/** When `promoId` was merged into another promo: the surviving promo (following chains). Null when it was not merged. */
export async function resolveMergedPromo(promoId: string): Promise<MergedPromo | null> {
  if (!/^[0-9a-f-]{36}$/i.test(promoId)) return null;
  return platformTx(async (tx) => {
    let row = await tx.promo.findUnique({ where: { ...NOT_DRAFT_PROMO, id: promoId }, select: { id: true, mergedIntoId: true } });
    if (!row?.mergedIntoId) return null;
    for (let i = 0; i < 20 && row?.mergedIntoId; i += 1) row = await tx.promo.findUnique({ where: { ...NOT_DRAFT_PROMO, id: row.mergedIntoId }, select: { id: true, mergedIntoId: true } });
    if (!row) return null;
    const winner = await tx.promo.findUnique({ where: { ...NOT_DRAFT_PROMO, id: row.id }, select: { id: true, organizationId: true, brandId: true, deletedAt: true, organization: { select: { slug: true } } } });
    if (!winner || winner.deletedAt) return null;
    return { winnerId: winner.id, organizationId: winner.organizationId, organizationSlug: winner.organization.slug, brandId: winner.brandId };
  });
}
