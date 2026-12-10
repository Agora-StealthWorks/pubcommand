/**
 * Who sees a promo (docs/PROMO-MODEL.md "Who sees a promo"): every launched promo is shown to every organization, its
 * copy and analysis included (Stephen, 2026-12-10). Only drafts (a promo project's promo before launch) are hidden:
 * they stay with their organization until they go live (NOT_DRAFT_PROMO). Money (orders, revenue) is still shown only
 * to the owner and the console.
 *
 * There is no per-promo visibility choice, sharing switch or organization opt-out any more. The old stored staff
 * choice (`promos.visibility`, `visibility_source`) and the SQL function `promo_default_visibility()` are kept in the
 * database but no longer applied; the filters below are kept so every reader still has one place to ask.
 */
import { platformTx, type Prisma } from "@pubcommand/db";

import type { VisibilityState } from "./visibility-core";

export * from "./visibility-core";

/** Prisma filter for an organization reading its own promos: nothing is hidden (drafts are left out by NOT_DRAFT_PROMO). */
export const OWNER_VISIBLE: Prisma.PromoWhereInput = {};

/** Market reads by organizations: every market promo is shown. */
export const MARKET_VISIBLE: Prisma.PromoWhereInput = {};

const CONSOLE_SLUG = "pubcommand-console";
const consoleById = new Map<string, boolean>();

/** True for the admin console's workspace organization (it reads every promo, "platform" ones included). Cached. */
export async function isConsoleOrganization(organizationId: string): Promise<boolean> {
  const known = consoleById.get(organizationId);
  if (known !== undefined) return known;
  const org = await platformTx((tx) => tx.organization.findUnique({ where: { id: organizationId }, select: { slug: true } }));
  const value = org?.slug === CONSOLE_SLUG;
  consoleById.set(organizationId, value);
  return value;
}

/** The promo filter for an organization reading its own promos: nothing is hidden. Kept so readers have one place to ask. */
export async function ownerWhere(_organizationId: string): Promise<Prisma.PromoWhereInput> {
  return {};
}

/** A promo's visibility now: "All organizations" once launched, "Organization only" while a draft; null when there is no such promo. */
export async function readPromoVisibility(promoId: string): Promise<VisibilityState | null> {
  // draft-promos: reads drafts on purpose, to report them as draft.
  const promo = await platformTx((tx) => tx.promo.findUnique({ where: { id: promoId }, select: { lifecycle: true, visibilitySource: true } }));
  if (!promo) return null;
  if (promo.lifecycle === "draft" || promo.visibilitySource === "draft") return { value: "organization", source: "draft", defaultValue: "organization" };
  return { value: "all", source: "default", defaultValue: "all" };
}
