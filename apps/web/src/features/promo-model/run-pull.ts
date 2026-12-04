import type { Prisma } from "@pubcommand/db";
import { reportingTx } from "@/features/reporting/db";
import { HISTORY_SOURCE } from "@/features/reporting/sync";
import MAIL_MONTHS from "../../../../../modules/promo-studio/model/artifacts/mail-months.json";
import { loadUngraded } from "./ungraded";
import { fitPulls, pullReliability, type PullBucket, type PullPair, type PullResult } from "./pull";

/**
 * The nightly same-list pull (job promo-model.pull). Reads Reporting's sales_records (a platform table) with the
 * 30-day windowing done in SQL, fits the pull (pull.ts) and saves it to promo_pulls:
 * - kind "current": every code's latest pull, replaced each run;
 * - kind "frozen30": written once per code and bucket, the first time its result is complete, never updated;
 * - then fills pull_rank / pull_measured_at on predictions that were made before the code's first sale (not late)
 *   and have no pull yet.
 */

// SQL expressions are written inline in each query (no Prisma.sql fragments): in the production bundle a fragment
// from another Prisma runtime copy is sent as a JSON parameter instead of SQL ("invalid input syntax for type json").
// code_key: same normalizer as normalizeCode (modules/promo-studio/performance.ts): upper case, letters and digits only.
// bucket: same as pullBucket(): pub type ignoring case and anything but letters.

const iso = (date: Date) => date.toISOString().slice(0, 10);

/** Pairs (summed over each pair's first 30 days), the last sale day, and each code's earliest mail date. */
export async function loadPullInputs(tx: Prisma.TransactionClient): Promise<{ pairs: PullPair[]; end: string | null; mailDates: Map<string, string> }> {
  const pairs = await tx.$queryRaw<{ code_key: string; creative_code: string; vendor: string; bucket: PullBucket; orders: number; sales: number; start: Date }[]>`
    WITH usable AS (
      SELECT regexp_replace(upper(creative_code), '[^A-Z0-9]', '', 'g') AS code_key, creative_code, vendor, CASE regexp_replace(lower(pub_type), '[^a-z]', '', 'g') WHEN 'frontend' THEN 'front_end' WHEN 'backend' THEN 'back_end' END AS bucket, sale_date, orders, revenue_cents
      FROM sales_records
      WHERE btrim(vendor) <> ''
    ), rows AS (
      SELECT * FROM usable WHERE bucket IS NOT NULL AND code_key NOT IN ('', '0')
    ), firsts AS (
      SELECT code_key, vendor, min(sale_date) AS first_day FROM rows GROUP BY code_key, vendor
    )
    SELECT r.code_key, min(r.creative_code) AS creative_code, r.vendor, r.bucket,
      sum(r.orders)::float8 AS orders, (sum(r.revenue_cents) / 100.0)::float8 AS sales, min(r.sale_date) AS start
    FROM rows r JOIN firsts f ON f.code_key = r.code_key AND f.vendor = r.vendor
    WHERE r.sale_date < f.first_day + 30
    GROUP BY r.code_key, r.vendor, r.bucket`;
  const meta = await tx.$queryRaw<{ code_key: string | null; end_day: Date | null; mail_date: Date | null }[]>`
    WITH rows AS (
      SELECT regexp_replace(upper(creative_code), '[^A-Z0-9]', '', 'g') AS code_key, CASE regexp_replace(lower(pub_type), '[^a-z]', '', 'g') WHEN 'frontend' THEN 'front_end' WHEN 'backend' THEN 'back_end' END AS bucket, sale_date, mail_date
      FROM sales_records
      WHERE btrim(vendor) <> ''
    )
    SELECT NULL AS code_key, max(sale_date) AS end_day, NULL::date AS mail_date FROM rows WHERE bucket IS NOT NULL AND code_key NOT IN ('', '0')
    UNION ALL
    SELECT regexp_replace(upper(creative_code), '[^A-Z0-9]', '', 'g'), NULL, min(mail_date) FROM sales_records
    WHERE mail_date IS NOT NULL
    GROUP BY 1
    HAVING regexp_replace(upper(creative_code), '[^A-Z0-9]', '', 'g') NOT IN ('', '0')`;
  const endRow = meta.find((row) => row.code_key === null);
  // The mail month of each code: the earliest sales_records.mail_date over ALL of the code's rows (the same Mail date
  // the promo page and the directory show), so a code first sold more than 60 days after it is a re-run.
  const mailDates = new Map<string, string>();
  for (const row of meta) if (row.code_key && row.mail_date) mailDates.set(row.code_key, iso(row.mail_date));
  // Only for codes Reporting has no mail date for: the earliest mail month from the model testbed's daily files.
  for (const [key, month] of Object.entries((MAIL_MONTHS as { months: Record<string, string> }).months)) if (!mailDates.has(key)) mailDates.set(key, month);
  return {
    pairs: pairs.map((row) => ({
      codeKey: row.code_key,
      creativeCode: row.creative_code,
      vendor: row.vendor,
      bucket: row.bucket,
      orders: Number(row.orders),
      sales: Number(row.sales),
      start: iso(row.start),
    })),
    end: endRow?.end_day ? iso(endRow.end_day) : null,
    mailDates,
  };
}

const toRow = (result: PullResult, kind: "current" | "frozen30", computedAt: Date) => ({
  codeKey: result.codeKey,
  creativeCode: result.creativeCode,
  bucket: result.bucket,
  pull: result.pull,
  pullRank: result.pullRank,
  lists: result.lists,
  firstSale: new Date(`${result.firstSale}T00:00:00Z`),
  mailMonth: result.mailMonth ? new Date(`${result.mailMonth}T00:00:00Z`) : null,
  isRerun: result.isRerun,
  windowEnd: new Date(`${result.windowEnd}T00:00:00Z`),
  kind,
  source: "reporting",
  computedAt,
});

export type PullRunSummary = {
  /** The sales history import was running: nothing was frozen this run. */
  importing: boolean;
  /** Split-half reliability per bucket (about 0.85 expected), null without data. */
  reliability: { frontEnd: number | null; backEnd: number | null } | null;
  pairs: number;
  end: string | null;
  current: number;
  frontEnd: number;
  backEnd: number;
  reruns: number;
  frozenNew: number;
  predictionsFilled: number;
};

/**
 * Codes of promos whose publication type is its own group (Pro) or not graded: their promo record is stored with no
 * bucket and bucket_source "publication" (registry-core resolvePromoType). Reporting still files their sales under
 * FRONTEND or BACKEND, so they are left out of the pull: they are never ranked as front-end or back-end, and the
 * front-end and back-end ranks are those groups only. With no such promos nothing changes.
 */
export async function ungradedCodeKeys(tx: Prisma.TransactionClient): Promise<Set<string>> {
  return (await loadUngraded(tx)).codeKeys;
}

/** Run the same-list pull once. Returns counts only. */
export async function runPromoModelPull(options: { now?: Date } = {}): Promise<PullRunSummary> {
  const now = options.now ?? new Date();
  return reportingTx(async (tx) => {
    const inputs = await loadPullInputs(tx);
    const ungraded = await ungradedCodeKeys(tx);
    const { end, mailDates } = inputs;
    const pairs = ungraded.size ? inputs.pairs.filter((p) => !ungraded.has(p.codeKey)) : inputs.pairs;
    const results = end ? fitPulls(pairs, { end, mailDates }) : [];

    await tx.promoPull.deleteMany({ where: { kind: "current", source: "reporting" } });
    if (results.length) await tx.promoPull.createMany({ data: results.map((r) => toRow(r, "current", now)) });

    // A result in the fit has 30 days of sales on at least 3 lists: it is complete. Freeze it the first time,
    // but never while the sales history is still importing (a half-imported code would be frozen for good).
    const history = await tx.reportSource.findUnique({ where: { id: HISTORY_SOURCE }, select: { status: true } });
    const importing = history?.status === "RUNNING";
    const frozen = await tx.promoPull.findMany({ where: { kind: "frozen30", source: "reporting" }, select: { codeKey: true, bucket: true } });
    const seen = new Set(frozen.map((row) => `${row.bucket}:${row.codeKey}`));
    const fresh = importing ? [] : results.filter((r) => !seen.has(`${r.bucket}:${r.codeKey}`));
    const frozenNew = fresh.length
      ? (await tx.promoPull.createMany({ data: fresh.map((r) => toRow(r, "frozen30", now)), skipDuplicates: true })).count
      : 0;

    // Predictions made before the first sale get the frozen pull rank, once (the freeze trigger allows only this).
    // Not a prediction of an ungraded promo (Pro): a result frozen before its publication became ungraded never fills it.
    // draft-promos: an UPDATE whose FROM promos is an exclusion (ungraded promos); a draft has no prediction to fill.
    const predictionsFilled = await tx.$executeRaw`
      UPDATE promo_predictions AS p
      SET pull_rank = f.pull_rank, pull_measured_at = f.computed_at
      FROM promo_pulls f
      WHERE f.kind = 'frozen30' AND f.source = 'reporting'
        AND p.code_key = f.code_key AND p.bucket = f.bucket
        AND p.pull_rank IS NULL AND p.late = false AND p.scored_at < f.first_sale::timestamp
        AND NOT EXISTS (
          SELECT 1 FROM promos pr
          WHERE pr.deleted_at IS NULL AND pr.bucket IS NULL AND pr.bucket_source = 'publication'
            AND (pr.id = p.promo_id OR EXISTS (SELECT 1 FROM promo_codes pc WHERE pc.promo_id = pr.id AND pc.code_key = p.code_key))
        )`;

    const reliability = end ? { frontEnd: pullReliability(pairs, { end, bucket: "front_end" }), backEnd: pullReliability(pairs, { end, bucket: "back_end" }) } : null;
    return {
      importing,
      reliability,
      pairs: pairs.length,
      end,
      current: results.length,
      frontEnd: results.filter((r) => r.bucket === "front_end").length,
      backEnd: results.filter((r) => r.bucket === "back_end").length,
      reruns: results.filter((r) => r.isRerun).length,
      frozenNew,
      predictionsFilled,
    };
  });
}
