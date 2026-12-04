import type { Prisma } from "@prisma/client";

/**
 * A promo's lifecycle (`promos.lifecycle`): draft (a promo project's promo before launch) → live → retired.
 * A draft promo holds no copy and is not a real promo yet: nothing from it goes to the Brain, and it is left out of the
 * Promo Model, results, best performers, market views, iSpy/market comparisons, dedupe and every count or list of
 * promos until it goes live (docs/DATA-MODEL.md "Promo projects, drafts and Copy tools"). Its promo project page shows
 * it.
 *
 * Spread into every Prisma promo read: `where: { ...NOT_DRAFT_PROMO, ... }`. In raw SQL write the condition inline
 * (`AND p.lifecycle <> 'draft'`), never as a composed fragment. `apps/web/src/features/promos/draft-filter.test.ts`
 * fails when a promo reader leaves it out.
 */
export const NOT_DRAFT_PROMO = { lifecycle: { not: "draft" } } as const satisfies Prisma.PromoWhereInput;

/** The lifecycle value of a promo project's promo before launch. */
export const DRAFT_LIFECYCLE = "draft";

export const isDraftPromo = (promo: { lifecycle?: string | null } | null | undefined): boolean => promo?.lifecycle === DRAFT_LIFECYCLE;
