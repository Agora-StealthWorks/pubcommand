/**
 * Console → Promo model → Duplicates (docs/PROMO-MODEL.md, "Reviewing possible duplicates").
 *
 * `listDuplicateFlags()` reads the promo_duplicate_flags rows with both promos side by side (platform read: the
 * promos can be in different organizations). `resolveDuplicateFlag()` carries out a person's decision:
 *   merge          the loser folds into the winner (dedupe.ts `foldPromo`: soft merge, children move);
 *   version        the same, but the loser's copy first becomes a promo_versions row on the winner, labelled
 *                  "Version: <loser's title>" (status retired or live): same promo, different version;
 *   not_duplicate  nothing moves; the pair is never flagged again (planDedupe skips every pair with a flag row).
 * Every decision sets status, reviewed_by_id, reviewed_at and reason, and writes one platform audit entry
 * (`promo.duplicate_resolved`, target `promo_duplicate_flag`) with every moved row id so it can be reversed by hand.
 */
import { NOT_DRAFT_PROMO, appendPlatformAudit, platformTx, type Prisma } from "@pubcommand/db";
import { foldPromo } from "./dedupe";
import { cleanForModel, wordCount } from "./pipeline";
import { copyHash } from "./readers/run";
import { DISPLAY_SELECT, displayNamesOf, loadRegistryIndex } from "./registry-links";

export const PREVIEW_WORDS = 300;
export type FlagStatus = "open" | "merged" | "not_duplicate" | "variant";
export type Decision = "merge" | "version" | "not_duplicate";
export const DECISION_STATUS: Record<Decision, FlagStatus> = { merge: "merged", version: "variant", not_duplicate: "not_duplicate" };
export const STATUS_LABELS: Record<FlagStatus, string> = { open: "Open", merged: "Merged", not_duplicate: "Not a duplicate", variant: "Linked as version" };

export type FlagSide = {
  id: string;
  /** Set when this promo was merged into another since it was flagged: the promo it lives on now. */
  mergedIntoId: string | null;
  title: string;
  organization: string;
  organizationId: string;
  brand: string;
  publisher: string | null;
  creativeCodes: string[];
  createdAt: Date;
  wordCount: number;
  analyses: number;
  /** It has a promo project (Calendar): it must be the one kept, never merged away. */
  hasProject: boolean;
  band: string | null;
  preview: string;
  previewTruncated: boolean;
};

export type FlagCard = {
  id: string;
  rule: string;
  score: number | null;
  /** How to read the score: Jev's probability that the pair is one creative, or the text similarity. */
  scoreKind: "jev" | "jaccard" | null;
  reason: string | null;
  status: FlagStatus;
  reviewedById: string | null;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
  left: FlagSide | null;
  right: FlagSide | null;
  /** The suggested winner: a creative code, then more analyses, then the older promo. */
  suggestedWinnerId: string | null;
};

const firstWords = (text: string, n: number) => {
  const words = text.split(/\s+/).filter(Boolean);
  return { text: words.slice(0, n).join(" "), truncated: words.length > n };
};

/** The winner the dedupe rules would pick: a creative code, then more analyses, then the older row. */
export function suggestWinner(
  a: Pick<FlagSide, "id" | "creativeCodes" | "analyses" | "createdAt"> & { hasProject?: boolean },
  b: Pick<FlagSide, "id" | "creativeCodes" | "analyses" | "createdAt"> & { hasProject?: boolean },
): string {
  // A promo with a promo project can only be kept (dedupe refuses to merge it away).
  if (Boolean(a.hasProject) !== Boolean(b.hasProject)) return a.hasProject ? a.id : b.id;
  const ca = a.creativeCodes.length ? 1 : 0;
  const cb = b.creativeCodes.length ? 1 : 0;
  if (ca !== cb) return ca > cb ? a.id : b.id;
  if (a.analyses !== b.analyses) return a.analyses > b.analyses ? a.id : b.id;
  return a.createdAt.getTime() <= b.createdAt.getTime() ? a.id : b.id;
}

/** Open flags (default) or reviewed ones, newest first, with both promos. */
export async function listDuplicateFlags(options: { show?: "open" | "resolved"; limit?: number } = {}): Promise<FlagCard[]> {
  const show = options.show ?? "open";
  // Publisher names come from the registry record (promos.publisher_ref_id); the old text only for unlinked promos.
  const registry = await loadRegistryIndex();
  return platformTx(async (tx) => {
    const flags = await tx.promoDuplicateFlag.findMany({
      where: show === "open" ? { status: "open" } : { status: { not: "open" } },
      orderBy: show === "open" ? [{ score: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }] : [{ reviewedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      take: options.limit ?? 200,
    });
    const promoIds = [...new Set(flags.flatMap((f) => [f.leftPromoId, f.rightPromoId]))];
    const promos = await tx.promo.findMany({
      where: { ...NOT_DRAFT_PROMO, id: { in: promoIds } },
      select: {
        id: true, title: true, ...DISPLAY_SELECT, sourceText: true, createdAt: true, mergedIntoId: true, organizationId: true, currentPredictionId: true,
        organization: { select: { name: true } }, brand: { select: { name: true } },
        versions: { where: { isPrimary: true }, select: { text: true, wordCount: true }, take: 1 },
        codes: { where: { kind: "creative" }, select: { code: true } },
        _count: { select: { analyses: true } },
        project: { select: { id: true } },
      },
    });
    const predictionIds = promos.flatMap((p) => (p.currentPredictionId ? [p.currentPredictionId] : []));
    const predictions = predictionIds.length ? await tx.promoPrediction.findMany({ where: { id: { in: predictionIds } }, select: { id: true, band: true } }) : [];
    const band = new Map(predictions.map((p) => [p.id, p.band]));
    const reviewerIds = [...new Set(flags.flatMap((f) => (f.reviewedById ? [f.reviewedById] : [])))];
    const reviewers = reviewerIds.length ? await tx.user.findMany({ where: { id: { in: reviewerIds } }, select: { id: true, name: true, email: true } }) : [];
    const reviewer = new Map(reviewers.map((u) => [u.id, u.name || u.email]));

    const sides = new Map<string, FlagSide>(
      promos.map((p) => {
        const primary = p.versions[0];
        const text = primary?.text || p.sourceText;
        const preview = firstWords(text, PREVIEW_WORDS);
        return [
          p.id,
          {
            id: p.id, mergedIntoId: p.mergedIntoId, title: p.title, organization: p.organization.name, organizationId: p.organizationId, brand: p.brand.name, publisher: displayNamesOf(registry, p).publisher,
            creativeCodes: p.codes.map((c) => c.code), createdAt: p.createdAt, wordCount: primary?.wordCount || wordCount(p.sourceText), analyses: p._count.analyses, hasProject: Boolean(p.project),
            band: p.currentPredictionId ? (band.get(p.currentPredictionId) ?? null) : null, preview: preview.text, previewTruncated: preview.truncated,
          },
        ];
      }),
    );
    return flags.map((f) => {
      const left = sides.get(f.leftPromoId) ?? null;
      const right = sides.get(f.rightPromoId) ?? null;
      return {
        id: f.id, rule: f.rule, score: f.score, scoreKind: f.score == null ? null : f.reason?.startsWith("Jev:") ? "jev" : "jaccard", reason: f.reason,
        status: f.status as FlagStatus, reviewedById: f.reviewedById, reviewedBy: f.reviewedById ? (reviewer.get(f.reviewedById) ?? null) : null, reviewedAt: f.reviewedAt, createdAt: f.createdAt,
        left, right, suggestedWinnerId: left && right ? suggestWinner(left, right) : null,
      } satisfies FlagCard;
    });
  });
}

export class ReviewError extends Error {}

export type ResolveInput = {
  flagId: string;
  decision: Decision;
  actorId: string;
  /** merge / version: the promo that stays (must be one of the pair). */
  winnerId?: string | null;
  /** version: the status of the new version (default retired). */
  versionStatus?: "retired" | "live";
  reason?: string | null;
};

export type ResolveResult = { status: FlagStatus; winnerId: string | null; loserId: string | null; versionId: string | null };

const DEFAULT_REASON: Record<Decision, string> = {
  merge: "Merged in the console duplicate review.",
  version: "Linked as a version in the console duplicate review.",
  not_duplicate: "Not a duplicate (console duplicate review).",
};

/** Carry out a reviewer's decision on one open flag. Throws ReviewError with a message for the reviewer. */
export async function resolveDuplicateFlag(input: ResolveInput): Promise<ResolveResult> {
  const reason = (input.reason ?? "").trim().slice(0, 500) || DEFAULT_REASON[input.decision];
  const status = DECISION_STATUS[input.decision];
  const flag = await platformTx((tx) => tx.promoDuplicateFlag.findUnique({ where: { id: input.flagId } }));
  if (!flag) throw new ReviewError("That flag no longer exists.");
  if (flag.status !== "open") throw new ReviewError("That pair was already reviewed.");
  const review = { status, reason, reviewedById: input.actorId, reviewedAt: new Date() };
  /** Claim the open flag inside the transaction: a second click (or a second reviewer) changes nothing. */
  const claim = async (tx: Prisma.TransactionClient) => {
    const n = await tx.promoDuplicateFlag.updateMany({ where: { id: flag.id, status: "open" }, data: review });
    if (n.count !== 1) throw new ReviewError("That pair was already reviewed.");
  };

  if (input.decision === "not_duplicate") {
    await platformTx(claim);
    await appendPlatformAudit({
      actorId: input.actorId, action: "promo.duplicate_resolved", targetType: "promo_duplicate_flag", targetId: flag.id,
      metadata: { decision: input.decision, status, leftPromoId: flag.leftPromoId, rightPromoId: flag.rightPromoId, rule: flag.rule, score: flag.score, reason },
    });
    return { status, winnerId: null, loserId: null, versionId: null };
  }

  const winnerId = input.winnerId ?? "";
  if (winnerId !== flag.leftPromoId && winnerId !== flag.rightPromoId) throw new ReviewError("Choose which promo to keep.");
  const loserId = winnerId === flag.leftPromoId ? flag.rightPromoId : flag.leftPromoId;
  const pair = await platformTx((tx) =>
    tx.promo.findMany({
      where: { ...NOT_DRAFT_PROMO, id: { in: [winnerId, loserId] } },
      select: { id: true, title: true, filename: true, promoCode: true, sourceText: true, inputType: true, deletedAt: true, mergedIntoId: true, organizationId: true, brandId: true },
    }),
  );
  const winner = pair.find((p) => p.id === winnerId);
  const loser = pair.find((p) => p.id === loserId);
  if (!winner || !loser) throw new ReviewError("One of these promos no longer exists.");
  if (winner.deletedAt || winner.mergedIntoId) throw new ReviewError(`"${winner.title}" was already merged or deleted. Choose the other promo to keep, or mark the pair not a duplicate.`);
  if (loser.deletedAt || loser.mergedIntoId) throw new ReviewError(`"${loser.title}" was already merged or deleted. Mark the pair not a duplicate to close it.`);

  const versionStatus = input.versionStatus === "live" ? "live" : "retired";
  type VersionStep = { versionId: string | null; created: boolean; previous: { promoId: string; label: string; status: string; isPrimary: boolean } | null; sameCopyAs: string | null };
  const before = async (tx: Prisma.TransactionClient): Promise<VersionStep> => {
    await claim(tx);
    if (input.decision !== "version") return { versionId: null, created: false, previous: null, sameCopyAs: null };
    // The loser's copy: its primary version (else its current one), else its uploaded text.
    const own =
      (await tx.promoVersion.findFirst({ where: { promoId: loser.id, isPrimary: true }, orderBy: { createdAt: "asc" } })) ??
      (await tx.promoVersion.findFirst({ where: { promoId: loser.id }, orderBy: { createdAt: "desc" } }));
    const text = own?.text || loser.sourceText;
    if (!text.trim()) throw new ReviewError(`"${loser.title}" has no copy to keep as a version. Merge it instead.`);
    const hash = own?.copyHash ?? copyHash(cleanForModel(text, { promoCode: loser.promoCode, fileName: loser.filename, title: loser.title }) || text);
    const label = `Version: ${loser.title}`.slice(0, 200);
    const same = await tx.promoVersion.findFirst({ where: { promoId: winner.id, copyHash: hash }, select: { id: true } });
    if (same) return { versionId: same.id, created: false, previous: null, sameCopyAs: same.id };
    if (own) {
      await tx.promoVersion.update({ where: { id: own.id }, data: { promoId: winner.id, organizationId: winner.organizationId, brandId: winner.brandId, isPrimary: false, label, status: versionStatus } });
      return { versionId: own.id, created: false, previous: { promoId: loser.id, label: own.label, status: own.status, isPrimary: own.isPrimary }, sameCopyAs: null };
    }
    const created = await tx.promoVersion.create({
      data: {
        organizationId: winner.organizationId, brandId: winner.brandId, promoId: winner.id, label, status: versionStatus,
        source: loser.inputType === "docx" ? "docx" : loser.inputType === "pdf" ? "pdf_text" : "pasted", text, copyHash: hash, wordCount: wordCount(text), createdById: input.actorId,
      },
      select: { id: true },
    });
    return { versionId: created.id, created: true, previous: null, sameCopyAs: null };
  };

  let folded: Awaited<ReturnType<typeof foldPromo<VersionStep>>>;
  try {
    folded = await foldPromo(loser.id, winner.id, before);
  } catch (error) {
    if (error instanceof ReviewError) throw error;
    console.error("[promo-model] duplicate review failed", error);
    throw new ReviewError(`Could not ${input.decision === "merge" ? "merge" : "link"} these promos: nothing was changed. ${error instanceof Error ? error.message.split("\n").slice(-1)[0]!.slice(0, 160) : ""}`.trim());
  }
  const { change, result } = folded;
  const version = folded.before ?? null;
  await appendPlatformAudit({
    actorId: input.actorId, action: "promo.duplicate_resolved", targetType: "promo_duplicate_flag", targetId: flag.id,
    metadata: {
      decision: input.decision, status, rule: flag.rule, score: flag.score, reason, winnerId: winner.id, loserId: loser.id,
      from: { organizationId: loser.organizationId, brandId: loser.brandId }, to: { organizationId: winner.organizationId, brandId: winner.brandId },
      ...(version?.versionId ? { version: { id: version.versionId, created: version.created, status: versionStatus, previous: version.previous, sameCopyAs: version.sameCopyAs } } : {}),
      movedIds: change.movedIds, versionMap: change.versionMap ?? {}, renamedFiles: change.renamedFiles ?? {}, promoCodeSet: change.promoCodeSet ?? null,
      movedRows: result.movedRows, conflicts: result.conflicts.slice(0, 20),
    } as Prisma.InputJsonValue,
  });
  return { status, winnerId: winner.id, loserId: loser.id, versionId: version?.versionId ?? null };
}
