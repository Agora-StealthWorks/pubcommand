/**
 * Which organization and brand a promo record is read and changed in.
 *
 * - On an organization's site: the organization itself and its current brand (its own promos only; a "Platform
 *   admins only" promo stays hidden from it).
 * - In the admin console (the console workspace): the promo's OWNING organization and brand, for any live promo of any
 *   organization, whatever its visibility (market promos included). Only platform staff with the console's promo
 *   permission (CONSOLE_PROMO_PERMISSION, the same one that opens the console's Promo Analyzer) get it.
 *
 * Every write made through a console scope is audited twice (auditPromoWrite): on the platform and on the owning
 * organization, with the same action, targetType and targetId as the organization's own action, plus `via: "console"`.
 */
import { PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { appendOrgAudit, appendPlatformAudit, platformTx, type Prisma } from "@pubcommand/db";
import { readStaff } from "@/lib/auth";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";

/** The console's platform permission for promos and the Promo Model (it opens the console workspace: lib/org.ts). */
export const CONSOLE_PROMO_PERMISSION = PLATFORM_PERMISSIONS.manageBrain;

/** The owner's brand row (an org context's brand has the same columns). */
export type ScopeBrand = Prisma.BrandGetPayload<object>;

/** The parts of an org context (lib/org.ts, promos/guard.ts) a scope needs. */
export type ScopeContext = { resolved: { id: string; slug: string }; brand: ScopeBrand; auth?: { user?: { id: string } | null } | null };

export type PromoScope = {
  /** The organization the promo's rows live in (the owner). */
  organizationId: string;
  brandId: string;
  brand: ScopeBrand;
  /** True when the console acts on the promo (any organization's). */
  console: boolean;
  actorId: string;
};

export const isConsoleContext = (ctx: { resolved: { slug: string } }) => ctx.resolved.slug === CONSOLE_ORG_SLUG;

/** True when this user is platform staff with the console's promo permission. */
export async function consolePromoAllowed(userId: string): Promise<boolean> {
  const staff = await readStaff(userId);
  return Boolean(staff && platformCan(staff.role, CONSOLE_PROMO_PERMISSION));
}

/**
 * The scope for one promo, or null when the viewer may not read it here (gone, merged, another organization's on an
 * organization site, or console staff without the permission). On an organization site this does no lookup: the
 * callers' own queries (tenant-scoped, with the owner's visibility rule) decide whether the promo is there.
 */
export async function promoScope(ctx: ScopeContext, promoId: string): Promise<PromoScope | null> {
  // Read-only routes may pass a context without a signed-in user (the actor only matters for audits).
  if (!isConsoleContext(ctx)) return { organizationId: ctx.resolved.id, brandId: ctx.brand.id, brand: ctx.brand, console: false, actorId: ctx.auth?.user?.id ?? "" };
  if (!/^[0-9a-f-]{36}$/i.test(promoId)) return null;
  const userId = ctx.auth?.user?.id;
  if (!userId || !(await consolePromoAllowed(userId))) return null;
  const found = await platformTx(async (tx) => {
    const promo = await tx.promo.findFirst({ where: { id: promoId, deletedAt: null, mergedIntoId: null }, select: { organizationId: true, brandId: true } });
    if (!promo) return null;
    const brand = await tx.brand.findUnique({ where: { id: promo.brandId } });
    return brand ? { promo, brand } : null;
  });
  if (!found) return null;
  // The console's own promos keep the console context's brand object (the same row).
  if (found.promo.organizationId === ctx.resolved.id && found.promo.brandId === ctx.brand.id) {
    return { organizationId: ctx.resolved.id, brandId: ctx.brand.id, brand: ctx.brand, console: true, actorId: userId };
  }
  return { organizationId: found.promo.organizationId, brandId: found.promo.brandId, brand: found.brand, console: true, actorId: userId };
}

/**
 * Audit a write on a promo record: the owning organization's audit log always; in the console also the platform's,
 * both with `via: "console"` (and the organization id on the platform entry). Never put secrets or contact details in
 * `metadata`.
 */
export async function auditPromoWrite(
  scope: Pick<PromoScope, "organizationId" | "console" | "actorId">,
  entry: { action: string; targetType: string; targetId: string; metadata?: Record<string, Prisma.InputJsonValue | null> },
): Promise<void> {
  const metadata = { ...(entry.metadata ?? {}), ...(scope.console ? { via: "console" } : {}) } as Prisma.InputJsonObject;
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: entry.action, targetType: entry.targetType, targetId: entry.targetId, ...(Object.keys(metadata).length ? { metadata } : {}) });
  if (scope.console) {
    await appendPlatformAudit({ actorId: scope.actorId, action: entry.action, targetType: entry.targetType, targetId: entry.targetId, metadata: { ...metadata, organizationId: scope.organizationId } });
  }
}
