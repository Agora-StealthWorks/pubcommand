/**
 * The complete promo collection behind the Promo Directory (directory.ts): one SQL read per page view for every scope
 * (ours, market, shared, the console's all), with the creative code, registry link ids, prediction band, sharing and
 * "has copy" joined in Postgres. The rest (pull tier, mail-date fallback, registry names) is computed in memory from
 * small indexes, so a collection of thousands of promos costs one promo query, one pull query and, only for codes that
 * still have no mail date, one Reporting query. Never returns money.
 *
 * Platform read (platformTx) with explicit filters: deleted and merged promos are never read; shared rows follow
 * sharing.ts (platform switch, owner opt-out, sent rule, not the console workspace, not external).
 */
import MAIL_MONTHS from "../../../../../modules/promo-studio/model/artifacts/mail-months.json";
import { platformTx } from "@pubcommand/db";
import { promoCodeKeys } from "../../../../../modules/promo-studio/performance";
import { CONSOLE_SLUG } from "./dedupe";
import { mailDateOf, tierOfRank, type DirectoryRow, type DirectoryScope } from "./directory-core";
import { currentPullMap, pullFor } from "./directory-pulls";
import { bucketOf, productOf } from "./pipeline";
import { publicationLabel, type RegistryIndex } from "./registry-core";
import type { PromoBand } from "./view-types";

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
  /** The sent rule (sharing.ts SENT_RULE). */
  sent: boolean;
  /** The owner shares sent promos / their copy (org_settings; default on). */
  shares: boolean;
  sharesCopy: boolean;
};

export type CollectionQuery = {
  /** Only this organization's promos, or null for every organization. */
  organizationId: string | null;
  /** Only these brands (a member limited to one brand), or null. */
  brandIds?: string[] | null;
  /** Only external (market) promos. */
  marketOnly?: boolean;
  /** Other organizations' shared, sent promos, for this viewer organization. */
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
        (p.mail_month < date_trunc('month', now())::date
          OR EXISTS (SELECT 1 FROM promo_codes sc JOIN promo_pulls sp ON sp.code_key = sc.code_key AND sp.source = 'reporting' WHERE sc.promo_id = p.id AND sc.kind = 'creative')) AS "sent",
        COALESCE(s.share_sent_promos, true) AS "shares", COALESCE(s.share_sent_promo_copy, true) AS "sharesCopy"
      FROM promos p
      JOIN organizations o ON o.id = p.organization_id AND o.deleted_at IS NULL
      JOIN brands b ON b.id = p.brand_id
      LEFT JOIN LATERAL (
        SELECT pc.code, pc.code_key FROM promo_codes pc WHERE pc.promo_id = p.id AND pc.kind = 'creative' ORDER BY pc.created_at ASC LIMIT 1
      ) c ON true
      -- Another organization never sees a prediction of a draft version.
      LEFT JOIN promo_predictions pr ON pr.id = p.current_prediction_id
        AND (${sharedFor}::uuid IS NULL OR NOT EXISTS (SELECT 1 FROM promo_versions dv WHERE dv.id = pr.version_id AND dv.status = 'draft'))
      LEFT JOIN org_settings s ON s.organization_id = p.organization_id
      WHERE p.deleted_at IS NULL AND p.merged_into_id IS NULL
        AND (${promoId}::uuid IS NULL OR p.id = ${promoId}::uuid)
        AND (${orgId}::uuid IS NULL OR p.organization_id = ${orgId}::uuid)
        AND (${brandIds}::uuid[] IS NULL OR p.brand_id = ANY(${brandIds}::uuid[]))
        AND (${market}::boolean = false OR p.ownership = 'external')
        AND (${sharedFor}::uuid IS NULL OR (
          p.organization_id <> ${sharedFor}::uuid
          AND p.ownership <> 'external'
          AND o.slug <> ${CONSOLE_SLUG}
          AND COALESCE(s.share_sent_promos, true)
          AND (p.mail_month < date_trunc('month', now())::date
            OR EXISTS (SELECT 1 FROM promo_codes sc JOIN promo_pulls sp ON sp.code_key = sc.code_key AND sp.source = 'reporting' WHERE sc.promo_id = p.id AND sc.kind = 'creative'))
        ))
      ORDER BY p.created_at DESC, p.id
      LIMIT ${MAX_COLLECTION}`,
  );
}

const testbed = (MAIL_MONTHS as { months: Record<string, string> }).months;
const bandOf = (b: string): PromoBand => (b === "low" || b === "high" ? b : "middle");

/**
 * True when the row names a registry record the viewer may not see: its publisher, its publication (a publication of a
 * hidden publisher) or one of its gurus (a guru only of hidden publishers). `full` is the whole registry, `viewer` the
 * registry as the viewing organization sees it (orgRegistry). Such rows are never shared with that organization.
 */
export function hiddenFromViewer(r: Pick<CollectionRow, "publisherId" | "publicationId" | "guruIds">, full: RegistryIndex, viewer: RegistryIndex): boolean {
  if (r.publisherId && full.publisherById.has(r.publisherId) && !viewer.publisherById.has(r.publisherId)) return true;
  if (r.publicationId && full.publicationById.has(r.publicationId) && !viewer.publicationById.has(r.publicationId)) return true;
  return r.guruIds.some((id) => full.guruById.has(id) && !viewer.guruById.has(id));
}

/** The creative code key of a row: its promo_codes creative row, else the first code in promos.promo_code. */
export function codeKeyOf(r: Pick<CollectionRow, "codeKey" | "promoCode">): string | null {
  return r.codeKey ?? promoCodeKeys(r.promoCode)[0] ?? null;
}

/** Pulls and the Reporting mail dates for these rows (two small platform reads; Reporting only for codes still undated). */
export async function loadRowFacts(rows: readonly CollectionRow[]) {
  const keys = [...new Set(rows.map(codeKeyOf).filter((k): k is string => Boolean(k)))];
  const pulls = keys.length
    ? await platformTx((tx) =>
        tx.promoPull.findMany({
          where: { codeKey: { in: keys }, kind: "current" },
          select: { codeKey: true, bucket: true, pullRank: true, lists: true, windowEnd: true, source: true, mailMonth: true },
        }),
      )
    : [];
  const pullMap = currentPullMap(pulls);
  const reportingMail = new Map<string, Date>();
  for (const p of pulls) {
    if (!p.mailMonth) continue;
    const had = reportingMail.get(p.codeKey);
    if (!had || p.mailMonth < had) reportingMail.set(p.codeKey, p.mailMonth);
  }
  // Codes with no promo mail month and no pull mail month: Reporting's earliest mail date (one grouped read).
  const undated = [...new Set(rows.filter((r) => !r.mailMonth).map(codeKeyOf).filter((k): k is string => Boolean(k) && !reportingMail.has(k!) && !testbed[k!]))];
  if (undated.length) {
    const found = await platformTx((tx) =>
      tx.$queryRaw<{ key: string; mail: Date | null }[]>`
        SELECT regexp_replace(upper(creative_code), '[^A-Z0-9]', '', 'g') AS key, min(mail_date) AS mail FROM sales_records
        WHERE mail_date IS NOT NULL AND regexp_replace(upper(creative_code), '[^A-Z0-9]', '', 'g') = ANY(${undated}) GROUP BY 1`,
    );
    for (const r of found) if (r.mail) reportingMail.set(r.key, r.mail);
  }
  return { pullMap, reportingMail };
}

/**
 * Directory rows from collection rows. Names come from `index` (the registry as the viewer may see it); legacy text
 * stays when a link is missing. `scopeOf` sets each row's scope (its link: own record, market or shared profile);
 * `showOwner` adds the organization and brand (never on rows shared with another organization).
 */
export function toDirectoryRows(
  rows: readonly CollectionRow[],
  facts: Awaited<ReturnType<typeof loadRowFacts>>,
  index: RegistryIndex,
  options: { scopeOf: (r: CollectionRow) => DirectoryScope; showOwner: (r: CollectionRow) => boolean; legacyName?: (r: CollectionRow, kind: "publisher" | "guru", name: string) => string },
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
    const legacy = options.legacyName ?? ((_r: CollectionRow, _k: "publisher" | "guru", name: string) => name);
    const legacyPublisher = r.publisher ? legacy(r, "publisher", r.publisher) : null;
    const legacyGurus = r.gurus.map((g) => legacy(r, "guru", g));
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
      mailDate: mailDateOf({
        promoMonth: r.mailMonth,
        reportingMonth: codeKey ? facts.reportingMail.get(codeKey) : null,
        testbedMonth: codeKey ? testbed[codeKey] : null,
        runStartDate: r.runStartDate,
      }),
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
      brandName: owner ? r.brandName : null,
      hasCopy: r.hasCopy,
    };
  });
}
