import { NOT_DRAFT_PROMO, platformTx, type Prisma } from "@pubcommand/db";
import { mainBrain } from "../main-brain/db";
import { uniqueMainSlug } from "../main-brain/learn";
import {
  correctionsNote,
  MODEL_CARD_KEY,
  modelCardNote,
  PROMO_MODEL_FOLDER,
  PROMO_MODEL_SOURCE,
  ruleKey,
  ruleNotes,
  trackingKey,
  trackingNote,
  type BrainNoteDraft,
  type ProductionVersion,
} from "./brain-notes";
import { loadUngraded, withoutUngraded } from "./ungraded";
import { RULES, ruleStatusNow, type RuleHistoryPoint } from "./rules";
import { loadTrackedVersions } from "./versions";
import { trainingGroupRows } from "./artifacts";
import { buildPastResults, pastSource, type PastPrediction, type PastVersionResults } from "./past-results";
import { normalizeCode } from "../../../../../modules/promo-studio/performance";
import {
  averageAnswers,
  buildTrackingReport,
  isPreMail,
  judgedPredictions,
  previousMonth,
  reportMonth,
  ruleEvidence,
  type AnsweredPrediction,
  type RuleEvidence,
  type TrackedPrediction,
  type TrackingReport,
} from "./tracking";

/**
 * Promo Model v1: loading the tracking inputs, and writing the Master Brain notes (job promo-model.brain).
 * Notes are keyed (promo-model:…) so a rerun updates them in place. A note staff edited (editedAt) or archived
 * (deletedAt) is never overwritten or brought back.
 */

const monthStart = (month: string) => new Date(`${month}-01T00:00:00Z`);
const nextMonthStart = (month: string) => {
  const date = monthStart(month);
  date.setUTCMonth(date.getUTCMonth() + 1);
  return date;
};

/**
 * Every prediction with its pull rank, whether it was scored pre-mail, and whether its code is a re-run.
 * `orgId` keeps only one organization's predictions (its Promos → Promo Model page); omit it for the platform report.
 */
export async function loadTrackedPredictions(tx: Prisma.TransactionClient, options: { orgId?: string } = {}): Promise<(TrackedPrediction & { readingIds: string[] })[]> {
  const all = await tx.promoPrediction.findMany({
    ...(options.orgId ? { where: { orgId: options.orgId } } : {}),
    select: {
      id: true,
      promoId: true,
      codeKey: true,
      creativeCode: true,
      product: true,
      bucket: true,
      scoredAt: true,
      mailMonth: true,
      scoreFinal: true,
      scoreCopy: true,
      scoreProductAvg: true,
      scoreH2h: true,
      percentile: true,
      band: true,
      late: true,
      pullRank: true,
      pullMeasuredAt: true,
      readingIds: true,
      modelVersion: true,
      parts: true,
    },
    orderBy: { scoredAt: "asc" },
  });
  // Predictions of ungraded promos (Pro) are not tracked, even ones made before their publication became ungraded.
  const rows = withoutUngraded(await loadUngraded(tx), all);
  const keys = [...new Set(rows.map((row) => row.codeKey).filter((key): key is string => Boolean(key)))];
  const reruns = keys.length
    ? await tx.promoPull.findMany({ where: { kind: "frozen30", source: "reporting", isRerun: true, codeKey: { in: keys } }, select: { codeKey: true, bucket: true } })
    : [];
  const rerun = new Set(reruns.map((row) => `${row.bucket}:${row.codeKey}`));
  return rows.map(({ parts, promoId: _promoId, ...row }) => ({ ...row, preMail: isPreMail(parts), isRerun: Boolean(row.codeKey && rerun.has(`${row.bucket}:${row.codeKey}`)) }));
}

/** A code without its trailing variant number: TPUUNICORN1 and TPUUNICORN2 share TPUUNICORN. */
export const codeStem = (codeKey: string) => codeKey.replace(/\d+$/, "") || codeKey;

/**
 * Promo Backtest Data (console Promo Model page only): promos scored after they ran (backtests and late scorings, not
 * re-runs), each with its code's frozen 30-day result rank. Read at display time, in its own transaction; the
 * prediction's own pull_rank stays reserved for pre-mail predictions. Never shown to readers or organizations.
 *
 * A promo counts as "used to build the model" when its code, or a sibling code with the same stem, is in the training
 * corpus, or when its copy is a testbed reading's copy (the same text under another code): the fair row stays fair.
 */
export async function loadPastResults(): Promise<PastVersionResults[]> {
  const training = await trainingGroupRows();
  return platformTx(async (tx) => {
    const [rows, versions] = await Promise.all([
      tx.promoPrediction.findMany({
        where: { codeKey: { not: null } },
        select: { id: true, promoId: true, codeKey: true, bucket: true, modelVersion: true, scoredAt: true, percentile: true, scoreCopy: true, band: true, late: true, copyHash: true, parts: true },
      }),
      tx.promoModelVersion.findMany({ select: { id: true, status: true }, orderBy: { createdAt: "desc" } }),
    ]);
    // Predictions of ungraded promos (Pro) are left out, even ones made before their publication became ungraded.
    const past = withoutUngraded(await loadUngraded(tx), rows).filter((row) => !isPreMail(row.parts) || row.late);
    if (!past.length) return [];
    const keys = [...new Set(past.map((row) => row.codeKey!))];
    const promoIds = [...new Set(past.map((row) => row.promoId).filter((id): id is string => Boolean(id)))];
    const hashes = [...new Set(past.map((row) => row.copyHash))];
    const [pulls, promos, testbedCopies] = await Promise.all([
      tx.promoPull.findMany({ where: { kind: "frozen30", source: "reporting", codeKey: { in: keys } }, select: { codeKey: true, bucket: true, pullRank: true, isRerun: true } }),
      promoIds.length ? tx.promo.findMany({ where: { ...NOT_DRAFT_PROMO, id: { in: promoIds } }, select: { id: true, source: true } }) : Promise.resolve([]),
      tx.promoReading.findMany({ where: { readerModel: "claude-testbed", copyHash: { in: hashes } }, select: { copyHash: true }, distinct: ["copyHash"] }),
    ]);
    const result = new Map(pulls.map((pull) => [`${pull.bucket}:${pull.codeKey}`, pull]));
    const sourceOf = new Map(promos.map((promo) => [promo.id, promo.source]));
    const trainedStems = new Set(training.map((row) => codeStem(normalizeCode(row.key))));
    const testbedHashes = new Set(testbedCopies.map((row) => row.copyHash));
    const out: PastPrediction[] = [];
    for (const row of past) {
      const pull = result.get(`${row.bucket}:${row.codeKey}`);
      if (!pull || pull.isRerun) continue;
      out.push({
        id: row.id,
        codeKey: row.codeKey!,
        bucket: row.bucket,
        modelVersion: row.modelVersion,
        scoredAt: row.scoredAt,
        percentile: row.percentile,
        scoreCopy: row.scoreCopy,
        band: row.band,
        resultRank: pull.pullRank,
        trained: trainedStems.has(codeStem(row.codeKey!)) || testbedHashes.has(row.copyHash),
        source: pastSource(row.promoId ? sourceOf.get(row.promoId) : null),
      });
    }
    const order = versions.sort((a, b) => Number(b.status === "production") - Number(a.status === "production")).map((v) => v.id);
    return buildPastResults(out, order);
  });
}

/** Distinct creative codes whose earliest mail date falls in the month (Reporting's sales_records). */
export async function mailedInMonth(tx: Prisma.TransactionClient, month: string): Promise<number> {
  const [row] = await tx.$queryRaw<{ n: bigint }[]>`
    SELECT count(*) AS n FROM (
      SELECT regexp_replace(upper(creative_code), '[^A-Z0-9]', '', 'g') AS code_key, min(mail_date) AS first_mail
      FROM sales_records WHERE mail_date IS NOT NULL
      GROUP BY 1
    ) codes
    WHERE code_key NOT IN ('', '0') AND first_mail >= ${monthStart(month)}::date AND first_mail < ${nextMonthStart(month)}::date`;
  return Number(row?.n ?? 0);
}

/** Judged predictions with their averaged reader answers, for the rules' live evidence. */
async function answeredPredictions(tx: Prisma.TransactionClient, predictions: (TrackedPrediction & { readingIds: string[] })[]): Promise<AnsweredPrediction[]> {
  const judged = judgedPredictions(predictions) as (TrackedPrediction & { pullRank: number; readingIds: string[] })[];
  const ids = [...new Set(judged.flatMap((row) => row.readingIds))];
  const readings = ids.length ? await tx.promoReading.findMany({ where: { id: { in: ids } }, select: { id: true, part: true, answers: true } }) : [];
  const byId = new Map(readings.map((reading) => [reading.id, reading]));
  return judged.map((row) => ({
    product: row.product,
    bucket: row.bucket,
    pullRank: row.pullRank,
    answers: averageAnswers(row.readingIds.map((id) => byId.get(id)).filter((reading): reading is NonNullable<typeof reading> => Boolean(reading))),
  }));
}

export type TrackingView = { report: TrackingReport; evidence: Map<string, RuleEvidence>; production: ProductionVersion; lastBrainUpdate: Date | null };

/** The live tracking report for a month (default: the month a run today reports on) and each rule's evidence. */
export async function loadTracking(options: { month?: string; now?: Date } = {}): Promise<TrackingView> {
  const now = options.now ?? new Date();
  const month = options.month ?? reportMonth(now);
  const data = await platformTx(async (tx) => {
    const predictions = await loadTrackedPredictions(tx);
    const [mailed, answered, production, versions] = await Promise.all([
      mailedInMonth(tx, month),
      answeredPredictions(tx, predictions),
      tx.promoModelVersion.findFirst({ where: { status: "production" }, select: { id: true, trainedThrough: true, promotedAt: true }, orderBy: { promotedAt: "desc" } }),
      loadTrackedVersions(tx),
    ]);
    return { predictions, mailed, answered, production, versions };
  });
  const notes = await mainBrain((tx) =>
    tx.mainBrainNote.findMany({ where: { key: { in: [trackingKey(previousMonth(month)), MODEL_CARD_KEY] } }, select: { key: true, originMeta: true, updatedAt: true } }),
  );
  const previousMeta = notes.find((note) => note.key === trackingKey(previousMonth(month)))?.originMeta as { report?: { copyAddsNothing?: boolean | null } } | null;
  const report = buildTrackingReport({ predictions: data.predictions, month, now, mailed: data.mailed, previous: previousMeta?.report ? { copyAddsNothing: previousMeta.report.copyAddsNothing ?? null } : null, drift: null, versions: data.versions });
  const evidence = new Map(RULES.map((rule) => [rule.id, ruleEvidence(rule, data.answered)]));
  return { report, evidence, production: data.production, lastBrainUpdate: notes.find((note) => note.key === MODEL_CARD_KEY)?.updatedAt ?? null };
}

export type NoteWrite = "created" | "updated" | "unchanged" | "kept";

/** Write one keyed note: create it, update it, or leave it (unchanged, or kept because staff edited or archived it). */
export async function upsertPromoModelNote(draft: BrainNoteDraft): Promise<{ result: NoteWrite; id: string | null }> {
  return mainBrain(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${draft.key}))`;
    const existing = await tx.mainBrainNote.findUnique({ where: { key: draft.key }, select: { id: true, title: true, body: true, folder: true, originMeta: true, editedAt: true, deletedAt: true } });
    const meta = (draft.meta ?? {}) as Prisma.InputJsonValue;
    if (existing) {
      if (existing.editedAt || existing.deletedAt) return { result: "kept", id: existing.id };
      if (existing.title === draft.title && existing.body === draft.body && existing.folder === PROMO_MODEL_FOLDER && JSON.stringify(existing.originMeta ?? {}) === JSON.stringify(draft.meta ?? {})) {
        return { result: "unchanged", id: existing.id };
      }
      await tx.mainBrainNote.update({ where: { id: existing.id }, data: { title: draft.title, body: draft.body, folder: PROMO_MODEL_FOLDER, originMeta: meta } });
      return { result: "updated", id: existing.id };
    }
    const created = await tx.mainBrainNote.create({
      data: { key: draft.key, title: draft.title, slug: await uniqueMainSlug(tx, draft.title), body: draft.body, folder: PROMO_MODEL_FOLDER, niche: "finance", origin: "IMPORTED", source: PROMO_MODEL_SOURCE, originMeta: meta },
      select: { id: true },
    });
    return { result: "created", id: created.id };
  });
}

export type BrainRunSummary = { month: string; measured: number; created: number; updated: number; unchanged: number; kept: number; alarms: number; modelCardId: string | null };

/**
 * Write every Promo model note: the model card, one note per rule (status and live evidence, with a month of history
 * added each run), the corrections of record and the month's tracking report.
 */
export async function runPromoModelBrain(options: { now?: Date } = {}): Promise<BrainRunSummary> {
  const now = options.now ?? new Date();
  const view = await loadTracking({ now });
  const month = view.report.month;

  const ruleRows = await mainBrain((tx) => tx.mainBrainNote.findMany({ where: { key: { in: RULES.map((rule) => ruleKey(rule.id)) } }, select: { key: true, originMeta: true } }));
  const history = new Map<string, RuleHistoryPoint[]>();
  for (const rule of RULES) {
    const stored = (ruleRows.find((row) => row.key === ruleKey(rule.id))?.originMeta as { history?: RuleHistoryPoint[] } | null)?.history ?? [];
    const evidence = view.evidence.get(rule.id);
    const point: RuleHistoryPoint | null = evidence && evidence.correlation.status === "ok" ? { month, r: evidence.correlation.r, n: evidence.correlation.n } : null;
    history.set(rule.id, [...stored.filter((entry) => entry.month !== month), ...(point ? [point] : [])]);
  }

  const drafts: BrainNoteDraft[] = [modelCardNote(view.production, view.report), correctionsNote(), ...ruleNotes(view.evidence, history, ruleStatusNow), trackingNote(view.report)];
  const summary: BrainRunSummary = { month, measured: view.report.measured, created: 0, updated: 0, unchanged: 0, kept: 0, alarms: view.report.alarms.filter((alarm) => alarm.state === "alarm").length, modelCardId: null };
  for (const draft of drafts) {
    const { result, id } = await upsertPromoModelNote(draft);
    summary[result] += 1;
    if (draft.key === MODEL_CARD_KEY) summary.modelCardId = id;
  }
  return summary;
}

/** On boot: write the notes if the model card is missing (never blocks boot; the monthly job keeps them current). */
export async function ensurePromoModelNotes(): Promise<BrainRunSummary | null> {
  const card = await mainBrain((tx) => tx.mainBrainNote.findUnique({ where: { key: MODEL_CARD_KEY }, select: { id: true } }));
  if (card) return null;
  return runPromoModelBrain();
}
