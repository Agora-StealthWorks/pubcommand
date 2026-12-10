/**
 * The complete promo collection behind the Promo Directory (directory.ts): one SQL read per page view for every scope
 * (ours, market, shared, the console's all), with the creative code, registry link ids, prediction band, sharing and
 * "has copy" joined in Postgres. The rest (pull tier, mail-date fallback, registry names) is computed in memory from
 * small indexes, so a collection of thousands of promos costs one promo query, one pull query and, only for codes that
 * still have no mail date, one Reporting query. Never returns money.
 *
 * Platform read (platformTx) with explicit filters: deleted, merged and draft promos are never read. Every launched promo
 * is shown to every organization (Stephen, 2026-12-10): there is no per-promo visibility, sharing switch or opt-out any
 * more. Money is never returned to anyone but the owner.
 */
import MAIL_MONTHS from "../../../../../modules/promo-studio/model/artifacts/mail-months.json";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";
import { platformTx } from "@pubcommand/db";
import { promoCodeKeys } from "../../../../../modules/promo-studio/performance";
import { mailDateOf, tierDueOf, tierOfRank, type DirectoryRow, type DirectoryScope } from "./directory-core";
import { currentPullMap, pullFor } from "./directory-pulls";
import { bucketOf, productOf } from "./pipeline";
import { loadReportingMailDates, loadReportingFirstSales } from "./reporting-results";
import { publicationLabel, type RegistryIndex } from "./registry-core";
import type { PromoBand } from "./view-types";
import type { VisibilityState } from "./visibility-core";

/** At most this many promos are read per view (well above the whole platform today). */
export const MAX_COLLECTION = 10_000;

export type CollectionRow = {
  id: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  brandId: string;
  brandName: string;
  title: string;
  publisher: string | null;
  gurus: string[];
  product: string | null;
  promoCode: string | null;
  bucket: string | null;
  bucketSource: string | null;
  promoType: string | null;
  mailMonth: Date | null;
  runStartDate: Date | null;
  createdAt: Date;
  ownership: string;
  publisherId: string | null;
  publicationId: string | null;
  guruIds: string[];
  creativeCode: string | null;
  codeKey: string | null;
  hasCopy: boolean;
  band: string | null;
  percentile: number | null;
  context: string | null;
  /** The visibility in effect (visibility.ts), the staff choice or null, and the computed default. */
  visibility: string;
  staffVisibility: string | null;
  defaultVisibility: string;
  /** promos.visibility_source: default | staff | draft. */
  visibilitySource: string;
  /** No registry publisher or no guru (role guru) yet: "Add publisher and guru". */
  missingLinks: boolean;
  /** The owner shares its promos / their copy (org_settings; default on). */
  shares: boolean;
  sharesCopy: boolean;
  /**
   * Read for another organization (sharedFor): the promo's publication (else publisher) is linked to that organization,
   * so it is that organization's promo even though it is kept elsewhere (e.g. captured in the admin console).
   */
  linkedToViewer: boolean;
};

export type CollectionQuery = {
  /** Only this organization's promos, or null for every organization. */
  organizationId: string | null;
  /** Only these brands (a member limited to one brand), or null. */
  brandIds?: string[] | null;
  /** Only external (market) promos. */
  marketOnly?: boolean;
  /** Other organizations' shared promos (visibility "all"), for this viewer organization. */
  sharedFor?: string | null;
  /** One promo only. */
  promoId?: string | null;
};

/** Live, unmerged promos for the query (platform read with explicit filters), newest first. */
export async function readCollection(q: CollectionQuery): Promise<CollectionRow[]> {
  const orgId = q.organizationId ?? null;
  const brandIds = q.brandIds?.length ? q.brandIds : null;
  const market = q.marketOnly === true;
  const sharedFor = q.sharedFor ?? null;
  const promoId = q.promoId ?? null;
  // One read of the whole collection: more time than the 5-second default on a busy server.
  return platformTx((tx) =>
    tx.$queryRaw<CollectionRow[]>`
      SELECT p.id::text AS "id", p.organization_id::text AS "organizationId", o.name AS "organizationName", o.slug AS "organizationSlug",
        p.brand_id::text AS "brandId", b.name AS "brandName", p.title, p.publisher, p.gurus, p.product, p.promo_code AS "promoCode",
        p.bucket, p.bucket_source AS "bucketSource", p.promo_type AS "promoType", p.mail_month AS "mailMonth", p.run_start_date AS "runStartDate",
        p.created_at AS "createdAt", p.ownership, p.publisher_ref_id::text AS "publisherId", p.publication_ref_id::text AS "publicationId",
        COALESCE((SELECT array_agg(g.guru_id::text ORDER BY g.created_at) FROM promo_gurus g WHERE g.promo_id = p.id), ARRAY[]::text[]) AS "guruIds",
        c.code AS "creativeCode", c.code_key AS "codeKey",
        (btrim(p.source_text) <> '' OR EXISTS (SELECT 1 FROM promo_versions v WHERE v.promo_id = p.id)) AS "hasCopy",
        pr.band AS "band", pr.percentile AS "percentile", pr.parts->>'context' AS "context",
        vis.v AS "visibility", p.visibility AS "staffVisibility", vis.d AS "defaultVisibility", p.visibility_source AS "visibilitySource",
        (p.publisher_ref_id IS NULL OR NOT EXISTS (SELECT 1 FROM promo_gurus lg WHERE lg.promo_id = p.id AND lg.role = 'guru')) AS "missingLinks",
        true AS "shares", true AS "sharesCopy",
        COALESCE(p.ownership = 'external' AND ${sharedFor}::uuid = (CASE WHEN p.publication_ref_id IS NOT NULL THEN COALESCE(rpub.linked_organization_id, rpp.linked_organization_id) ELSE rpr.linked_organization_id END), false) AS "linkedToViewer"
      FROM promos p
      JOIN organizations o ON o.id = p.organization_id AND o.deleted_at IS NULL
      JOIN brands b ON b.id = p.brand_id
      LEFT JOIN LATERAL (
        SELECT pc.code, pc.code_key FROM promo_codes pc WHERE pc.promo_id = p.id AND pc.kind = 'creative' ORDER BY pc.created_at ASC LIMIT 1
      ) c ON true
      -- Another organization never sees a prediction of a draft version.
      LEFT JOIN promo_predictions pr ON pr.id = p.current_prediction_id
        AND (${sharedFor}::uuid IS NULL OR NOT EXISTS (SELECT 1 FROM promo_versions dv WHERE dv.id = pr.version_id AND dv.status = 'draft'))
      LEFT JOIN ispy_publications rpub ON rpub.id = p.publication_ref_id AND rpub.deleted_at IS NULL
      LEFT JOIN ispy_publishers rpp ON rpp.id = rpub.publisher_id AND rpp.deleted_at IS NULL
      LEFT JOIN ispy_publishers rpr ON rpr.id = p.publisher_ref_id AND rpr.deleted_at IS NULL
      -- Every launched promo is shown to every organization (Stephen, 2026-12-10): only drafts (left out below) are
      -- hidden. A stored staff choice (promos.visibility) is kept but no longer applied.
      CROSS JOIN LATERAL (SELECT 'all'::text AS v, 'all'::text AS d) vis
      WHERE p.deleted_at IS NULL AND p.merged_into_id IS NULL AND p.lifecycle <> 'draft'
        AND (${promoId}::uuid IS NULL OR p.id = ${promoId}::uuid)
        AND (${orgId}::uuid IS NULL OR p.organization_id = ${orgId}::uuid)
        AND (${brandIds}::uuid[] IS NULL OR p.brand_id = ANY(${brandIds}::uuid[]))
        AND (${market}::boolean = false OR p.ownership = 'external')
        -- Read for another organization: every launched promo of every other organization, staff captures included.
        AND (${sharedFor}::uuid IS NULL OR p.organization_id <> ${sharedFor}::uuid)
      ORDER BY p.created_at DESC, p.id
      LIMIT ${MAX_COLLECTION}`,
    { timeout: 20_000 },
  );
}

/** The row's visibility: every launched promo is shown to all organizations; a draft only to its organization. */
export function visibilityOf(r: { visibilitySource?: string | null }): VisibilityState {
  if (r.visibilitySource === "draft") return { value: "organization", source: "draft", defaultValue: "organization" };
  return { value: "all", source: "default", defaultValue: "all" };
}

const testbed = (MAIL_MONTHS as { months: Record<string, string> }).months;
const bandOf = (b: string): PromoBand => (b === "low" || b === "high" ? b : "middle");

/** The creative code key of a row: its promo_codes creative row, else the first code in promos.promo_code. */
export function codeKeyOf(r: Pick<CollectionRow, "codeKey" | "promoCode">): string | null {
  return r.codeKey ?? promoCodeKeys(r.promoCode)[0] ?? null;
}

/** Every code key of a row: its creative code, then the codes listed in promos.promo_code. */
export function rowKeysOf(r: Pick<CollectionRow, "codeKey" | "promoCode">): string[] {
  return [...new Set([r.codeKey, ...promoCodeKeys(r.promoCode)].filter((k): k is string => Boolean(k)))];
}

/**
 * Pulls and Reporting's mail dates for these rows: two platform reads, the mail dates grouped by code key over the
 * expression index (reporting-results.ts). Computed at read time, never cached on the promo.
 */
export async function loadRowFacts(rows: readonly CollectionRow[]) {
  const keys = [...new Set(rows.flatMap(rowKeysOf))];
  const [pulls, reportingMail, firstSales] = await Promise.all([
    keys.length
      ? platformTx((tx) =>
          tx.promoPull.findMany({
            where: { codeKey: { in: keys }, kind: "current" },
            select: { codeKey: true, bucket: true, pullRank: true, lists: true, windowEnd: true, source: true, mailMonth: true },
          }),
        )
      : [],
    loadReportingMailDates(keys),
    loadReportingFirstSales(keys),
  ]);
  return { pullMap: currentPullMap(pulls), reportingMail, firstSales };
}

/** A row's mail date: Reporting's mail dates for its codes, else its planned month, else the approximate fallbacks. */
export function rowMailDate(r: Pick<CollectionRow, "codeKey" | "promoCode" | "mailMonth" | "runStartDate">, reportingMail: ReadonlyMap<string, readonly string[]>) {
  const keys = rowKeysOf(r);
  return mailDateOf({
    reportingMonths: keys.flatMap((k) => reportingMail.get(k) ?? []),
    promoMonth: r.mailMonth,
    testbedMonth: keys.map((k) => testbed[k]).find(Boolean) ?? null,
    runStartDate: r.runStartDate,
  });
}

/**
 * Directory rows from collection rows. Names come from `index` (the registry as the viewer may see it); legacy text
 * stays when a link is missing. `scopeOf` sets each row's scope (its link: own record, market or shared profile);
 * `showOwner` adds the organization and brand (own rows, the console, and other organizations' shared rows in the directory).
 */
export function toDirectoryRows(
  rows: readonly CollectionRow[],
  facts: Awaited<ReturnType<typeof loadRowFacts>>,
  index: RegistryIndex,
  options: {
    scopeOf: (r: CollectionRow) => DirectoryScope;
    showOwner: (r: CollectionRow) => boolean;
    /** The "Add publisher and guru" flag (default: showOwner). */
    showLinks?: (r: CollectionRow) => boolean;
    /** The console: each row carries its visibility (the dropdown). */
    withVisibility?: boolean;
  },
): DirectoryRow[] {
  return rows.map((r) => {
    const codeKey = codeKeyOf(r);
    const bucket = bucketOf(r);
    const pull = pullFor(facts.pullMap, codeKey, bucket);
    const publisher = r.publisherId ? index.publisherById.get(r.publisherId) : undefined;
    const publication = r.publicationId ? index.publicationById.get(r.publicationId) : undefined;
    const gurus = r.guruIds.flatMap((id) => {
      const g = index.guruById.get(id);
      return g ? [g] : [];
    });
    // Legacy text only when the promo has no registry link, never renamed (names are edited in Publications).
    const legacyPublisher = r.publisher || null;
    const legacyGurus = r.gurus;
    const legacyPublication = r.product?.trim() || productOf(codeKey) || null;
    const raw = r.creativeCode ?? ((r.promoCode ?? "").split(/[,;\n]+/).map((s) => s.trim()).find(Boolean) || null);
    const owner = options.showOwner(r);
    return {
      id: r.id,
      scope: options.scopeOf(r),
      title: r.title,
      gurus: gurus.length ? gurus.map((g) => g.name) : legacyGurus,
      publisher: publisher?.name ?? legacyPublisher,
      publication: publication ? (publication.code ?? publicationLabel(publication)) : legacyPublication,
      creativeCode: raw,
      bucket,
      promoType: r.promoType,
      mailDate: rowMailDate(r, facts.reportingMail),
      tierDue: tierDueOf(rowKeysOf(r), facts.firstSales),
      tier: tierOfRank(pull?.rank),
      pull,
      prediction: r.band ? { band: bandOf(r.band), backtest: r.context !== "pre_mail", percentile: r.percentile ?? undefined } : null,
      createdAt: r.createdAt.toISOString(),
      publisherId: publisher?.id ?? null,
      publicationId: publication?.id ?? null,
      guruIds: gurus.map((g) => g.id),
      legacy: { publisher: !publisher && Boolean(legacyPublisher), publication: !publication && Boolean(legacyPublication), gurus: !gurus.length && legacyGurus.length > 0 },
      typeSource: bucket ? (r.bucketSource ?? null) : null,
      organizationId: owner ? r.organizationId : null,
      organizationName: owner ? r.organizationName : null,
      brandId: owner ? r.brandId : null,
      // The brand the promo is for: its publication's brand in Publications; else the owning brand, except the
      // console workspace's own brand (a placeholder, not a real brand).
      brandName: (publication?.brandId ? index.brands.find((b) => b.id === publication.brandId)?.name : null) ?? (owner && r.organizationSlug !== CONSOLE_ORG_SLUG ? r.brandName : null),
      hasCopy: r.hasCopy,
      missingLinks: (options.showLinks ?? options.showOwner)(r) ? r.missingLinks : undefined,
      visibility: options.withVisibility ? visibilityOf(r) : undefined,
    };
  });
}
