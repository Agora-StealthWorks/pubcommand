import { can } from "@pubcommand/core";
import { getOrgContext } from "@/lib/org";
import { promoScope } from "../promos/record-scope";

/**
 * Page and route gate: the org, the Promo Analyzer entitlement, promo.read and a brand. With `promoId`, the context is
 * the promo's: on an organization site its own; in the admin console the promo's owning organization and brand (any
 * organization's promo, promos/record-scope.ts), so `ctx.resolved.id` and `ctx.brand` are the owner's. `console` is
 * then true (the owner's "Platform admins only" rule does not apply).
 */
export async function packagerAccess(slug: string, promoId?: string) {
  const ctx = await getOrgContext(slug);
  if (ctx.kind !== "ok") return { kind: "missing" as const };
  if (!ctx.subject.entitledModuleIds.includes("promo-studio")) return { kind: "denied" as const, title: "Promo Analyzer is turned off" };
  if (!can(ctx.subject, "promo.read", ctx.scope)) return { kind: "denied" as const, title: "You do not have access" };
  if (!ctx.brand) return { kind: "denied" as const, title: "Add a brand in Settings → Brands first" };
  const scope = promoId ? await promoScope({ ...ctx, brand: ctx.brand }, promoId) : null;
  if (promoId && !scope) return { kind: "missing" as const };
  return {
    kind: "ok" as const,
    ctx: scope ? { ...ctx, resolved: { ...ctx.resolved, id: scope.organizationId }, brand: scope.brand } : { ...ctx, brand: ctx.brand },
    console: scope?.console ?? false,
    writable: can(ctx.subject, "promo.write", ctx.scope),
    approver: can(ctx.subject, "promo.approve", ctx.scope),
  };
}
