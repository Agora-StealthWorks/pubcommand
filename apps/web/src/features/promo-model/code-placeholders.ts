/**
 * Placeholders made from Reporting fold into the real promo (docs/PROMO-MODEL.md, "A record for every promo with results").
 *
 * The results-records job (results-records.ts) makes a placeholder promo for a creative code that has results in
 * Reporting and no promo yet: the code as its title, no copy. When the real promo arrives later (a VidRipper capture,
 * an email, an upload) with the same creative code (spaces and punctuation ignored), the placeholder is a duplicate.
 *
 * `foldCodePlaceholders()` finds each untouched placeholder (source results_records, no copy, no versions, no
 * analyses, no files) whose creative code is the creative code of exactly one other live promo, and folds it into that
 * promo with dedupe.ts `foldPromo` (soft: merged_into_id and deleted_at, its rows follow it, old links still resolve):
 * - same organization: folded; a placeholder in the console workspace (no organization was found for it) folds into
 *   another organization's promo only when their publications agree (or one has none);
 * - otherwise flagged in promo_duplicate_flags for a person (never moved across organizations by a code alone).
 * Both promos are checked again inside the fold's transaction.
 * A placeholder someone has added copy to, or a code on two or more other promos, is left alone. Every fold is audited
 * (platform audit, with what moved). Runs after a promo's codes are saved (codes.ts) and nightly
 * (job promo-model.fold-placeholders). Idempotent.
 */
import { NOT_DRAFT_PROMO, appendOrgAudit, appendPlatformAudit, platformTx, type Prisma } from "@pubcommand/db";
import { CONSOLE_SLUG, foldPromo } from "./dedupe";

export const FOLD_PLACEHOLDERS_JOB = "promo-model.fold-placeholders";
export const PLACEHOLDER_SOURCE = "results_records";

export type FoldPlaceholdersResult = { checked: number; folded: number; flagged: number; ambiguous: number; errors: string[]; foldedIds: { loserId: string; winnerId: string; codeKey: string }[] };

type Candidate = { id: string; organizationId: string; publicationRefId: string | null; codeKey: string };

/** Untouched placeholders, optionally only those with these code keys. */
async function placeholders(codeKeys?: string[]): Promise<Candidate[]> {
  if (codeKeys && !codeKeys.length) return [];
  const rows = await platformTx((tx) =>
    tx.promoCode.findMany({
      where: {
        kind: "creative",
        ...(codeKeys ? { codeKey: { in: codeKeys } } : {}),
        promo: {
          ...NOT_DRAFT_PROMO,
          source: PLACEHOLDER_SOURCE,
          deletedAt: null,
          mergedIntoId: null,
          sourceText: "",
          versions: { none: {} },
          analyses: { none: {} },
          files: { none: {} },
        },
      },
      select: { codeKey: true, promo: { select: { id: true, organizationId: true, publicationRefId: true } } },
    }),
  );
  return rows.map((r) => ({ id: r.promo.id, organizationId: r.promo.organizationId, publicationRefId: r.promo.publicationRefId, codeKey: r.codeKey }));
}

/** Fold placeholders into the real promo with the same creative code (all of them, or only these code keys). Never throws. */
export async function foldCodePlaceholders(options: { codeKeys?: string[]; actorId?: string | null; /** Tests: this console workspace instead of the one found by slug. */ consoleOrganizationId?: string } = {}): Promise<FoldPlaceholdersResult> {
  const result: FoldPlaceholdersResult = { checked: 0, folded: 0, flagged: 0, ambiguous: 0, errors: [], foldedIds: [] };
  try {
    const found = await placeholders(options.codeKeys);
    result.checked = found.length;
    if (!found.length) return result;
    const placeholderIds = new Set(found.map((p) => p.id));
    const [others, consoleOrg] = await platformTx((tx) =>
      Promise.all([
        tx.promoCode.findMany({
          where: { kind: "creative", codeKey: { in: [...new Set(found.map((p) => p.codeKey))] }, promo: { ...NOT_DRAFT_PROMO, deletedAt: null, mergedIntoId: null } },
          select: { codeKey: true, promo: { select: { id: true, organizationId: true, brandId: true, publicationRefId: true } } },
        }),
        options.consoleOrganizationId ? Promise.resolve({ id: options.consoleOrganizationId }) : tx.organization.findFirst({ where: { slug: CONSOLE_SLUG }, select: { id: true } }),
      ]),
    );
    for (const p of found) {
      const winners = [...new Map(others.filter((o) => o.codeKey === p.codeKey && !placeholderIds.has(o.promo.id)).map((o) => [o.promo.id, o.promo])).values()];
      if (!winners.length) continue;
      if (winners.length > 1) {
        result.ambiguous++;
        continue;
      }
      const winner = winners[0]!;
      try {
        // A console placeholder crosses into the winner's organization only when its publication agrees (or it has none).
        const samePublication = !p.publicationRefId || !winner.publicationRefId || p.publicationRefId === winner.publicationRefId;
        const foldable = winner.organizationId === p.organizationId || (p.organizationId === consoleOrg?.id && samePublication);
        if (!foldable) {
          // Another organization's promo: a person decides (never moved across organizations by a code alone).
          const [left, right] = p.id < winner.id ? [p.id, winner.id] : [winner.id, p.id];
          const [leftOrgId, rightOrgId] = left === p.id ? [p.organizationId, winner.organizationId] : [winner.organizationId, p.organizationId];
          const flag = await platformTx(async (tx) => {
            const made = await tx.promoDuplicateFlag.createMany({
              data: [{ leftPromoId: left, rightPromoId: right, leftOrgId, rightOrgId, rule: "same_code_placeholder", reason: "A placeholder made from Reporting has the same creative code as a promo in another organization." }],
              skipDuplicates: true,
            });
            return made.count ? tx.promoDuplicateFlag.findFirst({ where: { leftPromoId: left, rightPromoId: right }, select: { id: true } }) : null;
          });
          if (flag) {
            result.flagged++;
            await appendPlatformAudit({
              actorId: options.actorId ?? null, action: "promo.duplicate_flagged", targetType: "promo_duplicate_flag", targetId: flag.id,
              metadata: { rule: "same_code_placeholder", codeKey: p.codeKey, placeholderId: p.id, promoId: winner.id } as Prisma.InputJsonValue,
            });
          }
          continue;
        }
        // Checked again inside the fold's transaction: the placeholder is still untouched, and the winner (after any
        // merge) is still where it was decided.
        const recheck = async (tx: Prisma.TransactionClient) => {
          const ph = await tx.promo.findFirst({
            where: { ...NOT_DRAFT_PROMO, id: p.id, source: PLACEHOLDER_SOURCE, sourceText: "", deletedAt: null, mergedIntoId: null, versions: { none: {} }, analyses: { none: {} }, files: { none: {} } },
            select: { id: true },
          });
          if (!ph) throw new Error("the placeholder changed; left as it is");
          const w = await tx.promo.findFirst({ where: { ...NOT_DRAFT_PROMO, id: winner.id, deletedAt: null, mergedIntoId: null }, select: { organizationId: true } });
          if (!w || w.organizationId !== winner.organizationId) throw new Error("the promo with the code changed; left as it is");
        };
        const { change, result: moved } = await foldPromo(p.id, winner.id, recheck);
        result.folded++;
        result.foldedIds.push({ loserId: p.id, winnerId: winner.id, codeKey: p.codeKey });
        await appendPlatformAudit({
          actorId: options.actorId ?? null,
          action: "promo.placeholder_folded",
          targetType: "promo",
          targetId: p.id,
          metadata: {
            codeKey: p.codeKey, winnerId: winner.id,
            from: { organizationId: p.organizationId }, to: { organizationId: winner.organizationId, brandId: winner.brandId },
            movedIds: change.movedIds, versionMap: change.versionMap ?? {}, renamedFiles: change.renamedFiles ?? {}, promoCodeSet: change.promoCodeSet ?? null,
            movedRows: moved.movedRows, conflicts: moved.conflicts.slice(0, 20),
          } as Prisma.InputJsonValue,
        });
        await appendOrgAudit(winner.organizationId, {
          actorId: options.actorId ?? null, action: "promo.placeholder_folded", targetType: "promo", targetId: winner.id,
          metadata: { placeholderId: p.id, codeKey: p.codeKey },
        });
      } catch (error) {
        result.errors.push(`${p.codeKey}: ${(error instanceof Error ? error.message : String(error)).slice(0, 200)}`);
      }
    }
  } catch (error) {
    result.errors.push((error instanceof Error ? error.message : String(error)).slice(0, 200));
  }
  return result;
}
