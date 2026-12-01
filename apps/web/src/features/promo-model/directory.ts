/**
 * The Promo Directory (the Promo Analyzer's landing page): one row per promo, for this brand (Ours) or the market
 * library (Market). Server-only, read-only.
 *
 * Own promos are tenant reads (tenantDb, RLS). Pulls, predictions, sales_records mail dates and market promos are
 * platform tables or cross-organization reads, so they go through platformTx. Never returns money (revenue, orders,
 * price): each row carries the real-results tier and the prediction band only.
 */
import MAIL_MONTHS from "../../../../../modules/promo-studio/model/artifacts/mail-months.json";
import { platformTx, tenantDb } from "@pubcommand/db";
import { resolveName } from "../../../../../modules/promo-studio/entities";
import { normalizeCode, promoCodeKeys } from "../../../../../modules/promo-studio/performance";
import { loadOverrides } from "../promos/insights";
import {
  filterRows, mailDateOf, optionsOf, pageRows, sortRows, tierOfRank,
  type DirectoryFilters, type DirectoryRow, type DirectoryScope, type DirectorySort,
} from "./directory-core";
import { listMarketPromos } from "./market";
import { bucketOf, productOf } from "./pipeline";
import type { PromoBand, PromoBucket } from "./view-types";

export * from "./directory-core";

/** At most this many promos are read per scope (more than any brand or the market library holds today). */
const MAX_ROWS = 5000;
const MARKET_BATCH = 200;

export type DirectoryResult = {
  rows: DirectoryRow[];
  /** Rows that match the search and filters (all pages). */
  total: number;
  page: number;
  pages: number;
  /** Filter options, from every row of the scope. */
  options: { publishers: string[]; publications: string[] };
};

/** A promo before enrichment: the fields the directory needs, plus the ids it looks up. */
type BaseRow = Omit<DirectoryRow, "mailDate" | "tier" | "prediction"> & {
  codeKey: string | null;
  predictionId: string | null;
  mailMonth: Date | null;
  runStartDate: Date | null;
};

const testbed = (MAIL_MONTHS as { months: Record<string, string> }).months;
const bandOf = (b: string): PromoBand => (b === "low" || b === "high" ? b : "middle");

/** Tier, mail date and prediction for each base row (platform reads only). */
export async function enrichRows(base: readonly BaseRow[]): Promise<DirectoryRow[]> {
  const keys = [...new Set(base.map((r) => r.codeKey).filter((k): k is string => Boolean(k)))];
  const predictionIds = [...new Set(base.map((r) => r.predictionId).filter((id): id is string => Boolean(id)))];
  const { pulls, predictions, reporting } = await platformTx(async (tx) => {
    const [pulls, predictions, reporting] = await Promise.all([
      keys.length
        ? tx.promoPull.findMany({ where: { codeKey: { in: keys }, kind: "current" }, select: { codeKey: true, bucket: true, pullRank: true, source: true, mailMonth: true } })
        : [],
      predictionIds.length ? tx.promoPrediction.findMany({ where: { id: { in: predictionIds } }, select: { id: true, band: true, parts: true } }) : [],
      keys.length
        ? tx.$queryRaw<{ key: string; mail: Date | null }[]>`
            SELECT regexp_replace(upper(creative_code), '[^A-Z0-9]', '', 'g') AS key, min(mail_date) AS mail FROM sales_records
            WHERE regexp_replace(upper(creative_code), '[^A-Z0-9]', '', 'g') = ANY(${keys}) GROUP BY 1`
        : [],
    ]);
    return { pulls, predictions, reporting };
  });

  // The current pull of a code in a bucket; Reporting's pull wins over the testbed's.
  const pullOf = new Map<string, (typeof pulls)[number]>();
  for (const p of pulls) {
    const k = `${p.codeKey}|${p.bucket}`;
    const had = pullOf.get(k);
    if (!had || (had.source !== "reporting" && p.source === "reporting")) pullOf.set(k, p);
  }
  const reportingMail = new Map<string, Date>();
  for (const r of reporting) if (r.mail) reportingMail.set(r.key, r.mail);
  for (const p of pulls) if (p.mailMonth && !reportingMail.has(p.codeKey)) reportingMail.set(p.codeKey, p.mailMonth);
  const predictionById = new Map(predictions.map((p) => [p.id, p]));

  return base.map(({ codeKey, predictionId, mailMonth, runStartDate, ...row }) => {
    const pull = codeKey
      ? row.bucket
        ? pullOf.get(`${codeKey}|${row.bucket}`)
        : (pullOf.get(`${codeKey}|front_end`) ?? pullOf.get(`${codeKey}|back_end`))
      : undefined;
    const prediction = predictionId ? predictionById.get(predictionId) : undefined;
    const context = prediction?.parts && typeof prediction.parts === "object" ? (prediction.parts as { context?: string }).context : undefined;
    return {
      ...row,
      mailDate: mailDateOf({
        promoMonth: mailMonth,
        reportingMonth: codeKey ? reportingMail.get(codeKey) : null,
        testbedMonth: codeKey ? testbed[codeKey] : null,
        runStartDate,
      }),
      tier: tierOfRank(pull?.pullRank),
      prediction: prediction ? { band: bandOf(prediction.band), backtest: context !== "pre_mail" } : null,
    };
  });
}

/** This brand's promos (not deleted, not merged), with publisher and guru names as the Directory tab resolves them. */
async function ourRows(organizationId: string, brandId: string): Promise<BaseRow[]> {
  const [rows, overrides] = await Promise.all([
    tenantDb(organizationId).promo.findMany({
      where: { brandId, deletedAt: null, mergedIntoId: null },
      orderBy: { createdAt: "desc" },
      take: MAX_ROWS,
      select: {
        id: true, title: true, publisher: true, gurus: true, product: true, promoCode: true, bucket: true, promoType: true,
        mailMonth: true, runStartDate: true, currentPredictionId: true, createdAt: true,
        codes: { where: { kind: "creative" }, orderBy: { createdAt: "asc" }, take: 1, select: { code: true, codeKey: true } },
      },
    }),
    loadOverrides(organizationId, brandId),
  ]);
  return rows.map((r) => {
    const creative = r.codes[0];
    const raw = creative?.code ?? ((r.promoCode ?? "").split(/[,;\n]+/).map((s) => s.trim()).find(Boolean) || null);
    const codeKey = creative?.codeKey ?? promoCodeKeys(r.promoCode)[0] ?? null;
    return {
      id: r.id,
      scope: "ours" as const,
      title: r.title,
      gurus: r.gurus.map((g) => resolveName("guru", g, overrides)),
      publisher: r.publisher ? resolveName("publisher", r.publisher, overrides) : null,
      publication: r.product?.trim() || productOf(codeKey) || null,
      creativeCode: raw,
      bucket: bucketOf(r),
      promoType: r.promoType,
      createdAt: r.createdAt.toISOString(),
      codeKey,
      predictionId: r.currentPredictionId,
      mailMonth: r.mailMonth,
      runStartDate: r.runStartDate,
    };
  });
}

/** The market library (listMarketPromos), with the prediction id and run start date it does not carry. */
async function marketRows(): Promise<BaseRow[]> {
  const items: Awaited<ReturnType<typeof listMarketPromos>>["items"] = [];
  for (let offset = 0; offset < MAX_ROWS; offset += MARKET_BATCH) {
    const batch = await listMarketPromos({ limit: MARKET_BATCH, offset });
    items.push(...batch.items);
    if (batch.items.length < MARKET_BATCH || items.length >= batch.total) break;
  }
  const ids = items.map((i) => i.id);
  const extra = ids.length
    ? await platformTx((tx) => tx.promo.findMany({ where: { id: { in: ids } }, select: { id: true, currentPredictionId: true, runStartDate: true, mailMonth: true, createdAt: true } }))
    : [];
  const byId = new Map(extra.map((e) => [e.id, e]));
  return items.map((i) => {
    const e = byId.get(i.id);
    const codeKey = i.creativeCode ? normalizeCode(i.creativeCode) || null : null;
    return {
      id: i.id,
      scope: "market" as const,
      title: i.title,
      gurus: i.gurus,
      publisher: i.publisher,
      publication: i.product,
      creativeCode: i.creativeCode,
      bucket: i.bucket as PromoBucket | null,
      promoType: i.promoType,
      createdAt: e?.createdAt.toISOString() ?? "",
      codeKey,
      predictionId: e?.currentPredictionId ?? null,
      mailMonth: e?.mailMonth ?? null,
      runStartDate: e?.runStartDate ?? null,
    };
  });
}

/** One page of the directory for the scope, after search, filters and sort. */
export async function listDirectory(input: {
  organizationId: string;
  brandId: string;
  scope: DirectoryScope;
  filters: DirectoryFilters;
  sort: DirectorySort;
  page: number;
}): Promise<DirectoryResult> {
  const base = input.scope === "market" ? await marketRows() : await ourRows(input.organizationId, input.brandId);
  const all = await enrichRows(base);
  const matched = sortRows(filterRows(all, input.filters), input.sort);
  const { items, page, pages } = pageRows(matched, input.page);
  return {
    rows: items,
    total: matched.length,
    page,
    pages,
    options: { publishers: optionsOf(all, (r) => r.publisher), publications: optionsOf(all, (r) => r.publication) },
  };
}
