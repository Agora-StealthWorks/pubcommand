/**
 * One promo, one row (docs/PROMO-MODEL.md, "One promo, one row").
 *
 * `planDedupe()` reads every promo (platform access: rows cross organizations) and builds a plan:
 *   a. fold_copy        console copies (copied_from_id) fold into their original;
 *   b. move / merge     console originals published by The Oxford Club or Monument Traders Alliance move into the
 *                       owner organization (oxford-group) onto the brand with the publisher's name, unless the owner
 *                       already has the same promo (same cleaned text, same file name with ≥ 0.9 text similarity, or
 *                       the same creative code): then they merge into the owner's row;
 *   c. fold_duplicate   identical cleaned text inside one organization: the newer folds into the older (a promo with a
 *                       creative code, then the one with most analyses, wins);
 *   d. flag             near duplicates (same brand, text similarity 0.6+ or the same title) are never merged by code:
 *                       a promo_duplicate_flags row is written for a person, with Jev's yes-probability when Jev is set up;
 *   e. set_ownership    what stays in the console is a market promo ("external"); the owner's promos are "internal".
 *                       Console promos with no publisher stay as they are and are listed as unknown_publisher.
 * `applyDedupe(plan)` carries it out, one short transaction per line, audited (platform audit log) so every step can
 * be reversed by hand, and idempotent (a line already done is skipped). Merged rows are soft: merged_into_id points at
 * the winner, deleted_at is set, and old links resolve through `resolveMergedPromo()`.
 */
import { createHash } from "node:crypto";
import { askJev } from "@pubcommand/ai";
import { appendPlatformAudit, platformTx, rawPrisma, type Prisma } from "@pubcommand/db";
import { normalizeCode } from "../../../../../modules/promo-studio/performance";
import { cleanForModel } from "./pipeline";
import { copyHash } from "./readers/run";

export const CONSOLE_SLUG = "pubcommand-console";
export const OWNER_SLUG = "oxford-group";
/** Publishers whose console promos belong to the owner organization (lower case, trimmed). */
export const OWNER_PUBLISHERS = ["the oxford club", "monument traders alliance"];
/** Below this many cleaned characters a promo's text is not compared (scanned PDFs, images). */
const MIN_TEXT = 200;
const SHINGLE = 5;
const SKETCH = 256;
export const NEAR_MIN = 0.6;
export const SAME_FILE_MIN = 0.9;
/** Words of each promo Jev reads (two promos stay well under its 60,000-character limit). */
const JEV_WORDS = 2500;
const JEV_MAX_CALLS = 300;
export const JEV_QUESTION = "Are these two the same promo creative (same lead and offer), not just similar?";

export type DedupeAction = "fold_copy" | "merge" | "move" | "fold_duplicate" | "flag" | "set_ownership" | "unknown_publisher" | "no_brand";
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

// ---------------------------------------------------------------------------------------------------------
// Pure helpers

/** The cleaned copy used for identity (no metadata stripping: two rows of one promo can have different titles). */
export function dedupeText(sourceText: string): string {
  return cleanForModel(sourceText ?? "", {});
}

/** sha256 of the cleaned copy, or null when there is too little text to compare. */
export function textHash(cleaned: string): string | null {
  return cleaned.length >= MIN_TEXT ? copyHash(cleaned.toLowerCase()) : null;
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

function sketchOf(set: Set<number>): number[] {
  return [...set].sort((x, y) => x - y).slice(0, SKETCH);
}

/** Bottom-k estimate of the Jaccard similarity (a cheap pre-filter before the exact one). */
function sketchJaccard(a: number[], b: number[]): number {
  if (!a.length || !b.length) return 0;
  const sb = new Set(b);
  const sa = new Set(a);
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
const normalizePublisher = (name: string | null | undefined) => (name ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/** The plan's identity: every line without the volatile parts (Jev's score, titles). */
export function planHash(lines: readonly PlanLine[]): string {
  const canonical = lines.map((l) => [l.action, l.promoId, l.winnerId ?? "", l.to?.orgId ?? "", l.to?.brandId ?? "", l.rule, l.otherId ?? "", l.ownership ?? ""].join("|"));
  return createHash("sha256").update(canonical.join("\n")).digest("hex");
}

function firstWords(text: string, n: number): string {
  return text.split(/\s+/).filter(Boolean).slice(0, n).join(" ");
}

// ---------------------------------------------------------------------------------------------------------
// Planning

type Row = {
  id: string;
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
  /** Only these organizations (ids) are planned; default every organization. */
  organizationIds?: string[];
  judge?: SameCreativeJudge | null;
};

/** Read-only: what would change. */
export async function planDedupe(options: PlanOptions = {}): Promise<DedupePlan> {
  const consoleSlug = options.consoleSlug ?? CONSOLE_SLUG;
  const ownerSlug = options.ownerSlug ?? OWNER_SLUG;
  const judge = options.judge === undefined ? jevSameCreative : options.judge;

  const data = await moveTx(async (tx) => {
      const orgs = await tx.organization.findMany({ select: { id: true, slug: true } });
      const scope = options.organizationIds ? new Set(options.organizationIds) : null;
      const promos = await tx.promo.findMany({
        where: { deletedAt: null, mergedIntoId: null, ...(scope ? { organizationId: { in: [...scope] } } : {}) },
        select: { id: true, organizationId: true, brandId: true, title: true, filename: true, publisher: true, promoCode: true, copiedFromId: true, ownership: true, createdAt: true, sourceText: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      // Originals of copies outside the planned organizations.
      const have = new Set(promos.map((p) => p.id));
      const missing = [...new Set(promos.flatMap((p) => (p.copiedFromId && !have.has(p.copiedFromId) ? [p.copiedFromId] : [])))];
      const originals = missing.length
        ? await tx.promo.findMany({
            where: { id: { in: missing } },
            select: { id: true, organizationId: true, brandId: true, title: true, filename: true, publisher: true, promoCode: true, copiedFromId: true, ownership: true, createdAt: true, sourceText: true, deletedAt: true, mergedIntoId: true },
          })
        : [];
      const ids = [...promos.map((p) => p.id), ...originals.map((p) => p.id)];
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
  for (const c of data.codes) creative.set(c.promoId, [...(creative.get(c.promoId) ?? []), c.codeKey]);

  const toRow = (p: (typeof data.promos)[number]): Row => {
    const cleaned = dedupeText(p.sourceText);
    const hash = textHash(cleaned);
    const set = hash ? shingles(cleaned) : null;
    const keys = new Set(creative.get(p.id) ?? []);
    // A promo code typed on the promo counts as its creative code when no promo_codes row exists yet.
    if (!keys.size) for (const c of (p.promoCode ?? "").split(/[,;\n]+/)) if (normalizeCode(c).length >= 3) keys.add(normalizeCode(c));
    return {
      id: p.id, organizationId: p.organizationId, brandId: p.brandId, title: p.title, filename: p.filename, publisher: p.publisher, promoCode: p.promoCode,
      copiedFromId: p.copiedFromId, ownership: p.ownership, createdAt: p.createdAt, analyses: analysisCount.get(p.id) ?? 0, creativeKeys: [...keys], cleaned, hash, set,
      sketch: set ? sketchOf(set) : [],
    };
  };
  const rows = data.promos.map(toRow);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const liveOriginals = new Map(data.originals.filter((o) => !o.deletedAt).map((o) => [o.id, o]));
  const mergedTo = new Map(data.originals.filter((o) => o.mergedIntoId).map((o) => [o.id, o.mergedIntoId!]));

  // Where each live promo is after the planned lines; losers leave the pool.
  const at = new Map(rows.map((r) => [r.id, { orgId: r.organizationId, brandId: r.brandId }]));
  const gone = new Map<string, string>();
  const lines: PlanLine[] = [];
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

  // a. Copies fold into their original.
  for (const r of rows) {
    if (!r.copiedFromId) continue;
    let originalId: string | undefined = r.copiedFromId;
    for (let i = 0; i < 10 && originalId && mergedTo.has(originalId); i += 1) originalId = mergedTo.get(originalId);
    const original = originalId ? (byId.get(originalId) ?? null) : null;
    const outside = originalId && !original ? liveOriginals.get(originalId) : null;
    if (!original && !(outside && !outside.mergedIntoId)) continue;
    const winnerPlace = original ? placeOf(original) : place(outside!.organizationId, outside!.brandId);
    lines.push({ action: "fold_copy", promoId: r.id, title: r.title, from: placeOf(r), to: winnerPlace, winnerId: originalId!, rule: "copied_from" });
    gone.set(r.id, originalId!);
  }

  // b. The owner's promos in the console move to (or merge into) the owner organization.
  const moved = new Set<string>();
  if (consoleOrgId && ownerOrgId) {
    const ownerBrands = data.brands.filter((b) => b.organizationId === ownerOrgId);
    const brandFor = (publisher: string) => {
      const p = normalizePublisher(publisher);
      const strip = (s: string) => s.replace(/^the\s+/, "");
      return ownerBrands.find((b) => normalizePublisher(b.name) === p) ?? ownerBrands.find((b) => strip(normalizePublisher(b.name)) === strip(p)) ?? null;
    };
    const ownerRows = rows.filter((r) => r.organizationId === ownerOrgId && !gone.has(r.id));
    for (const r of rows) {
      if (r.organizationId !== consoleOrgId || gone.has(r.id)) continue;
      if (!OWNER_PUBLISHERS.includes(normalizePublisher(r.publisher))) continue;
      // Same promo already in the owner organization?
      let match: { row: Row; rule: string; rank: number } | null = null;
      for (const o of ownerRows) {
        let rule: string | null = null;
        let rank = 0;
        if (r.hash && r.hash === o.hash) [rule, rank] = ["same_text", 3];
        else if (r.filename && normalizeFilename(r.filename) === normalizeFilename(o.filename) && r.set && o.set && jaccard(r.set, o.set) >= SAME_FILE_MIN) [rule, rank] = ["same_file_text", 2];
        else if (r.creativeKeys.some((k) => o.creativeKeys.includes(k))) [rule, rank] = ["same_code", 1];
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
        lines.push({ action: "no_brand", promoId: r.id, title: r.title, from: placeOf(r), to: null, winnerId: null, rule: `no brand named "${r.publisher!.trim()}" in ${ownerSlug}` });
        continue;
      }
      lines.push({ action: "move", promoId: r.id, title: r.title, from: placeOf(r), to: place(ownerOrgId, brand.id), winnerId: null, rule: "owner_publisher" });
      at.set(r.id, { orgId: ownerOrgId, brandId: brand.id });
      moved.add(r.id);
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
    const winner = group.reduce((w, r) => better(w, r));
    for (const r of group) {
      if (r === winner) continue;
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

  // d. Near duplicates: flagged for a person, never merged here.
  const flagged = new Set(data.flags.map((f) => `${f.leftPromoId}|${f.rightPromoId}`));
  const byBrand = new Map<string, Row[]>();
  for (const r of live()) {
    const a = at.get(r.id)!;
    const key = `${a.orgId}|${a.brandId}`;
    byBrand.set(key, [...(byBrand.get(key) ?? []), r]);
  }
  let jevCalls = 0;
  for (const group of byBrand.values()) {
    for (let i = 0; i < group.length; i += 1) {
      for (let j = i + 1; j < group.length; j += 1) {
        const [left, right] = group[i]!.id < group[j]!.id ? [group[i]!, group[j]!] : [group[j]!, group[i]!];
        if (flagged.has(`${left.id}|${right.id}`)) continue;
        let rule: string | null = null;
        let similarity: number | null = null;
        if (left.set && right.set && sketchJaccard(left.sketch, right.sketch) >= NEAR_MIN - 0.15) {
          similarity = jaccard(left.set, right.set);
          if (similarity >= NEAR_MIN) rule = "near_text";
        }
        const t = normalizeTitle(left.title);
        if (!rule && t.length >= 3 && t === normalizeTitle(right.title)) rule = "same_title";
        if (!rule) continue;
        let score = similarity;
        if (judge && left.cleaned.length >= MIN_TEXT && right.cleaned.length >= MIN_TEXT && jevCalls < JEV_MAX_CALLS) {
          jevCalls += 1;
          const p = await judge(left.cleaned, right.cleaned).catch(() => null);
          if (p != null) score = p;
        }
        lines.push({ action: "flag", promoId: left.id, otherId: right.id, title: `${left.title} ↔ ${right.title}`, from: placeNow(left.id), to: placeNow(right.id), winnerId: null, rule, score: score == null ? null : Math.round(score * 1000) / 1000 });
        flagged.add(`${left.id}|${right.id}`);
      }
    }
  }

  // e. Ownership: the console keeps market promos; the owner's promos are internal.
  for (const r of live()) {
    const a = at.get(r.id)!;
    if (consoleOrgId && a.orgId === consoleOrgId) {
      if (!normalizePublisher(r.publisher)) {
        lines.push({ action: "unknown_publisher", promoId: r.id, title: r.title, from: placeOf(r), to: null, winnerId: null, rule: "blank publisher: left internal in the console" });
        continue;
      }
      if (OWNER_PUBLISHERS.includes(normalizePublisher(r.publisher))) continue; // no_brand: waits for the brand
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
  /** Rows (per table) that followed a moved promo into its new organization. */
  movedRows: Record<string, number>;
  /** Rows that kept their organization id: immutable platform rows (readings, predictions) and the organization's own activity records. */
  linksKept: number;
  /** Rows that could not follow (e.g. a performance row whose code the new brand already has). */
  conflicts: string[];
  /** Master Brain notes of moved or merged promos (not changed here; a follow-up). */
  brainNotesToFollowUp: number;
};

/** Tables whose rows keep their organization when a promo moves: immutable platform rows and the organization's own activity. */
const KEEP_TABLES = new Set(["promos", "promo_readings", "promo_predictions", "ispy_analyzer_sends"]);
const keepTable = (name: string) => KEEP_TABLES.has(name) || name.startsWith("calendar_");
const SAFE = /^[a-z_][a-z0-9_]*$/;
/** A platform transaction (row-level security bypassed) with room for a promo's children. */
function moveTx<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return rawPrisma().$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
      return fn(tx);
    },
    { timeout: 60_000, maxWait: 15_000 },
  );
}

async function promoTables(): Promise<{ table: string; brand: boolean }[]> {
  const rows = await platformTx((tx) =>
    tx.$queryRaw<{ table_name: string; columns: string[] }[]>`
      SELECT table_name, array_agg(column_name::text) AS columns
      FROM information_schema.columns
      WHERE table_schema = current_schema() AND column_name IN ('promo_id', 'organization_id', 'brand_id')
      GROUP BY table_name`,
  );
  return rows
    .filter((r) => r.columns.includes("promo_id") && r.columns.includes("organization_id") && SAFE.test(r.table_name))
    .map((r) => ({ table: r.table_name, brand: r.columns.includes("brand_id") }))
    .sort((a, b) => a.table.localeCompare(b.table));
}

async function tableExists(tx: Prisma.TransactionClient, table: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = ${table}`;
  return (rows[0]?.n ?? 0) > 0;
}

/** Fold `loserId` into `winnerId`: children the winner lacks move over, the loser is soft-deleted with merged_into_id. */
async function foldInto(tx: Prisma.TransactionClient, loserId: string, winnerId: string, promoCode: string | null | undefined, result: ApplyResult): Promise<"done" | "skipped"> {
  const loser = await tx.promo.findUnique({ where: { id: loserId }, select: { id: true, mergedIntoId: true, promoCode: true, organizationId: true } });
  if (!loser || loser.mergedIntoId) return "skipped";
  let winner = await tx.promo.findUnique({ where: { id: winnerId }, select: { id: true, organizationId: true, brandId: true, promoCode: true, deletedAt: true, mergedIntoId: true } });
  for (let i = 0; i < 10 && winner?.mergedIntoId; i += 1) winner = await tx.promo.findUnique({ where: { id: winner.mergedIntoId }, select: { id: true, organizationId: true, brandId: true, promoCode: true, deletedAt: true, mergedIntoId: true } });
  if (!winner || winner.deletedAt) throw new Error(`winner ${winnerId} is gone`);
  if (winner.id === loser.id) return "skipped";
  const w = winner;

  // Analyses: the ones the winner lacks (a copy's analyses are the original's, same time and model) go first in its history.
  const [mine, theirs] = await Promise.all([
    tx.promoAnalysis.findMany({ where: { promoId: loser.id }, orderBy: { version: "asc" }, select: { id: true, createdAt: true, model: true } }),
    tx.promoAnalysis.findMany({ where: { promoId: w.id }, select: { createdAt: true, model: true } }),
  ]);
  const seen = new Set(theirs.map((a) => `${a.createdAt.getTime()}|${a.model}`));
  const take = mine.filter((a) => !seen.has(`${a.createdAt.getTime()}|${a.model}`));
  if (take.length) {
    const m = take.length;
    await tx.$executeRaw`UPDATE promo_analyses SET version = -(version + ${m}) WHERE promo_id = ${w.id}::uuid AND version > 0`;
    for (const [i, a] of take.entries()) {
      await tx.$executeRaw`UPDATE promo_analyses SET promo_id = ${w.id}::uuid, organization_id = ${w.organizationId}::uuid, version = ${-(i + 1)} WHERE id = ${a.id}::uuid`;
    }
    await tx.$executeRaw`UPDATE promo_analyses SET version = -version WHERE promo_id = ${w.id}::uuid AND version < 0`;
    result.moved.analyses += m;
  }

  // Files the winner lacks (by content hash or file name).
  const files = await tx.$queryRaw<{ id: string; promo_id: string; name: string; sha: string }[]>`
    SELECT id::text, promo_id::text, lower(filename) AS name,
           CASE WHEN length(data) = 0 AND storage_key IS NOT NULL THEN 'key:' || storage_key ELSE encode(sha256(data), 'hex') END AS sha
    FROM promo_files WHERE promo_id IN (${loser.id}::uuid, ${w.id}::uuid)`;
  const winnerFiles = files.filter((f) => f.promo_id === w.id);
  const shas = new Set(winnerFiles.map((f) => f.sha));
  const names = new Set(winnerFiles.map((f) => f.name));
  for (const f of files) {
    if (f.promo_id !== loser.id || shas.has(f.sha) || names.has(f.name)) continue;
    await tx.$executeRaw`UPDATE promo_files SET promo_id = ${w.id}::uuid, organization_id = ${w.organizationId}::uuid WHERE id = ${f.id}::uuid`;
    shas.add(f.sha);
    names.add(f.name);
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
    result.moved.codes += 1;
  }
  const code = (promoCode ?? loser.promoCode)?.trim();
  if (code && !w.promoCode?.trim()) await tx.promo.update({ where: { id: w.id }, data: { promoCode: code } });

  await tx.promo.update({ where: { id: loser.id }, data: { mergedIntoId: w.id, deletedAt: new Date() } });
  return "done";
}

/** Move a promo and every row that belongs to it into another organization and brand. */
async function moveTo(tx: Prisma.TransactionClient, promoId: string, to: Place, tables: { table: string; brand: boolean }[], result: ApplyResult): Promise<"done" | "skipped"> {
  const promo = await tx.promo.findUnique({ where: { id: promoId }, select: { id: true, organizationId: true, brandId: true, mergedIntoId: true, deletedAt: true } });
  if (!promo || promo.mergedIntoId || promo.deletedAt) return "skipped";
  if (promo.organizationId === to.orgId && promo.brandId === to.brandId) return "skipped";
  await tx.promo.update({ where: { id: promoId }, data: { organizationId: to.orgId, brandId: to.brandId, ownership: "internal" } });
  for (const { table, brand } of tables) {
    if (keepTable(table)) {
      const kept = await tx.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "${table}" WHERE promo_id = $1::uuid`, promoId);
      result.linksKept += kept[0]?.n ?? 0;
      continue;
    }
    // A row the new brand cannot take (a unique key) stays where it is; the rest of the move goes on.
    await tx.$executeRawUnsafe(`SAVEPOINT move_rows`);
    try {
      const sets = brand ? `organization_id = $1::uuid, brand_id = $2::uuid` : `organization_id = $1::uuid`;
      const guard = table === "promo_performance" ? ` AND NOT EXISTS (SELECT 1 FROM promo_performance p2 WHERE p2.brand_id = $2::uuid AND p2.code_key = "${table}".code_key)` : "";
      const n = await tx.$executeRawUnsafe(`UPDATE "${table}" SET ${sets} WHERE promo_id = $3::uuid${guard}`, to.orgId, to.brandId, promoId);
      if (n) result.movedRows[table] = (result.movedRows[table] ?? 0) + n;
      if (table === "promo_performance") {
        const left = await tx.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM promo_performance WHERE promo_id = $1::uuid AND organization_id <> $2::uuid`, promoId, to.orgId);
        if (left[0]?.n) result.conflicts.push(`${promoId}: ${left[0].n} promo_performance row(s) kept (the brand already has that code)`);
      }
      if (table === "promo_packages") {
        // A package's components and their versions follow the package.
        if (await tableExists(tx, "promo_package_components")) {
          const c = await tx.$executeRawUnsafe(`UPDATE promo_package_components SET organization_id = $1::uuid WHERE package_id IN (SELECT id FROM promo_packages WHERE promo_id = $2::uuid)`, to.orgId, promoId);
          if (c) result.movedRows.promo_package_components = (result.movedRows.promo_package_components ?? 0) + c;
        }
        if (await tableExists(tx, "promo_package_component_versions")) {
          const v = await tx.$executeRawUnsafe(
            `UPDATE promo_package_component_versions SET organization_id = $1::uuid WHERE component_id IN (SELECT c.id FROM promo_package_components c JOIN promo_packages p ON p.id = c.package_id WHERE p.promo_id = $2::uuid)`,
            to.orgId,
            promoId,
          );
          if (v) result.movedRows.promo_package_component_versions = (result.movedRows.promo_package_component_versions ?? 0) + v;
        }
      }
      await tx.$executeRawUnsafe(`RELEASE SAVEPOINT move_rows`);
    } catch (error) {
      await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT move_rows`);
      result.conflicts.push(`${promoId}: ${table} kept (${error instanceof Error ? error.message.split("\n").slice(-1)[0]!.slice(0, 160) : "error"})`);
    }
  }
  return "done";
}

/** Carry out a plan. Safe to run again: lines already done are skipped. */
export async function applyDedupe(plan: Pick<DedupePlan, "lines">, options: { actorId: string | null; reason?: string | null }): Promise<ApplyResult> {
  const result: ApplyResult = { done: {}, skipped: 0, failed: 0, errors: [], moved: { analyses: 0, files: 0, versions: 0, codes: 0 }, movedRows: {}, linksKept: 0, conflicts: [], brainNotesToFollowUp: 0 };
  const tables = await promoTables();
  const touched: string[] = [];
  for (const line of plan.lines) {
    try {
      let outcome: "done" | "skipped" = "skipped";
      let auditAction: string | null = null;
      if (line.action === "fold_copy" || line.action === "merge" || line.action === "fold_duplicate") {
        outcome = await moveTx((tx) => foldInto(tx, line.promoId, line.winnerId!, line.action === "merge" ? line.promoCode : null, result));
        auditAction = "promo.merged";
      } else if (line.action === "move" && line.to) {
        outcome = await moveTx((tx) => moveTo(tx, line.promoId, line.to!, tables, result));
        auditAction = "promo.moved";
      } else if (line.action === "set_ownership" && line.ownership) {
        const n = await platformTx((tx) => tx.promo.updateMany({ where: { id: line.promoId, deletedAt: null, mergedIntoId: null, NOT: { ownership: line.ownership! } }, data: { ownership: line.ownership! } }));
        outcome = n.count ? "done" : "skipped";
        auditAction = "promo.ownership_set";
      } else if (line.action === "flag" && line.otherId) {
        outcome = await platformTx(async (tx) => {
          const exists = await tx.promoDuplicateFlag.findUnique({ where: { leftPromoId_rightPromoId: { leftPromoId: line.promoId, rightPromoId: line.otherId! } }, select: { id: true } });
          if (exists) return "skipped" as const;
          await tx.promoDuplicateFlag.create({
            data: { leftPromoId: line.promoId, rightPromoId: line.otherId!, leftOrgId: line.from.orgId, rightOrgId: line.to?.orgId ?? null, rule: line.rule, score: line.score ?? null, reason: `Possible duplicate (${line.rule}); ${JEV_QUESTION}` },
          });
          return "done" as const;
        });
        auditAction = "promo.duplicate_flagged";
      }
      if (outcome === "skipped") {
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
            winnerId: line.winnerId,
            otherId: line.otherId ?? null,
            ownership: line.ownership ?? null,
            from: { organizationId: line.from.orgId, brandId: line.from.brandId },
            to: line.to ? { organizationId: line.to.orgId, brandId: line.to.brandId } : null,
            ...(options.reason ? { reason: options.reason } : {}),
          },
        });
      }
    } catch (error) {
      result.failed += 1;
      if (result.errors.length < 50) result.errors.push(`${line.action} ${line.promoId}: ${error instanceof Error ? error.message.slice(0, 200) : String(error)}`);
    }
  }
  if (touched.length) {
    const refs = touched.flatMap((id) => [`promo:${id}`, `promo-copy:${id}`]);
    result.brainNotesToFollowUp = await platformTx((tx) => tx.mainBrainNote.count({ where: { deletedAt: null, originSourceRef: { in: refs } } }));
  }
  return result;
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
    let row = await tx.promo.findUnique({ where: { id: promoId }, select: { id: true, mergedIntoId: true } });
    if (!row?.mergedIntoId) return null;
    for (let i = 0; i < 20 && row?.mergedIntoId; i += 1) row = await tx.promo.findUnique({ where: { id: row.mergedIntoId }, select: { id: true, mergedIntoId: true } });
    if (!row) return null;
    const winner = await tx.promo.findUnique({ where: { id: row.id }, select: { id: true, organizationId: true, brandId: true, deletedAt: true, organization: { select: { slug: true } } } });
    if (!winner || winner.deletedAt) return null;
    return { winnerId: winner.id, organizationId: winner.organizationId, organizationSlug: winner.organization.slug, brandId: winner.brandId };
  });
}
