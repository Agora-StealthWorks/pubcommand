import { appendPlatformAudit, createPrismaClient, platformTx, type Prisma } from "@pubcommand/db";
import { promoCodeKeys } from "../../../../../modules/promo-studio/performance";
import { ensureConsoleOrganization } from "@/lib/console-workspace";
import { CONSOLE_SLUG, isCreativeCodeKey, normalizeTitle } from "./dedupe";
import { autoLinksFromPublication, publicationFromCreativeCode, resolvePromoType, type RegistryIndex } from "./registry-core";
import { loadRegistryIndex, orgRegistry } from "./registry-links";

/**
 * Promo Model: a promo record for every mailed promo with results (job promo-model.results-records; docs/PROMO-MODEL.md,
 * "A record for every promo with results").
 *
 * Reporting's same-list results (promo_pulls) cover creative codes that never got a promo record. For each such code:
 * - Match: promo_codes kind creative by code_key, following merged_into_id to the surviving promo. A code with a live
 *   record is skipped; a code whose records are all merged into deleted promos is skipped too. dedupe.ts's code rule:
 *   a code that is on another live promo (any promo_codes kind, or promos.promo_code) is skipped for a person.
 * - Organization: the creative code's pub code (registry-core publicationFromCreativeCode, the longest registry pub
 *   code it starts with) → the publication's linked organization, else its publisher's.
 * - Brand: the publication's Publication Setup brand, else its linked brand, else the brand its registry brand
 *   (ispy_brands) links to, else the organization's first brand; always a brand of that organization.
 * - No organization: the console workspace, ownership "external" for a competitor or affiliate publisher (the market
 *   library), "internal" otherwise (unknown publishers are left for a person, as dedupe does).
 * - One promo per code, in one transaction: title = the creative code (never a copy of the publication's name), a creative promo_codes row, publisher and
 *   publication links (and the publication's gurus) from the registry, the type from the pull's bucket (resolved the
 *   usual way: the publication's funnel wins), the mail month from the pull, no versions (the promo shows
 *   "Copy needed"), an org audit row (promo.created, source results_records). Same-title promos in the organization are
 *   flagged in promo_duplicate_flags, never merged. Never scores and never calls an LLM.
 * The whole run holds an advisory lock; a second run creates nothing (idempotent); a dry run decides the same way and
 * writes nothing. A platform audit row sums up each real run.
 */

export const RESULTS_RECORDS_JOB = "promo-model.results-records";
const LOCK = "promo-model.results-records";
const MAX_LISTED = 300;

export type ResultsRecordsResult = {
  dryRun: boolean;
  busy?: boolean;
  /** Creative codes with a promo_pulls row. */
  codes: number;
  /** Codes that already have a live promo record (directly or through a merge). */
  hasRecord: number;
  followedMerges: number;
  /** Every record of the code was merged into a promo that is gone, or deleted. */
  skippedMerged: number;
  /** No creative record, but the code is on another live promo (an alias, promos.promo_code): a person decides. */
  skippedCodeElsewhere: number;
  /** Not a creative code (too short, no digits, TBD…). */
  skippedNotCreative: number;
  created: number;
  /** Created in a mapped organization, by organization name. */
  byOrganization: Record<string, number>;
  /** Created in the console workspace (no organization found), by ownership. */
  toConsole: { internal: number; external: number };
  /** Same-title pairs flagged for a person. */
  flagged: number;
  errors: number;
  errorMessages: string[];
  codeElsewhereCodes: string[];
  promoIds: string[];
};

type PullFacts = { codeKey: string; code: string; buckets: Set<string>; mailMonth: Date | null; firstSale: Date | null };
type PublicationExtra = { id: string; linkedOrganizationId: string | null; linkedBrandId: string | null; calendarBrandId: string | null; calendarOrgId: string | null; ispyBrandLinkedBrandId: string | null };
type OrgInfo = { id: string; name: string; brandIds: string[] };

export type ResultsRecordsOptions = {
  dryRun: boolean;
  actorId?: string | null;
  /** Tests: only these code keys, and this console workspace instead of the one found by slug. */
  codeKeys?: string[];
  consoleOrganizationId?: string;
};

const firstOfMonth = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
const list = (arr: string[], value: string) => {
  if (arr.length < MAX_LISTED) arr.push(value);
};

/** Codes with results, one entry per code key: its raw code, buckets, earliest mail month and first sale. */
async function loadPullFacts(only?: string[]): Promise<Map<string, PullFacts>> {
  const rows = await platformTx((tx) =>
    tx.promoPull.findMany({
      where: only ? { codeKey: { in: only } } : {},
      orderBy: [{ codeKey: "asc" }, { computedAt: "asc" }],
      select: { codeKey: true, creativeCode: true, bucket: true, mailMonth: true, firstSale: true },
    }),
  );
  const out = new Map<string, PullFacts>();
  for (const r of rows) {
    const f = out.get(r.codeKey) ?? { codeKey: r.codeKey, code: r.creativeCode.trim() || r.codeKey, buckets: new Set<string>(), mailMonth: null, firstSale: null };
    f.buckets.add(r.bucket);
    if (r.mailMonth && (!f.mailMonth || r.mailMonth < f.mailMonth)) f.mailMonth = r.mailMonth;
    if (r.firstSale && (!f.firstSale || r.firstSale < f.firstSale)) f.firstSale = r.firstSale;
    out.set(r.codeKey, f);
  }
  return out;
}

/** For each code key: whether a live creative record exists (following merges), or all its records are gone. */
async function creativeRecords(keys: string[]): Promise<Map<string, { live: boolean; merged: boolean; gone: boolean }>> {
  const out = new Map<string, { live: boolean; merged: boolean; gone: boolean }>();
  if (!keys.length) return out;
  return platformTx(async (tx) => {
    const rows = await tx.promoCode.findMany({ where: { kind: "creative", codeKey: { in: keys } }, select: { codeKey: true, promoId: true } });
    // The promos and every promo they were merged into, loaded in batches (one query per merge depth), followed in memory.
    const byId = new Map<string, { id: string; mergedIntoId: string | null; deletedAt: Date | null }>();
    let wanted = [...new Set(rows.map((r) => r.promoId))];
    for (let depth = 0; depth < 20 && wanted.length; depth += 1) {
      const found = await tx.promo.findMany({ where: { id: { in: wanted } }, select: { id: true, mergedIntoId: true, deletedAt: true } });
      for (const p of found) byId.set(p.id, p);
      wanted = [...new Set(found.map((p) => p.mergedIntoId).filter((id): id is string => Boolean(id) && !byId.has(id!)))];
    }
    for (const r of rows) {
      const state = out.get(r.codeKey) ?? { live: false, merged: false, gone: false };
      let promo = byId.get(r.promoId) ?? null;
      if (promo?.mergedIntoId) state.merged = true;
      for (let i = 0; i < 20 && promo?.mergedIntoId; i += 1) promo = byId.get(promo.mergedIntoId) ?? null;
      if (promo && !promo.deletedAt && !promo.mergedIntoId) state.live = true;
      else state.gone = true;
      out.set(r.codeKey, state);
    }
    return out;
  });
}

/** Every code key on a live promo (promo_codes of any kind, promos.promo_code) and live titles per organization. */
async function liveCodesAndTitles(): Promise<{ codes: Set<string>; titles: Map<string, Map<string, string>> }> {
  const codes = new Set<string>();
  const titles = new Map<string, Map<string, string>>();
  let cursor: string | null = null;
  for (;;) {
    const page: { id: string; organizationId: string; title: string; promoCode: string | null; codes: { codeKey: string }[] }[] = await platformTx((tx) =>
      tx.promo.findMany({
        where: { deletedAt: null, mergedIntoId: null },
        orderBy: { id: "asc" },
        take: 500,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        select: { id: true, organizationId: true, title: true, promoCode: true, codes: { select: { codeKey: true } } },
      }),
    );
    if (!page.length) break;
    cursor = page[page.length - 1]!.id;
    for (const p of page) {
      for (const c of p.codes) codes.add(c.codeKey);
      for (const k of promoCodeKeys(p.promoCode)) codes.add(k);
      const t = normalizeTitle(p.title);
      if (t.length >= 3) {
        const m = titles.get(p.organizationId) ?? new Map<string, string>();
        if (!m.has(t)) m.set(t, p.id);
        titles.set(p.organizationId, m);
      }
    }
  }
  return { codes, titles };
}

/** Publication links the registry index does not carry (organization, brands, Publication Setup), and organizations. */
async function loadMappingFacts(publicationIds: string[]): Promise<{ extra: Map<string, PublicationExtra>; orgs: Map<string, OrgInfo> }> {
  return platformTx(async (tx) => {
    const pubs = publicationIds.length
      ? await tx.ispyPublication.findMany({
          where: { id: { in: publicationIds } },
          select: { id: true, linkedOrganizationId: true, linkedBrandId: true, linkedCalendarPublicationId: true, brand: { select: { linkedBrandId: true } } },
        })
      : [];
    const calIds = pubs.map((p) => p.linkedCalendarPublicationId).filter((x): x is string => Boolean(x));
    const cals = calIds.length ? await tx.calendarPublication.findMany({ where: { id: { in: calIds } }, select: { id: true, organizationId: true, brandId: true } }) : [];
    const calById = new Map(cals.map((c) => [c.id, c]));
    const extra = new Map<string, PublicationExtra>(
      pubs.map((p) => {
        const cal = p.linkedCalendarPublicationId ? calById.get(p.linkedCalendarPublicationId) : undefined;
        return [p.id, { id: p.id, linkedOrganizationId: p.linkedOrganizationId, linkedBrandId: p.linkedBrandId, calendarBrandId: cal?.brandId ?? null, calendarOrgId: cal?.organizationId ?? null, ispyBrandLinkedBrandId: p.brand?.linkedBrandId ?? null }];
      }),
    );
    const orgRows = await tx.organization.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true, brands: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true } } },
    });
    const orgs = new Map<string, OrgInfo>(orgRows.map((o) => [o.id, { id: o.id, name: o.name, brandIds: o.brands.map((b) => b.id) }]));
    return { extra, orgs };
  });
}

export type Placement = {
  organizationId: string | null;
  brandId: string | null;
  ownership: "internal" | "external";
  publicationId: string | null;
  publisherId: string | null;
  /** How the organization was found. */
  via: "publication" | "publisher" | "console";
};

/** Where a code's promo belongs (pure, given the registry and the mapping facts). */
export function placeCode(codeKey: string, index: RegistryIndex, extra: ReadonlyMap<string, PublicationExtra>, orgs: ReadonlyMap<string, OrgInfo>): Placement {
  const publicationId = publicationFromCreativeCode(index, codeKey, index.publishers.map((p) => p.id));
  const publication = publicationId ? index.publicationById.get(publicationId) : undefined;
  const publisher = publication ? index.publisherById.get(publication.publisherId) : undefined;
  const ext = publicationId ? extra.get(publicationId) : undefined;
  const live = (id: string | null | undefined) => (id && orgs.has(id) ? id : null);
  const fromPublication = live(ext?.linkedOrganizationId);
  const organizationId = fromPublication ?? live(publisher?.linkedOrganizationId);
  if (organizationId) {
    const brands = orgs.get(organizationId)!.brandIds;
    const inOrg = (id: string | null | undefined) => (id && brands.includes(id) ? id : null);
    const brandId =
      (ext?.calendarOrgId === organizationId ? inOrg(ext.calendarBrandId) : null) ?? inOrg(ext?.linkedBrandId) ?? inOrg(ext?.ispyBrandLinkedBrandId) ?? brands[0] ?? null;
    return { organizationId, brandId, ownership: "internal", publicationId: publication?.id ?? null, publisherId: publisher?.id ?? null, via: fromPublication ? "publication" : "publisher" };
  }
  const type = publisher?.type ?? "UNKNOWN";
  return {
    organizationId: null,
    brandId: null,
    ownership: type === "COMPETITOR" || type === "AFFILIATE" ? "external" : "internal",
    publicationId: publication?.id ?? null,
    publisherId: publisher?.id ?? null,
    via: "console",
  };
}

const emptyResult = (dryRun: boolean): ResultsRecordsResult => ({
  dryRun, codes: 0, hasRecord: 0, followedMerges: 0, skippedMerged: 0, skippedCodeElsewhere: 0, skippedNotCreative: 0, created: 0,
  byOrganization: {}, toConsole: { internal: 0, external: 0 }, flagged: 0, errors: 0, errorMessages: [], codeElsewhereCodes: [], promoIds: [],
});

/** Run the job (or its dry run) under the advisory lock. Returns counts and ids only. */
/** The database URL with a one-connection pool: the session advisory lock lives on that one connection. */
function singleConnectionUrl(url = process.env.DATABASE_URL ?? ""): string | undefined {
  if (!url) return undefined;
  const u = new URL(url);
  u.searchParams.set("connection_limit", "1");
  return u.toString();
}

/**
 * Run the job (or its dry run) under a session advisory lock held on one dedicated connection for the whole run (no
 * long transaction); a second run while one holds it returns `busy`. The lock is released in finally.
 */
export async function runResultsRecords(options: ResultsRecordsOptions): Promise<ResultsRecordsResult> {
  const lockClient = createPrismaClient(singleConnectionUrl());
  try {
    const [row] = await lockClient.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_lock(hashtext(${LOCK})) AS locked`;
    if (!row?.locked) return { ...emptyResult(options.dryRun), busy: true };
    try {
      return await createRecords(options);
    } finally {
      await lockClient.$queryRaw`SELECT pg_advisory_unlock(hashtext(${LOCK}))`.catch(() => undefined);
    }
  } finally {
    await lockClient.$disconnect().catch(() => undefined);
  }
}

async function createRecords(options: ResultsRecordsOptions): Promise<ResultsRecordsResult> {
  const dryRun = options.dryRun;
  const result = emptyResult(dryRun);
  const facts = await loadPullFacts(options.codeKeys);
  result.codes = facts.size;
  const keys = [...facts.keys()];
  const records = await creativeRecords(keys);
  const { codes: liveCodes, titles } = await liveCodesAndTitles();
  const index = await loadRegistryIndex({ fresh: true });

  // Decide every code first (pure), then write.
  const todo: PullFacts[] = [];
  const allPublishers = index.publishers.map((p) => p.id);
  const publicationIds = new Set<string>();
  for (const key of keys) {
    const f = facts.get(key)!;
    const rec = records.get(key);
    if (rec?.live) {
      result.hasRecord++;
      if (rec.merged) result.followedMerges++;
      continue;
    }
    if (rec?.gone) {
      result.skippedMerged++;
      continue;
    }
    if (!isCreativeCodeKey(key)) {
      result.skippedNotCreative++;
      continue;
    }
    if (liveCodes.has(key)) {
      result.skippedCodeElsewhere++;
      list(result.codeElsewhereCodes, f.code);
      continue;
    }
    todo.push(f);
    const pub = publicationFromCreativeCode(index, key, allPublishers);
    if (pub) publicationIds.add(pub);
  }
  const { extra, orgs } = await loadMappingFacts([...publicationIds]);

  let consoleOrgId = options.consoleOrganizationId ?? (await platformTx((tx) => tx.organization.findFirst({ where: { slug: CONSOLE_SLUG }, select: { id: true } })))?.id ?? null;
  const consoleBrand = async (): Promise<string | null> => {
    if (!consoleOrgId) return null;
    const brand = await platformTx((tx) => tx.brand.findFirst({ where: { organizationId: consoleOrgId! }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true } }));
    return brand?.id ?? null;
  };
  let consoleBrandId: string | null = null;

  for (const f of todo) {
    try {
      const place = placeCode(f.codeKey, index, extra, orgs);
      // The creative code only: the page reads the publication's name from its link (one record per real thing).
      const title = f.code.slice(0, 200);
      const bucket = f.buckets.size === 1 ? [...f.buckets][0]! : null;
      const promoType = bucket === "back_end" ? "Back-end" : bucket === "front_end" ? "Front-end" : null;
      const mailMonth = f.mailMonth ?? (f.firstSale ? firstOfMonth(f.firstSale) : null);
      const orgName = place.organizationId ? orgs.get(place.organizationId)!.name : null;

      let organizationId = place.organizationId;
      let brandId = place.brandId;
      if (!organizationId) {
        if (!dryRun) {
          consoleOrgId ??= await ensureConsoleOrganization();
          consoleBrandId ??= await consoleBrand();
        }
        organizationId = consoleOrgId;
        brandId = consoleBrandId;
      }
      const sameTitle = organizationId ? titles.get(organizationId)?.get(normalizeTitle(title)) ?? null : null;

      result.created++;
      if (place.organizationId) result.byOrganization[orgName!] = (result.byOrganization[orgName!] ?? 0) + 1;
      else result.toConsole[place.ownership]++;
      if (sameTitle) result.flagged++;
      liveCodes.add(f.codeKey);
      if (dryRun) continue;
      if (!organizationId || !brandId) throw new Error("The organization has no brand.");

      // Only links the owner organization may see (another organization's hidden publisher never links).
      const visible = orgRegistry(index, organizationId);
      const publicationId = place.publicationId && visible.publicationById.has(place.publicationId) ? place.publicationId : null;
      const publisherId = place.publisherId && visible.publisherById.has(place.publisherId) ? place.publisherId : null;
      const guruIds = publicationId ? autoLinksFromPublication(visible, publicationId).guruIds : [];
      const type = resolvePromoType({ bucket: null, bucketSource: null, promoType }, publicationId ? visible.publicationById.get(publicationId)?.funnel : null);
      const orgId = organizationId;
      const ownership = place.organizationId ? "internal" : place.ownership;

      const promoId = await platformTx(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`promo-code:${f.codeKey}`}))`;
        // Raced with another writer (a person, the copy import): the code has a record now.
        const taken = await tx.promoCode.findFirst({ where: { codeKey: f.codeKey, promo: { deletedAt: null } }, select: { id: true } });
        if (taken) return null;
        // A system job: exempt from "every new promo needs a publisher and a guru" (checkNewPromoLinks); it links what
        // the creative code gives and leaves the rest to Needs mapping and Unlinked promo fields.
        const promo = await tx.promo.create({
          data: {
            organizationId: orgId, brandId: brandId!, title, inputType: "text", sourceText: "", promoCode: f.code, promoType, ownership,
            source: "results_records", mailMonth, bucket: type.bucket, bucketSource: type.source,
            publisherRefId: publisherId, publicationRefId: publicationId, registryLinkSource: publisherId || publicationId || guruIds.length ? "auto" : null,
          },
          select: { id: true },
        });
        await tx.promoCode.create({ data: { organizationId: orgId, promoId: promo.id, kind: "creative", code: f.code.slice(0, 80), codeKey: f.codeKey, source: "results_records" } });
        if (guruIds.length) await tx.promoGuru.createMany({ data: guruIds.map((guruId) => ({ organizationId: orgId, promoId: promo.id, guruId, source: "auto" })), skipDuplicates: true });
        if (sameTitle) {
          const [left, right] = promo.id < sameTitle ? [promo.id, sameTitle] : [sameTitle, promo.id];
          await tx.promoDuplicateFlag.createMany({
            data: [{ leftPromoId: left, rightPromoId: right, leftOrgId: orgId, rightOrgId: orgId, rule: "same_title", reason: "Possible duplicate (same title), found by the results records job." }],
            skipDuplicates: true,
          });
        }
        await tx.auditLog.create({
          data: {
            organizationId: orgId,
            actorId: options.actorId ?? null,
            action: "promo.created",
            targetType: "promo",
            targetId: promo.id,
            metadata: { source: "results_records", codeKey: f.codeKey, ownership, via: place.via, publicationId, bucket: type.bucket } as Prisma.InputJsonValue,
          },
        });
        return promo.id;
      });
      if (!promoId) {
        result.created--;
        if (place.organizationId) result.byOrganization[orgName!]!--;
        else result.toConsole[place.ownership]--;
        if (sameTitle) result.flagged--;
        result.hasRecord++;
        continue;
      }
      list(result.promoIds, promoId);
    } catch (error) {
      result.errors++;
      list(result.errorMessages, `${f.code}: ${(error instanceof Error ? error.message : String(error)).slice(0, 300)}`);
    }
  }

  if (!dryRun) {
    const { promoIds, ...counts } = result;
    await appendPlatformAudit({
      actorId: options.actorId ?? null, action: "promo_model.results_records", targetType: "job", targetId: RESULTS_RECORDS_JOB,
      metadata: { ...counts, promoIds } as unknown as Prisma.InputJsonValue,
    });
  }
  return result;
}
