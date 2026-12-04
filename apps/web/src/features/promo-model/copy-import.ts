import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { NOT_DRAFT_PROMO, isDraftPromo, appendOrgAudit, appendPlatformAudit, platformTx, rawPrisma, withOrgContext } from "@pubcommand/db";
import { normalizeCode, promoCodeKeys } from "../../../../../modules/promo-studio/performance";
import { ensureConsoleOrganization } from "@/lib/console-workspace";
import { CONSOLE_SLUG, NEAR_MIN, OWNER_SLUG, dedupeText, jaccard, normalizeTitle, shingles, sketchJaccard, sketchOf, textHash } from "./dedupe";
import { cleanForModel, wordCount } from "./pipeline";
import { copyHash } from "./readers/run";
import { loadPlacementContext, placeCode, type PlacementContext } from "./code-placement";
import { linkPromoRegistry, loadRegistryIndex, orgRegistry } from "./registry-links";

/**
 * Promo Model: the copy import (job promo-model.copy-import; docs/PROMO-MODEL.md, "Copy import").
 *
 * Loads plain-text promo copy from modules/promo-studio/model/artifacts/copy-import.json.gz (built by
 * tools/promo-model/export_copy_import.py; today the 158 testbed full scripts, `testbed_full`) onto the
 * universal promo record, so promos with measured results (promo_pulls) have copy to backtest on. Plain text only:
 * no LLM call, and never scoring (scoring old promos is a backtest, done later on purpose).
 *
 * Per entry (one creative code):
 * - the promo with that creative code (promo_codes kind creative), following merged_into_id to the surviving promo:
 *   no copy yet → a live promo_version (primary when it has none); the same copy → skipped; different copy →
 *   skipped and listed (never overwritten);
 * - no promo, but the code has a promo_pulls row → one new promo (a creative promo_codes row, the version, registry
 *   links) placed by code-placement.ts: the organization and brand the code's Reporting sales rows map to (affiliate →
 *   publisher → publication), else its pub-code prefix, else the console workspace (ownership "affiliate", "external"
 *   or "internal" unmapped); unless dedupe.ts's rules find it already exists (the code on another promo, or the same
 *   cleaned text); near duplicates (text similarity 0.6+, same title) are created and flagged for a person in
 *   promo_duplicate_flags, as dedupe does;
 * - no promo and no pull → skipped (no results to learn from).
 * Idempotent: a second run adds nothing. A dry run decides the same way and writes nothing.
 *
 * Safety: one run at a time (a transaction-level advisory lock held for the whole run; a second run is refused with
 * "already running"). A new promo's promo, creative code, version and current-version link are written in ONE
 * transaction, and so is a version added to an existing promo (with its current-version link): a failure leaves
 * nothing half-built. Each created promo and version is audited on its organization (`promo.created`,
 * `promo_version.created`, metadata `{ source: "copy_import" }`, never the text), plus one platform audit for the run.
 */

export type CopyImportSource = "promo_catalog" | "testbed_full";
export type CopyImportEntry = { code: string; codeKey: string; title: string | null; publisher?: string | null; source: CopyImportSource; text: string };

export type CopyImportResult = {
  dryRun: boolean;
  entries: number;
  /** Codes that found their promo (directly or through a merge). */
  matched: number;
  followedMerges: number;
  versionsAdded: number;
  promosCreated: number;
  flagsOpened: number;
  skippedSameText: number;
  skippedDifferentText: number;
  skippedNoPull: number;
  /** The promo was merged into one that is gone, or deleted. */
  skippedMerged: number;
  /** The code is a creative code of two live promos. */
  skippedAmbiguous: number;
  /** No creative promo, but the code is on another promo (alias or promos.promo_code): a person decides. */
  skippedCodeElsewhere: number;
  /** The code belongs to a draft promo (a promo project's promo before launch): nothing added or created. */
  skippedDraftCode: number;
  /** No creative promo, but a live promo has the same cleaned copy (dedupe's same_text). */
  skippedDuplicateText: number;
  /** New promos placed in an organization, by organization name. */
  byOrganization: Record<string, number>;
  /** New promos placed in the console workspace, by ownership ("internal" = unmapped). */
  toConsole: { internal: number; external: number; affiliate: number };
  /** New promos by the rule that placed them: the code's sales rows, its pub-code prefix, or neither. */
  byRule: { sales: number; prefix: number; none: number };
  errors: number;
  bySource: Record<string, { versionsAdded: number; promosCreated: number }>;
  differentTextCodes: string[];
  codeElsewhereCodes: string[];
  duplicateTextCodes: string[];
  errorMessages: string[];
  versionIds: string[];
  promoIds: string[];
};

export const COPY_IMPORT_JOB = "promo-model.copy-import";
const ARTIFACT = "modules/promo-studio/model/artifacts/copy-import.json.gz";
const BATCH = 25;
const MAX_LISTED = 300;

/** The bundled copy (read from disk at run time: it is gzip, too large to bundle). */
export function loadCopyImport(start = process.cwd()): CopyImportEntry[] {
  let dir = start;
  for (let i = 0; i < 6; i += 1) {
    const file = path.join(dir, ARTIFACT);
    if (existsSync(file)) {
      const parsed = JSON.parse(gunzipSync(readFileSync(file)).toString("utf8")) as { entries: CopyImportEntry[] };
      return parsed.entries;
    }
    dir = path.dirname(dir);
  }
  throw new Error(`${ARTIFACT} was not found.`);
}

const versionSource = (source: CopyImportSource) => (source === "testbed_full" ? "testbed_import" : "catalog_import");

type DupIndex = {
  /** dedupe textHash → a live promo id. */
  hashes: Map<string, string>;
  /** Every code key on a live promo (promo_codes of any kind, promos.promo_code). */
  codes: Set<string>;
  /** Console-brand and owner-organization promos for near-duplicate flags. */
  near: { id: string; orgId: string; title: string; sketch: number[] }[];
};

/** One pass over every live promo (platform read, in pages): what dedupe.ts compares on. */
async function buildDupIndex(consoleBrandId: string | null, ownerOrgId: string | null): Promise<DupIndex> {
  const index: DupIndex = { hashes: new Map(), codes: new Set(), near: [] };
  let cursor: string | null = null;
  for (;;) {
    // "Does a promo already own this code or text" includes drafts (an import never makes a second promo for a draft's
    // code); drafts are left out of the near-duplicate flags below.
    // draft-promos: includes drafts on purpose (see above).
    const page: { id: string; lifecycle: string; organizationId: string; brandId: string; title: string; promoCode: string | null; sourceText: string; versions: { text: string }[]; codes: { codeKey: string }[] }[] = await platformTx((tx) =>
      tx.promo.findMany({
        where: { deletedAt: null, mergedIntoId: null },
        orderBy: { id: "asc" },
        take: 100,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        select: { id: true, lifecycle: true, organizationId: true, brandId: true, title: true, promoCode: true, sourceText: true, versions: { select: { text: true } }, codes: { select: { codeKey: true } } },
      }),
    );
    if (!page.length) break;
    cursor = page[page.length - 1]!.id;
    for (const p of page) {
      for (const c of p.codes) index.codes.add(c.codeKey);
      for (const k of promoCodeKeys(p.promoCode)) index.codes.add(k);
      let longest = "";
      for (const text of [p.sourceText, ...p.versions.map((v) => v.text)]) {
        if (!text?.trim()) continue;
        const cleaned = dedupeText(text);
        const hash = textHash(cleaned);
        if (hash && !index.hashes.has(hash)) index.hashes.set(hash, p.id);
        if (cleaned.length > longest.length) longest = cleaned;
      }
      if (!isDraftPromo(p) && (p.brandId === consoleBrandId || p.organizationId === ownerOrgId)) {
        index.near.push({ id: p.id, orgId: p.organizationId, title: p.title, sketch: textHash(longest) ? sketchOf(shingles(longest)) : [] });
      }
    }
  }
  return index;
}

/** Exact similarity with a promo's longest copy (re-read: the index keeps sketches only). */
async function exactSimilarity(promoId: string, set: Set<number>): Promise<number> {
  const row = await platformTx((tx) => tx.promo.findUnique({ where: { ...NOT_DRAFT_PROMO, id: promoId }, select: { sourceText: true, versions: { select: { text: true } } } }));
  let best = 0;
  for (const text of [row?.sourceText ?? "", ...(row?.versions.map((v) => v.text) ?? [])]) {
    const cleaned = dedupeText(text);
    if (textHash(cleaned)) best = Math.max(best, jaccard(set, shingles(cleaned)));
  }
  return best;
}

type Canonical = {
  id: string;
  /** A draft promo owns its code too: the import skips it (never adds copy to a draft, never makes a second promo). */
  lifecycle: string;
  organizationId: string;
  brandId: string;
  title: string;
  filename: string | null;
  promoCode: string | null;
  sourceText: string;
  mailMonth: Date | null;
  currentVersionId: string | null;
  versions: { copyHash: string; text: string; isPrimary: boolean }[];
};

/** Creative promos for these code keys, merges followed to the surviving promo. */
async function findCreativePromos(keys: string[]): Promise<Map<string, { promos: Canonical[]; merged: number; gone: number }>> {
  return platformTx(async (tx) => {
    const rows = await tx.promoCode.findMany({ where: { kind: "creative", codeKey: { in: keys } }, select: { codeKey: true, promoId: true } });
    const select = {
      id: true, lifecycle: true, organizationId: true, brandId: true, title: true, filename: true, promoCode: true, sourceText: true, mailMonth: true, currentVersionId: true,
      deletedAt: true, mergedIntoId: true, copiedFromId: true, versions: { select: { copyHash: true, text: true, isPrimary: true } },
    } as const;
    const out = new Map<string, { promos: Canonical[]; merged: number; gone: number }>();
    for (const key of keys) {
      const found = new Map<string, Canonical & { copiedFromId: string | null }>();
      let merged = 0;
      let gone = 0;
      for (const r of rows.filter((x) => x.codeKey === key)) {
        // draft-promos: `select` reads lifecycle; a code held by a draft is skipped by the caller, never re-created.
        let promo = await tx.promo.findUnique({ where: { id: r.promoId }, select });
        if (promo?.mergedIntoId) merged++;
        // draft-promos: following merges, as above.
        for (let i = 0; i < 20 && promo?.mergedIntoId; i += 1) promo = await tx.promo.findUnique({ where: { id: promo.mergedIntoId }, select });
        if (!promo || promo.deletedAt || promo.mergedIntoId) {
          gone++;
          continue;
        }
        found.set(promo.id, promo);
      }
      // A console copy (copied_from_id) of a promo that also has the code is the same promo.
      const all = [...found.values()];
      const originals = all.filter((p) => !p.copiedFromId);
      out.set(key, { promos: originals.length ? originals : all, merged, gone });
    }
    return out;
  });
}

const emptyResult = (dryRun: boolean, entries: number): CopyImportResult => ({
  dryRun, entries, matched: 0, followedMerges: 0, versionsAdded: 0, promosCreated: 0, flagsOpened: 0,
  skippedSameText: 0, skippedDifferentText: 0, skippedNoPull: 0, skippedMerged: 0, skippedAmbiguous: 0, skippedCodeElsewhere: 0, skippedDraftCode: 0, skippedDuplicateText: 0,
  byOrganization: {}, toConsole: { internal: 0, external: 0, affiliate: 0 }, byRule: { sales: 0, prefix: 0, none: 0 },
  errors: 0, bySource: {}, differentTextCodes: [], codeElsewhereCodes: [], duplicateTextCodes: [], errorMessages: [], versionIds: [], promoIds: [],
});

const list = (arr: string[], value: string) => {
  if (arr.length < MAX_LISTED) arr.push(value);
};

/** Another copy import holds the job lock. */
export class CopyImportBusyError extends Error {}

/**
 * Run `fn` while holding the job's advisory lock: a transaction-level lock (pg_try_advisory_xact_lock) on a transaction
 * kept open for the run, so it is released even if the server dies. Refuses at once when another run holds it.
 */
async function withJobLock<T>(fn: () => Promise<T>): Promise<T> {
  let release!: () => void;
  const finished = new Promise<void>((resolve) => (release = resolve));
  let signal!: (got: boolean) => void;
  const acquired = new Promise<boolean>((resolve) => (signal = resolve));
  const holder = rawPrisma()
    .$transaction(
      async (tx) => {
        const [row] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT pg_try_advisory_xact_lock(hashtext(${COPY_IMPORT_JOB})) AS ok`;
        signal(Boolean(row?.ok));
        if (row?.ok) await finished;
      },
      { maxWait: 30_000, timeout: 3 * 60 * 60_000 },
    )
    .then(
      () => null,
      (error: unknown) => error,
    );
  const got = await Promise.race([acquired, holder.then((error) => (error ? Promise.reject(error) : false))]);
  if (!got) {
    await holder;
    throw new CopyImportBusyError("The copy import is already running. Try again when it has finished.");
  }
  try {
    return await fn();
  } finally {
    release();
    await holder;
  }
}

export type CopyImportOptions = {
  dryRun: boolean;
  /** The bundle (default: the artifact). */
  entries?: CopyImportEntry[];
  /** Tests: the console workspace and owner organization to use instead of the ones found by slug. */
  consoleOrganizationId?: string;
  ownerOrganizationId?: string | null;
  actorId?: string | null;
  /** Tests: called inside a creation transaction after each step (throwing rolls the whole promo back). */
  onStep?: (step: "promo" | "code" | "version") => void | Promise<void>;
};

/** Run the copy import (or its dry run), one at a time. Returns counts and ids only, never copy. */
export async function runCopyImport(options: CopyImportOptions): Promise<CopyImportResult> {
  return withJobLock(() => importCopy(options));
}

const AUDIT_META = { source: "copy_import" } as const;
const audit = (organizationId: string, actorId: string | null, action: string, targetType: string, targetId: string) =>
  appendOrgAudit(organizationId, { actorId, action, targetType, targetId, metadata: AUDIT_META }).catch((error: unknown) => console.error("[promo-model] copy import: audit failed", error));

async function importCopy(options: CopyImportOptions): Promise<CopyImportResult> {
  const actorId = options.actorId ?? null;
  const dryRun = options.dryRun;
  const all = options.entries ?? loadCopyImport();
  // One entry per code key (the bundle already is; the first wins).
  const entries = [...new Map(all.map((e) => [normalizeCode(e.codeKey || e.code), { ...e, codeKey: normalizeCode(e.codeKey || e.code) }])).values()].filter((e) => e.codeKey && e.text.trim());
  const result = emptyResult(dryRun, entries.length);
  const bump = (source: string, field: "versionsAdded" | "promosCreated") => {
    const s = (result.bySource[source] ??= { versionsAdded: 0, promosCreated: 0 });
    s[field]++;
  };

  // The console workspace (never created by a dry run) and the owner organization.
  const orgs = await platformTx((tx) => tx.organization.findMany({ where: { slug: { in: [CONSOLE_SLUG, OWNER_SLUG] } }, select: { id: true, slug: true } }));
  let consoleOrgId = options.consoleOrganizationId ?? orgs.find((o) => o.slug === CONSOLE_SLUG)?.id ?? null;
  const ownerOrgId = options.ownerOrganizationId !== undefined ? options.ownerOrganizationId : (orgs.find((o) => o.slug === OWNER_SLUG)?.id ?? null);
  const consoleBrandId = async (): Promise<string | null> => {
    if (!consoleOrgId) return null;
    const brand = await platformTx((tx) => tx.brand.findFirst({ where: { organizationId: consoleOrgId! }, orderBy: { createdAt: "asc" }, select: { id: true } }));
    return brand?.id ?? null;
  };
  let brandId = await consoleBrandId();

  // Codes with measured results.
  const pulls = await platformTx((tx) => tx.promoPull.findMany({ where: { codeKey: { in: entries.map((e) => e.codeKey) } }, select: { codeKey: true, mailMonth: true } }));
  const pullMonth = new Map<string, Date | null>();
  for (const p of pulls) {
    const before = pullMonth.get(p.codeKey);
    if (!before || (p.mailMonth && p.mailMonth < before)) pullMonth.set(p.codeKey, p.mailMonth ?? before ?? null);
  }

  // Where a new promo goes (codes with results only): sales rows, then the pub-code prefix, then the console.
  let placing: PlacementContext | null = null;
  const placeOf = async (codeKey: string) => {
    placing ??= await loadPlacementContext(await loadRegistryIndex({ fresh: true }), entries.filter((e) => pullMonth.has(e.codeKey)).map((e) => e.codeKey));
    return { place: placeCode(codeKey, placing), orgs: placing.orgs, index: placing.index };
  };

  let dup: DupIndex | null = null;
  const touched = new Map<string, { hash: string; text: string }>();
  for (let start = 0; start < entries.length; start += BATCH) {
    const batch = entries.slice(start, start + BATCH);
    const creative = await findCreativePromos(batch.map((e) => e.codeKey));
    for (const entry of batch) {
      try {
        const found = creative.get(entry.codeKey)!;
        const meta = (p: { promoCode: string | null; filename: string | null; title: string }) => ({ promoCode: p.promoCode, fileName: p.filename, title: p.title });
        const sameAs = textHash(dedupeText(entry.text));

        // A draft promo (a promo project's promo before launch) holds the code: nothing is added or created.
        if (found.promos.some((p) => isDraftPromo(p))) {
          result.skippedDraftCode++;
          list(result.codeElsewhereCodes, entry.code);
          continue;
        }
        if (found.promos.length > 1) {
          result.skippedAmbiguous++;
          continue;
        }
        if (found.promos.length === 1) {
          // An existing promo: add the copy only when it has none.
          const promo = found.promos[0]!;
          result.matched++;
          if (found.merged) result.followedMerges++;
          const hash = copyHash(cleanForModel(entry.text, meta(promo)) || entry.text);
          // Two codes of one promo (a merge) in this run: the first one's copy counts as the promo's copy.
          const earlier = touched.get(promo.id);
          const texts = [
            ...(earlier ? [{ copyHash: earlier.hash, text: earlier.text, isPrimary: true }] : []),...promo.versions.filter((v) => v.text.trim()), ...(promo.sourceText.trim() ? [{ copyHash: copyHash(cleanForModel(promo.sourceText, meta(promo)) || promo.sourceText), text: promo.sourceText, isPrimary: false }] : [])];
          if (texts.length) {
            const same = texts.some((v) => v.copyHash === hash || (sameAs && textHash(dedupeText(v.text)) === sameAs));
            if (same) result.skippedSameText++;
            else {
              result.skippedDifferentText++;
              list(result.differentTextCodes, entry.code);
            }
            continue;
          }
          // Counted only once written (or, in a dry run, once decided).
          const counted = () => {
            bump(entry.source, "versionsAdded");
            result.versionsAdded++;
            touched.set(promo.id, { hash, text: entry.text });
          };
          if (dryRun) {
            counted();
            continue;
          }
          const primary = !promo.versions.some((v) => v.isPrimary);
          // The version and its current-version link: one transaction.
          const version = await withOrgContext(rawPrisma(), promo.organizationId, async (tx) => {
            const v = await tx.promoVersion.create({
              data: {
                organizationId: promo.organizationId, brandId: promo.brandId, promoId: promo.id, label: primary ? "Primary copy" : "Imported copy", status: "live",
                source: versionSource(entry.source), text: entry.text, copyHash: hash, wordCount: wordCount(entry.text), isPrimary: primary, mailMonth: promo.mailMonth,
              },
              select: { id: true },
            });
            await options.onStep?.("version");
            if (!promo.currentVersionId) await tx.promo.updateMany({ where: { id: promo.id, organizationId: promo.organizationId, currentVersionId: null }, data: { currentVersionId: v.id } });
            return v;
          });
          counted();
          await audit(promo.organizationId, actorId, "promo_version.created", "promo_version", version.id);
          list(result.versionIds, version.id);
          continue;
        }
        if (found.gone) {
          result.skippedMerged++;
          continue;
        }

        // No promo for the code.
        if (!pullMonth.has(entry.codeKey)) {
          result.skippedNoPull++;
          continue;
        }
        dup ??= await buildDupIndex(brandId, ownerOrgId);
        if (dup.codes.has(entry.codeKey)) {
          result.skippedCodeElsewhere++;
          list(result.codeElsewhereCodes, entry.code);
          continue;
        }
        if (sameAs && dup.hashes.has(sameAs)) {
          result.skippedDuplicateText++;
          list(result.duplicateTextCodes, entry.code);
          continue;
        }
        // Near duplicates: created, and flagged for a person (dedupe's near_text and same_title).
        const cleaned = dedupeText(entry.text);
        const set = sameAs ? shingles(cleaned) : null;
        const sketch = set ? sketchOf(set) : [];
        const title = (entry.title?.trim() || entry.code).slice(0, 200);
        const flags: { otherId: string; otherOrgId: string; rule: string; score: number | null }[] = [];
        for (const other of dup.near) {
          let rule: string | null = null;
          let score: number | null = null;
          if (set && other.sketch.length && sketchJaccard(sketch, other.sketch) >= NEAR_MIN - 0.15) {
            score = await exactSimilarity(other.id, set);
            if (score >= NEAR_MIN) rule = "near_text";
          }
          const t = normalizeTitle(title);
          if (!rule && t.length >= 3 && t === normalizeTitle(other.title)) rule = "same_title";
          if (rule) flags.push({ otherId: other.id, otherOrgId: other.orgId, rule, score: score == null ? null : Math.round(score * 1000) / 1000 });
        }
        const codes = dup.codes;
        const { place, orgs: orgInfo, index } = await placeOf(entry.codeKey);
        const orgName = place.organizationId ? (orgInfo.get(place.organizationId)?.name ?? place.organizationId) : null;
        const counted = () => {
          bump(entry.source, "promosCreated");
          result.promosCreated++;
          result.flagsOpened += flags.length;
          if (orgName) result.byOrganization[orgName] = (result.byOrganization[orgName] ?? 0) + 1;
          else result.toConsole[place.ownership]++;
          result.byRule[place.rule]++;
          codes.add(entry.codeKey);
        };
        if (dryRun) {
          counted();
          if (sameAs) dup.hashes.set(sameAs, `dry-run:${entry.codeKey}`);
          continue;
        }

        let orgId: string;
        let brand: string;
        if (place.organizationId && place.brandId) {
          orgId = place.organizationId;
          brand = place.brandId;
        } else {
          if (!consoleOrgId) consoleOrgId = await ensureConsoleOrganization();
          brandId ??= await consoleBrandId();
          if (!brandId) throw new Error("The console workspace has no brand.");
          orgId = consoleOrgId;
          brand = brandId;
        }
        const ownership = place.organizationId ? "internal" : place.ownership;
        // Only links the owner organization may see (another organization's hidden publisher never links).
        const visible = orgRegistry(index, orgId);
        const publicationRefId = place.publicationId && visible.publicationById.has(place.publicationId) ? place.publicationId : null;
        const publisherRefId = place.publisherId && visible.publisherById.has(place.publisherId) ? place.publisherId : null;
        // Promo, creative code, version and current-version link: one transaction (all or nothing). A system job: exempt
        // from "every new promo needs a publisher and a guru" (checkNewPromoLinks); it links what the data gives and leaves
        // the rest to Needs mapping and Unlinked promo fields. The entry's publisher text is never stored on the promo: it
        // is only a hint to linkPromoRegistry below.
        const { promo, version } = await withOrgContext(rawPrisma(), orgId, async (tx) => {
          const created = await tx.promo.create({
            data: {
              organizationId: orgId, brandId: brand, title, inputType: "text", sourceText: entry.text, promoCode: entry.code,
              ownership, source: `import:${entry.source}`, mailMonth: pullMonth.get(entry.codeKey) ?? null,
              publisherRefId, publicationRefId, registryLinkSource: publisherRefId || publicationRefId ? "auto" : null,
            },
            select: { id: true, promoCode: true, filename: true, title: true },
          });
          await options.onStep?.("promo");
          await tx.promoCode.create({ data: { organizationId: orgId, promoId: created.id, kind: "creative", code: entry.code.slice(0, 80), codeKey: entry.codeKey, source: "copy_import" } });
          await options.onStep?.("code");
          const v = await tx.promoVersion.create({
            data: {
              organizationId: orgId, brandId: brand, promoId: created.id, label: "Primary copy", status: "live", source: versionSource(entry.source), text: entry.text,
              copyHash: copyHash(cleanForModel(entry.text, meta(created)) || entry.text), wordCount: wordCount(entry.text), isPrimary: true, mailMonth: pullMonth.get(entry.codeKey) ?? null,
            },
            select: { id: true },
          });
          await options.onStep?.("version");
          await tx.promo.updateMany({ where: { id: created.id, organizationId: orgId }, data: { currentVersionId: v.id } });
          return { promo: created, version: v };
        });
        counted();
        await audit(orgId, actorId, "promo.created", "promo", promo.id);
        await audit(orgId, actorId, "promo_version.created", "promo_version", version.id);
        if (sameAs) dup.hashes.set(sameAs, promo.id);
        dup.near.push({ id: promo.id, orgId, title, sketch });
        for (const f of flags) {
          const [left, right] = promo.id < f.otherId ? [promo.id, f.otherId] : [f.otherId, promo.id];
          const [leftOrgId, rightOrgId] = left === promo.id ? [orgId, f.otherOrgId] : [f.otherOrgId, orgId];
          await platformTx((tx) =>
            tx.promoDuplicateFlag.createMany({ data: [{ leftPromoId: left, rightPromoId: right, leftOrgId, rightOrgId, rule: f.rule, score: f.score, reason: `Possible duplicate (${f.rule}), found by the copy import.` }], skipDuplicates: true }),
          );
        }
        await linkPromoRegistry(promo.id, { publisher: entry.publisher ?? null }, { reteach: false }).catch((error: unknown) => console.error("[promo-model] copy import: registry link failed", error));
        list(result.promoIds, promo.id);
        list(result.versionIds, version.id);
      } catch (error) {
        result.errors++;
        list(result.errorMessages, `${entry.code}: ${(error instanceof Error ? error.message : String(error)).slice(0, 300)}`);
      }
    }
  }

  if (!dryRun) {
    const { versionIds, promoIds, ...counts } = result;
    await appendPlatformAudit({
      actorId, action: "promo_model.copy_import", targetType: "job", targetId: COPY_IMPORT_JOB,
      metadata: { ...counts, versionIds, promoIds },
    });
  }
  return result;
}
