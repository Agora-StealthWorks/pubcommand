/**
 * Who sees a promo (docs/PROMO-MODEL.md "Who sees a promo"). Each promo has one visibility:
 * - organization: "Organization only": the owning organization (and the console) only;
 * - all: "All organizations": every organization, read-only (no money; the copy per the owner's "Include the copy"),
 *   still subject to the platform sharing switch and the owner's opt-out (sharing.ts);
 * - platform: "Platform admins only": the console only, hidden from every organization including the owner.
 *
 * `promos.visibility` is NULL until a platform admin sets it (`visibility_source` = 'staff'). While NULL the value is
 * the default, computed at read time in SQL by `promo_default_visibility(promo_id)` (migration
 * 20261201200000_promo_visibility), so it follows every change of links, creative codes and registry organization
 * links with no cache to recompute (migration 20261201230100 removed the console-workspace special case: console promos
 * follow the same rule). The rule, in order: a market promo (external) → all;
 * a creative code → all; a linked publication or publisher the reader cannot see (RLS) or that is deleted →
 * organization (fail closed); a capture of a public mailing (source intel-video:, intel-email: or ispy-, migration
 * 20261202170000) → all; no publication and no publisher → organization; its publication (else its publisher) linked to a PubCommand organization → organization; otherwise (not on
 * PubCommand) → all.
 */
import { appendOrgAudit, appendPlatformAudit, isDraftPromo, platformTx, type Prisma } from "@pubcommand/db";

import { DRAFT_VISIBILITY_REFUSAL, isVisibility, type PromoVisibility, type VisibilityState } from "./visibility-core";

export * from "./visibility-core";

/**
 * Prisma filter for reads by the owning organization: everything except "platform" promos. Only a platform admin can
 * make a promo "platform" (the default is never "platform"), so the stored
 * column decides. Use it inside AND (it is an OR).
 */
export const OWNER_VISIBLE: Prisma.PromoWhereInput = { OR: [{ visibility: null }, { visibility: { not: "platform" } }] };

/** Market reads by organizations: an external promo's default is always "all", so only a staff choice can hide it. */
export const MARKET_VISIBLE: Prisma.PromoWhereInput = { OR: [{ visibility: null }, { visibility: "all" }] };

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

/**
 * The promo filter for an organization reading its own promos: OWNER_VISIBLE ("Platform admins only" promos left
 * out), or nothing for the console workspace. Spread it into a where: `{ ...(await ownerWhere(orgId)) }`.
 */
export async function ownerWhere(organizationId: string): Promise<Prisma.PromoWhereInput> {
  return (await isConsoleOrganization(organizationId)) ? {} : { AND: [OWNER_VISIBLE] };
}

const asVisibility =(v: string | null | undefined): PromoVisibility => (isVisibility(v) ? v : "organization");

/** A promo's visibility now, or null when there is no such promo (platform read). */
export async function readPromoVisibility(promoId: string): Promise<VisibilityState | null> {
  // Drafts are read too (reported as source "draft"), so the console can say why their visibility is fixed.
  const [row] = await platformTx((tx) =>
    tx.$queryRaw<{ visibility: string | null; source: string; lifecycle: string; dflt: string | null }[]>`
      SELECT visibility, visibility_source AS source, lifecycle, promo_default_visibility(id) AS dflt FROM promos WHERE id = ${promoId}::uuid`,
  );
  if (!row) return null;
  const defaultValue = asVisibility(row.dflt);
  if (row.source === "draft" || row.lifecycle === "draft") return { value: "organization", source: "draft", defaultValue };
  const staff = row.source === "staff" && isVisibility(row.visibility);
  return { value: staff ? (row.visibility as PromoVisibility) : defaultValue, source: staff ? "staff" : "default", defaultValue };
}

/** Thrown by setPromoVisibility for a draft promo (its visibility is fixed until launch). */
export class DraftVisibilityError extends Error {
  constructor() {
    super(DRAFT_VISIBILITY_REFUSAL);
    this.name = "DraftVisibilityError";
  }
}

/**
 * Set a promo's visibility (platform admins; the caller checks). `next` null resets it to the default. Audited on the
 * platform and on the owning organization (`promo.visibility_set`, target promo) with the previous value. Returns the
 * state after, or null when the promo does not exist. Throws DraftVisibilityError for a draft promo: it stays
 * "Organization only" (visibility_source 'draft', tied by a CHECK) until it goes live.
 */
export async function setPromoVisibility(promoId: string, next: PromoVisibility | null, actorId: string | null): Promise<VisibilityState | null> {
  // draft-promos: reads drafts on purpose, to refuse them with a clear message.
  const promo = await platformTx((tx) => tx.promo.findUnique({ where: { id: promoId }, select: { id: true, organizationId: true, lifecycle: true, visibilitySource: true } }));
  if (!promo) return null;
  if (isDraftPromo(promo) || promo.visibilitySource === "draft") throw new DraftVisibilityError();
  const before = await readPromoVisibility(promoId);
  await platformTx((tx) =>
    tx.promo.update({ where: { id: promoId }, data: next ? { visibility: next, visibilitySource: "staff" } : { visibility: null, visibilitySource: "default" } }),
  );
  const after = await readPromoVisibility(promoId);
  const metadata = {
    visibility: after?.value ?? null,
    source: after?.source ?? null,
    previous: before?.value ?? null,
    previousSource: before?.source ?? null,
    reset: next === null,
    // Only the console sets a promo's visibility.
    via: "console",
  };
  await appendPlatformAudit({ actorId, action: "promo.visibility_set", targetType: "promo", targetId: promoId, metadata: { ...metadata, organizationId: promo.organizationId } });
  await appendOrgAudit(promo.organizationId, { actorId, action: "promo.visibility_set", targetType: "promo", targetId: promoId, metadata });
  return after;
}
