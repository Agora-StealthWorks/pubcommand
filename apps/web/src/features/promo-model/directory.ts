/**
 * The Promo Directory (the Promo Analyzer's landing page): one row per promo, for the organization (Our promos), other
 * organizations' shared promos (Shared by other organizations), the market library (Market) or, in the console, the
 * complete collection. Server-only, read-only.
 *
 * listDirectory reads through collection.ts (platformTx with explicit filters: organization, brands, market, the
 * sharing rules). brandDirectoryRows / enrichRows (AI agents, Publications) read one brand. Never returns money
 * (revenue, orders, price): each row carries the real-results tier and the prediction band only.
 */
import MAIL_MONTHS from "../../../../../modules/promo-studio/model/artifacts/mail-months.json";
import { NOT_DRAFT_PROMO, platformTx, tenantDb } from "@pubcommand/db";
import { promoCodeKeys } from "../../../../../modules/promo-studio/performance";
import {
  filterRows, mailDateOf, optionsOf, pageRows, sortRows, tierOfRank,
  type DirectoryFilters, type DirectoryRow, type DirectoryScope, type DirectorySort,
} from "./directory-core";
import { hiddenFromViewer, loadRowFacts, readCollection, toDirectoryRows, type CollectionRow, visibilityOf } from "./collection";
import { currentPullMap, PULL_SELECT, pullFor, type PullRow } from "./directory-pulls";
import { readPlatformSharing } from "./sharing";
import { OWNER_VISIBLE } from "./visibility";
import { bucketOf, productOf } from "./pipeline";
import { loadReportingMailDates } from "./reporting-results";
import { cascadeOptions, publicationLabel, type RegistryIndex, type RegistryOptions } from "./registry-core";
import { loadPromoLinks, loadRegistryIndex, orgRegistry } from "./registry-links";
import type { PromoBand } from "./view-types";
import { isUngradedType, pickerTypes, typeLabel, ungradedReason } from "../publication-types/core";
import { loadPublicationTypes } from "../publication-types/store";

export * from "./directory-core";
export { currentPullMap, pullFor, type PullRow } from "./directory-pulls";

/** At most this many promos are read per scope (more than any brand or the market library holds today). */
const MAX_ROWS = 5000;

export type DirectoryResult = {
  rows: DirectoryRow[];
  /** Rows that match the search and filters (all pages). */
  total: number;
  page: number;
  pages: number;
  /** The scope actually shown (the console shows "all" for "ours"). */
  scope?: DirectoryScope;
  /** The platform sharing switch (shared scope only; false: the scope is empty). */
  sharing?: boolean;
  /**
   * Filter options, from every row of the scope; `registry`: the cascaded registry pickers (publisher, publication, guru);
   * `organizations` / `brands`: owner pickers (the console; brands for the organization's own promos).
   */
  options: { publishers: string[]; publications: string[]; registry?: RegistryOptions; organizations?: DirectoryOption[]; brands?: DirectoryOption[]; types?: DirectoryOption[] };
};

/** A promo before enrichment: the fields the directory needs, plus the ids it looks up. */
type BaseRow = Omit<DirectoryRow, "mailDate" | "tier" | "prediction" | "pull"> & {
  codeKey: string | null;
  /** Every code key of the promo (creative code first, then promos.promo_code): its Reporting mail dates. */
  codeKeys: string[];
  predictionId: string | null;
  mailMonth: Date | null;
  runStartDate: Date | null;
};

const testbed = (MAIL_MONTHS as { months: Record<string, string> }).months;
const bandOf = (b: string): PromoBand => (b === "low" || b === "high" ? b : "middle");

/** The current same-list pulls of these code keys (platform read), for pullFor. */
export async function loadCurrentPulls(keys: readonly string[]): Promise<Map<string, PullRow>> {
  const wanted = [...new Set(keys.filter(Boolean))];
  if (!wanted.length) return new Map();
  return currentPullMap(await platformTx((tx) => tx.promoPull.findMany({ where: { codeKey: { in: wanted }, kind: "current" }, select: PULL_SELECT })));
}

/** Tier, mail date and prediction for each base row (platform reads only). */
export async function enrichRows(base: readonly BaseRow[]): Promise<DirectoryRow[]> {
  const keys = [...new Set(base.map((r) => r.codeKey).filter((k): k is string => Boolean(k)))];
  const predictionIds = [...new Set(base.map((r) => r.predictionId).filter((id): id is string => Boolean(id)))];
  const allKeys = [...new Set(base.flatMap((r) => r.codeKeys))];
  const { pulls, predictions } = await platformTx(async (tx) => {
    const [pulls, predictions] = await Promise.all([
      keys.length ? tx.promoPull.findMany({ where: { codeKey: { in: keys }, kind: "current" }, select: PULL_SELECT }) : [],
      predictionIds.length ? tx.promoPrediction.findMany({ where: { id: { in: predictionIds } }, select: { id: true, band: true, percentile: true, parts: true } }) : [],
    ]);
    return { pulls, predictions };
  });

  // Publisher, publication and gurus from the Publications registry: names come from the registry, never copied.
  // The mail date: Reporting's mail dates for the promo's codes (one grouped read), else its planned month.
  const [links, index, reportingMail, types] = await Promise.all([loadPromoLinks(base.map((r) => r.id)), loadRegistryIndex(), loadReportingMailDates(allKeys), loadPublicationTypes()]);
  const pullMap = currentPullMap(pulls);
  const predictionById = new Map(predictions.map((p) => [p.id, p]));

  return base.map(({ codeKey, codeKeys, predictionId, mailMonth, runStartDate, ...row }) => {
    const pull = pullFor(pullMap, codeKey, row.bucket);
    const prediction = predictionId ? predictionById.get(predictionId) : undefined;
    const context = prediction?.parts && typeof prediction.parts === "object" ? (prediction.parts as { context?: string }).context : undefined;
    const link = links.get(row.id);
    const publisher = link?.publisherId ? index.publisherById.get(link.publisherId) : undefined;
    const publication = link?.publicationId ? index.publicationById.get(link.publicationId) : undefined;
    const gurus = (link?.guruIds ?? []).flatMap((id) => { const g = index.guruById.get(id); return g ? [g] : []; });
    return {
      ...row,
      publisher: publisher?.name ?? row.publisher,
      publication: publication ? (publication.code ?? publicationLabel(publication)) : row.publication,
      gurus: gurus.length ? gurus.map((g) => g.name) : row.gurus,
      publisherId: publisher?.id ?? null,
      publicationId: publication?.id ?? null,
      guruIds: gurus.map((g) => g.id),
      legacy: { publisher: !publisher && Boolean(row.publisher), publication: !publication && Boolean(row.publication), gurus: !gurus.length && row.gurus.length > 0 },
      typeSource: row.bucket ? (link?.bucketSource ?? null) : null,
      publicationType: publication?.funnel ? { key: publication.funnel, label: typeLabel(types, publication.funnel), ungraded: isUngradedType(types, publication.funnel), reason: ungradedReason(types, publication.funnel) } : null,
      mailDate: mailDateOf({
        reportingMonths: codeKeys.flatMap((k) => reportingMail.get(k) ?? []),
        promoMonth: mailMonth,
        testbedMonth: codeKeys.map((k) => testbed[k]).find(Boolean) ?? null,
        runStartDate,
      }),
      tier: tierOfRank(pull?.rank),
      pull,
      prediction: prediction ? { band: bandOf(prediction.band), backtest: context !== "pre_mail", percentile: prediction.percentile } : null,
    };
  });
}

/**
 * This brand's promos (not deleted, not merged), enriched: the same rows the Directory's Ours tab lists (AI agents use
 * it). `platform`: a platform caller (the console's agents) also reads "Platform admins only" promos; an organization
 * never does, its own included.
 */
export async function brandDirectoryRows(organizationId: string, brandId: string, options: { platform?: boolean } = {}): Promise<DirectoryRow[]> {
  return enrichRows(await ourRows(organizationId, brandId, options.platform === true));
}

/** This brand's promos (not deleted, not merged); enrichRows puts the registry's publisher and guru names on them. */
async function ourRows(organizationId: string, brandId: string, platform: boolean): Promise<BaseRow[]> {
  const rows = await tenantDb(organizationId).promo.findMany({
    where: { ...NOT_DRAFT_PROMO, brandId, deletedAt: null, mergedIntoId: null, ...(platform ? {} : { AND: [OWNER_VISIBLE] }) },
    orderBy: { createdAt: "desc" },
    take: MAX_ROWS,
    select: {
      id: true, title: true, publisher: true, gurus: true, product: true, promoCode: true, bucket: true, bucketSource: true, promoType: true,
      mailMonth: true, runStartDate: true, currentPredictionId: true, createdAt: true,
      codes: { where: { kind: "creative" }, orderBy: { createdAt: "asc" }, take: 1, select: { code: true, codeKey: true } },
    },
  });
  return rows.map((r) => {
    const creative = r.codes[0];
    const raw = creative?.code ?? ((r.promoCode ?? "").split(/[,;\n]+/).map((s) => s.trim()).find(Boolean) || null);
    const codeKey = creative?.codeKey ?? promoCodeKeys(r.promoCode)[0] ?? null;
    return {
      id: r.id,
      scope: "ours" as const,
      title: r.title,
      gurus: r.gurus,
      publisher: r.publisher,
      publication: r.product?.trim() || productOf(codeKey) || null,
      creativeCode: raw,
      bucket: bucketOf(r),
      promoType: r.promoType,
      createdAt: r.createdAt.toISOString(),
      codeKey,
      codeKeys: [...new Set([codeKey, ...promoCodeKeys(r.promoCode)].filter((k): k is string => Boolean(k)))],
      predictionId: r.currentPredictionId,
      mailMonth: r.mailMonth,
      runStartDate: r.runStartDate,
    };
  });
}

export type DirectoryOption = { id: string; label: string };

/**
 * One page of the directory for the scope, after search, filters and sort.
 * - ours (an organization's directory): its own promos (every brand, or only `brandIds` for a member limited to one
 *   brand) AND every promo other organizations share with all organizations (visibility "all", the platform sharing
 *   switch on, the owner not opted out; visibility.ts, sharing.ts) in one list. Shared rows carry the owner
 *   organization's name and open read-only. The Organization filter narrows it: "ours", "others" or one organization.
 * - market: external promos (the market library);
 * - all (the console, `console: true`): every live promo of every organization and brand, the market library included.
 * In the console, "ours" means "all". At most two collection reads and one pull read per view; names come from the
 * cached registry index; counts are the filtered length (no per-row queries).
 */
export async function listDirectory(input: {
  organizationId: string;
  /** Kept for callers; "ours" covers every brand of the organization. */
  brandId?: string;
  /** A member limited to these brands sees only them among the organization's own promos. */
  brandIds?: string[] | null;
  /** The admin console (the console workspace's directory): the complete collection. */
  console?: boolean;
  scope: DirectoryScope;
  filters: DirectoryFilters;
  sort: DirectorySort;
  page: number;
}): Promise<DirectoryResult> {
  const scope: DirectoryScope = input.console ? (input.scope === "market" ? "market" : "all") : input.scope === "market" ? "market" : "ours";
  const sharing = scope === "ours" ? await readPlatformSharing() : true;
  const fullIndex = await loadRegistryIndex();
  // What the viewer may see of the registry: the console sees everything; an organization never sees another
  // organization's hidden publishers (and a shared promo published under one is left out).
  const index = input.console ? fullIndex : orgRegistry(fullIndex, input.organizationId);
  const [mine, shared] = await Promise.all([
    readCollection({
      organizationId: scope === "ours" ? input.organizationId : null,
      brandIds: scope === "ours" ? (input.brandIds ?? null) : null,
      marketOnly: scope === "market",
      orgView: !input.console,
      // An organization's own promos need their visibility in effect, to mark the ones only it can see.
      withDefault: !input.console && scope === "ours",
    }),
    scope === "ours" ? readCollection({ organizationId: null, sharedFor: input.organizationId }) : Promise.resolve([] as CollectionRow[]),
  ]);
  // Other organizations' promos when sharing is on; promos of this organization's own publications kept elsewhere
  // (captured in the console) always.
  const rows: CollectionRow[] = [...mine, ...shared.filter((r) => (sharing || r.linkedToViewer) && !hiddenFromViewer(r, fullIndex, index))];
  const own = (r: CollectionRow) => r.organizationId === input.organizationId;

  const facts = await loadRowFacts(rows);
  const all = toDirectoryRows(rows, facts, index, {
    // A promo of this organization's own publication kept elsewhere opens on the shared page (it may not be shared
    // with everyone); a staff capture shared with everyone opens as a market promo.
    scopeOf: (r) => (scope === "market" ? "market" : own(r) ? "ours" : r.ownership === "external" && !r.linkedToViewer ? "market" : "shared"),
    // The owner organization and brand on every row (a shared row shows whose promo it is); the "Add publisher and
    // guru" flag only on the viewer's own rows and in the console.
    showOwner: () => scope === "ours" || scope === "all" || (scope === "market" && input.console === true),
    showLinks: (r) => input.console === true || own(r),
    withVisibility: input.console === true,
  });
  // Mark the organization's own promos that no other organization sees: sharing needs "All organizations", and for a
  // promo of ours also the platform sharing switch and this organization's own sharing (market promos only "all").
  if (!input.console && scope === "ours") {
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const row of all) {
      const r = byId.get(row.id);
      if (!r || !own(r)) continue;
      const everyone = visibilityOf(r).value === "all";
      row.orgOnly = !(everyone && (r.ownership === "external" || (sharing && r.shares)));
    }
  }

  // Registry filters cascade (a publication sets its publisher); options are the registry records on this scope's promos.
  const within = {
    publisherIds: new Set(all.map((r) => r.publisherId).filter((x): x is string => Boolean(x))),
    publicationIds: new Set(all.map((r) => r.publicationId).filter((x): x is string => Boolean(x))),
    guruIds: new Set(all.flatMap((r) => r.guruIds ?? [])),
  };
  const registry = cascadeOptions(index, { publisherId: input.filters.publisherId, publicationId: input.filters.publicationId, guruId: input.filters.guruId }, within);
  // Organization and brand options from the rows themselves. An organization's list offers "Ours" first, then each
  // other organization with shared promos here ("others": all of them); brands follow the chosen organization.
  const others = ownerOptions(rows.filter((r) => !own(r)), "org");
  const organizations: DirectoryOption[] =
    scope === "all" || (scope === "market" && input.console)
      ? ownerOptions(rows, "org")
      : scope === "ours" && others.length
        ? [{ id: "ours", label: "Ours" }, ...others]
        : [];
  const asked = input.filters.org;
  const org = !asked || organizations.some((o) => o.id === asked) || (scope === "ours" && (asked === "ours" || asked === "others")) ? asked : "";
  const brandRows = !org ? rows : rows.filter((r) => (org === "ours" ? own(r) : org === "others" ? !own(r) : r.organizationId === org));
  const brands = scope === "ours" || scope === "all" || (scope === "market" && input.console) ? ownerOptions(brandRows, "brand", scope !== "ours" || brandRows.some((r) => !own(r))) : [];
  // A brand outside the chosen organization is dropped.
  const brand = brands.some((b) => b.id === input.filters.brand) ? input.filters.brand : "";
  const filters = { ...input.filters, ...registry.selection, org, brand, ...(input.console ? {} : { links: "" as const }) };
  const matched = sortRows(filterRows(all, filters), input.sort);
  const { items, page, pages } = pageRows(matched, input.page);
  return {
    rows: items,
    total: matched.length,
    page,
    pages,
    scope,
    sharing,
    options: { publishers: optionsOf(all, (r) => r.publisher), publications: optionsOf(all, (r) => r.publication), registry, organizations, brands, types: pickerTypes(await loadPublicationTypes(), input.filters.type).map((t) => ({ id: t.key, label: t.label })) },
  };
}

/** Distinct organizations or brands of these rows, sorted by name ("Brand · Organization" when several organizations). */
function ownerOptions(rows: readonly CollectionRow[], kind: "org" | "brand", withOrg = false): DirectoryOption[] {
  const out = new Map<string, string>();
  for (const r of rows) {
    if (kind === "org") out.set(r.organizationId, r.organizationName);
    else out.set(r.brandId, withOrg ? `${r.brandName} · ${r.organizationName}` : r.brandName);
  }
  return [...out].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label, "en", { sensitivity: "base" }));
}

/**
 * One promo's directory row (the shared profile, the copy-needed banner). `sharedFor`: only when that organization may
 * read it under the sharing rules (visibility "all", shared, another organization's); null reads any live promo (the
 * console, with its visibility).
 */
export async function directoryRowOf(promoId: string, index: RegistryIndex, sharedFor: string | null = null): Promise<{ row: DirectoryRow; source: CollectionRow } | null> {
  const [source] = await readCollection({ organizationId: null, promoId, sharedFor });
  if (!source) return null;
  const facts = await loadRowFacts([source]);
  const [row] = toDirectoryRows([source], facts, index, { scopeOf: () => "shared", showOwner: () => false, withVisibility: sharedFor === null });
  return row ? { row, source } : null;
}

