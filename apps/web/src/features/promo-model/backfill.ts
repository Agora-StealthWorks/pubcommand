import { createHash } from "node:crypto";
import { appendOrgAudit, platformTx, rawPrisma, tenantDb, type Prisma } from "@pubcommand/db";
import { normalizeCode } from "../../../../../modules/promo-studio/performance";
import { loadModelArtifact } from "./artifacts";
import { bucketOf, cleanForModel, versionSourceOf, wordCount } from "./pipeline";
import { copyHash } from "./readers/run";

/**
 * Promo Model v1: the additive backfill of the universal promo record (job promo-model.backfill; docs/PROMO-MODEL.md,
 * "The universal promo record today"). One-off but idempotent: a second run creates nothing.
 *
 * For every organization, the console workspace included (tenantDb per organization):
 * - promo_codes: promos.promo_code split into one `creative` code (the first) and `alias` codes (the rest), plus
 *   `alias` codes from the PromoPerformance rows linked to the promo. Codes are never invented.
 * - promos.bucket from the Analyzer type, and promos.mail_month from Reporting's earliest mail date of the creative
 *   code, only where they are empty.
 * - promo_versions: a primary, live version from promos.source_text for each promo that has no version yet.
 * - Console copies (copied_from_id set) get nothing: they are counted as skipped and folded later.
 *
 * Platform-wide (platformTx):
 * - the 158 testbed training readings (artifacts/training-readings.json, no results) as promo_readings rows with no
 *   organization or promo, keyed by the training creative code;
 * - promo_model_versions "v1" as production, if no row "v1" exists.
 *
 * Never moves, merges or deletes a promo, analysis, file or note, and never changes a promo's organization or brand.
 */

export const TRAINING_READER_MODEL = "claude-testbed";
const PAGE = 100;

/** The v1 backtest means over the five cuts (MODEL_SPEC section 1). */
export const V1_METRICS = { final: 0.618, copyV3: 0.566, productAverage: 0.479, cuts: 5, n: 158 };

type TrainingPromo = {
  n: number;
  key: string;
  codeKey: string;
  product: string;
  bucket: string;
  launchMonth: string;
  copyHash: string;
  r1: Record<string, unknown> | null;
  r2: Record<string, unknown> | null;
  opening: Record<string, unknown> | null;
};
type TrainingFile = {
  copyHashOf: string;
  rubricVersions: Record<"r1" | "r2" | "opening", string>;
  readerModel: string;
  sources: Record<"r1" | "r2" | "opening", string>;
  promos: TrainingPromo[];
};

let training: Promise<TrainingFile> | null = null;
export function loadTrainingReadings(): Promise<TrainingFile> {
  training ??= import("../../../../../modules/promo-studio/model/artifacts/training-readings.json").then((m) => (m.default ?? m) as unknown as TrainingFile);
  return training;
}

/** The codes in promos.promo_code, de-duplicated by key, in order: [{ code, codeKey }]. */
export function splitPromoCodes(promoCode: string | null | undefined): { code: string; codeKey: string }[] {
  const out: { code: string; codeKey: string }[] = [];
  const seen = new Set<string>();
  for (const raw of (promoCode ?? "").split(/[,;\n]+/)) {
    const code = raw.trim().slice(0, 80);
    const codeKey = normalizeCode(code);
    if (!codeKey || seen.has(codeKey)) continue;
    seen.add(codeKey);
    out.push({ code, codeKey });
  }
  return out;
}

export type BackfillCounts = {
  organizations: number;
  promos: number;
  copiesSkipped: number;
  deletedSkipped: number;
  versionsCreated: number;
  versionsExisting: number;
  emptyTextSkipped: number;
  creativeCodes: number;
  aliasCodes: number;
  aliasCodesFromPerformance: number;
  bucketsSet: number;
  mailMonthsSet: number;
  trainingReadingsCreated: number;
  trainingReadingsExisting: number;
  trainingReadingsByPart: Record<string, number>;
  modelVersionCreated: boolean;
  promosMatchingTrainingCodes: number;
};

/** Earliest Monthly mail date per creative code key (Reporting's sales_records, a platform table). */
async function mailMonthsByCode(): Promise<Map<string, Date>> {
  const rows = await platformTx((tx) =>
    tx.$queryRaw<{ code_key: string; mail_date: Date }[]>`
      SELECT regexp_replace(upper(creative_code), '[^A-Z0-9]', '', 'g') AS code_key, min(mail_date) AS mail_date
      FROM sales_records WHERE mail_date IS NOT NULL GROUP BY 1`,
  );
  const out = new Map<string, Date>();
  for (const r of rows) {
    if (!r.code_key || r.code_key === "0") continue;
    out.set(r.code_key, new Date(Date.UTC(r.mail_date.getUTCFullYear(), r.mail_date.getUTCMonth(), 1)));
  }
  return out;
}

/** One organization's promos. Adds to `counts`. */
async function backfillOrganization(organizationId: string, ctx: { mailMonths: Map<string, Date>; trainingKeys: Set<string> }, counts: BackfillCounts): Promise<void> {
  const db = tenantDb(organizationId);
  let cursor: string | undefined;
  const before = { ...counts };
  for (;;) {
    const promos = await db.promo.findMany({
      orderBy: { id: "asc" },
      take: PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true, brandId: true, title: true, filename: true, inputType: true, sourceText: true, promoType: true, promoCode: true,
        copiedFromId: true, deletedAt: true, bucket: true, mailMonth: true, currentVersionId: true,
      },
    });
    if (!promos.length) break;
    cursor = promos[promos.length - 1]!.id;

    const live = promos.filter((p) => {
      if (p.copiedFromId) return (counts.copiesSkipped++, false);
      if (p.deletedAt) return (counts.deletedSkipped++, false);
      return true;
    });
    counts.promos += live.length;
    if (!live.length) continue;
    const ids = live.map((p) => p.id);
    const [codes, performance, versions] = await Promise.all([
      db.promoCode.findMany({ where: { promoId: { in: ids } }, select: { promoId: true, kind: true, codeKey: true } }),
      db.promoPerformance.findMany({ where: { promoId: { in: ids } }, select: { promoId: true, codeKey: true, promoCode: true } }),
      db.promoVersion.findMany({ where: { promoId: { in: ids } }, select: { promoId: true } }),
    ]);
    const hasVersion = new Set(versions.map((v) => v.promoId));

    for (const promo of live) {
      // Codes: the first code in promo_code is the creative code unless the promo already has one.
      const own = codes.filter((c) => c.promoId === promo.id);
      const known = new Set(own.map((c) => c.codeKey));
      let creative = own.find((c) => c.kind === "creative")?.codeKey ?? null;
      const add: Prisma.PromoCodeCreateManyInput[] = [];
      for (const { code, codeKey } of splitPromoCodes(promo.promoCode)) {
        if (known.has(codeKey)) continue;
        known.add(codeKey);
        const kind = creative ? "alias" : "creative";
        if (!creative) creative = codeKey;
        add.push({ organizationId, promoId: promo.id, kind, code, codeKey, source: "promo_code" });
        if (kind === "creative") counts.creativeCodes++;
        else counts.aliasCodes++;
      }
      for (const row of performance.filter((r) => r.promoId === promo.id)) {
        const codeKey = normalizeCode(row.codeKey || row.promoCode);
        if (!codeKey || known.has(codeKey)) continue;
        known.add(codeKey);
        add.push({ organizationId, promoId: promo.id, kind: "alias", code: (row.promoCode || row.codeKey).trim().slice(0, 80), codeKey, source: "performance" });
        counts.aliasCodesFromPerformance++;
      }
      for (const data of add) await db.promoCode.create({ data }); // the tenant client has no createMany
      if (creative && ctx.trainingKeys.has(creative)) counts.promosMatchingTrainingCodes++;

      // Bucket and mail month, only where empty.
      const fill: Prisma.PromoUpdateManyMutationInput = {};
      const bucket = promo.bucket ? null : bucketOf(promo);
      if (bucket) fill.bucket = bucket;
      const mailMonth = !promo.mailMonth && creative ? (ctx.mailMonths.get(creative) ?? null) : null;
      if (mailMonth) fill.mailMonth = mailMonth;
      if (Object.keys(fill).length) {
        await db.promo.updateMany({ where: { id: promo.id }, data: fill });
        if (fill.bucket) counts.bucketsSet++;
        if (fill.mailMonth) counts.mailMonthsSet++;
      }

      // The primary version from source_text.
      if (hasVersion.has(promo.id)) {
        counts.versionsExisting++;
        continue;
      }
      const text = promo.sourceText;
      if (!text.trim()) {
        counts.emptyTextSkipped++;
        continue;
      }
      const clean = cleanForModel(text, { promoCode: promo.promoCode, fileName: promo.filename, title: promo.title, codes: [...known] });
      const version = await db.promoVersion.create({
        data: {
          organizationId, brandId: promo.brandId, promoId: promo.id, label: "Primary copy", status: "live", source: versionSourceOf(promo.inputType),
          text, copyHash: copyHash(clean || text), wordCount: wordCount(text), isPrimary: true, mailMonth: promo.mailMonth ?? mailMonth,
        },
        select: { id: true },
      });
      if (!promo.currentVersionId) await db.promo.updateMany({ where: { id: promo.id, currentVersionId: null }, data: { currentVersionId: version.id } });
      counts.versionsCreated++;
    }
  }
  const made = {
    versions: counts.versionsCreated - before.versionsCreated,
    codes: counts.creativeCodes + counts.aliasCodes + counts.aliasCodesFromPerformance - (before.creativeCodes + before.aliasCodes + before.aliasCodesFromPerformance),
    buckets: counts.bucketsSet - before.bucketsSet,
    mailMonths: counts.mailMonthsSet - before.mailMonthsSet,
  };
  if (made.versions || made.codes || made.buckets || made.mailMonths) {
    await appendOrgAudit(organizationId, { actorId: null, action: "promo_model.backfill", targetType: "organization", targetId: organizationId, metadata: made });
  }
}

/** The 158 training readings and the v1 model version (platform rows). Adds to `counts`. */
async function backfillTraining(counts: BackfillCounts): Promise<void> {
  const file = await loadTrainingReadings();
  const parts = ["r1", "r2", "opening"] as const;
  await platformTx(async (tx) => {
    const existing = await tx.promoReading.findMany({ where: { readerModel: TRAINING_READER_MODEL, orgId: null, promoId: null }, select: { part: true, codeKey: true, rubricVersion: true } });
    const seen = new Set(existing.map((r) => `${r.part}|${r.rubricVersion}|${r.codeKey}`));
    const rows: Prisma.PromoReadingCreateManyInput[] = [];
    for (const promo of file.promos) {
      for (const part of parts) {
        const answers = promo[part];
        if (!answers) continue;
        const rubricVersion = file.rubricVersions[part];
        counts.trainingReadingsByPart[part] = (counts.trainingReadingsByPart[part] ?? 0) + 1;
        if (seen.has(`${part}|${rubricVersion}|${promo.codeKey}`)) {
          counts.trainingReadingsExisting++;
          continue;
        }
        rows.push({
          orgId: null, promoId: null, versionId: null, codeKey: promo.codeKey, copyHash: promo.copyHash, part, rubricVersion, readerModel: TRAINING_READER_MODEL, run: 1,
          answers: { ...answers, _source: { testbed: file.sources[part], promoNumber: promo.n, copyHashOf: file.copyHashOf } } as Prisma.InputJsonValue,
        });
      }
    }
    if (rows.length) counts.trainingReadingsCreated += (await tx.promoReading.createMany({ data: rows })).count;

    const v1 = await tx.promoModelVersion.findUnique({ where: { id: "v1" }, select: { id: true } });
    if (!v1) {
      const art = (await loadModelArtifact()) as unknown as Record<string, unknown>;
      const hasProduction = await tx.promoModelVersion.findFirst({ where: { status: "production" }, select: { id: true } });
      const trainedThrough = file.promos.map((p) => p.launchMonth).filter((m) => /^\d{4}-\d{2}$/.test(m)).sort().at(-1);
      await tx.promoModelVersion.create({
        data: {
          id: "v1",
          status: hasProduction ? "candidate" : "production",
          config: { model: art.model, version: art.version, createdAt: art.createdAt, nTrain: art.nTrain, nTrainByBucket: art.nTrainByBucket, target: art.target, weights: art.weights, copyOnlyBelowProductCount: art.copyOnlyBelowProductCount } as Prisma.InputJsonValue,
          metrics: V1_METRICS,
          artifactHash: createHash("sha256").update(JSON.stringify(art)).digest("hex"),
          trainedThrough: trainedThrough ? new Date(`${trainedThrough}-01T00:00:00Z`) : null,
          promotedAt: hasProduction ? null : new Date(),
        },
      });
      counts.modelVersionCreated = true;
    }
  });
}

/** Run the backfill once over every organization (or only `organizationIds`, for tests). Returns counts only. */
export async function runPromoModelBackfill(options: { organizationIds?: string[] } = {}): Promise<BackfillCounts> {
  const counts: BackfillCounts = {
    organizations: 0, promos: 0, copiesSkipped: 0, deletedSkipped: 0, versionsCreated: 0, versionsExisting: 0, emptyTextSkipped: 0,
    creativeCodes: 0, aliasCodes: 0, aliasCodesFromPerformance: 0, bucketsSet: 0, mailMonthsSet: 0,
    trainingReadingsCreated: 0, trainingReadingsExisting: 0, trainingReadingsByPart: {}, modelVersionCreated: false, promosMatchingTrainingCodes: 0,
  };
  await backfillTraining(counts);
  const [mailMonths, file] = await Promise.all([mailMonthsByCode(), loadTrainingReadings()]);
  const trainingKeys = new Set(file.promos.map((p) => p.codeKey));
  const orgs = await rawPrisma().organization.findMany({
    where: options.organizationIds ? { id: { in: options.organizationIds } } : {},
    select: { id: true },
    orderBy: { createdAt: "asc" },
  });
  for (const org of orgs) {
    counts.organizations++;
    await backfillOrganization(org.id, { mailMonths, trainingKeys }, counts);
  }
  return counts;
}
