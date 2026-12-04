import { can } from "@pubcommand/core";
import { NOT_DRAFT_PROMO, tenantDb } from "@pubcommand/db";
import { cookies } from "next/headers";
import { getOrgContext } from "@/lib/org";

/**
 * Opens a promo of another brand of this organization (Our promos lists every brand): switches the current brand to
 * the promo's brand, as the brand switcher does, then opens the promo. A member limited to one brand never switches.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; promoId: string }> }) {
  const { slug, promoId } = await params;
  const go = (path: string) => new Response(null, { status: 303, headers: { Location: path, "cache-control": "private, no-store" } });
  const ctx = await getOrgContext(slug);
  if (ctx.kind !== "ok" || !ctx.subject.entitledModuleIds.includes("promo-studio") || !can(ctx.subject, "promo.read", ctx.scope)) return go("/promo-studio");
  if (!/^[0-9a-f-]{36}$/i.test(promoId)) return go("/promo-studio");
  const promo = await tenantDb(ctx.resolved.id).promo.findFirst({ where: { ...NOT_DRAFT_PROMO, id: promoId, deletedAt: null }, select: { brandId: true } });
  const limited = ctx.subject.membershipBrandId;
  if (!promo || !ctx.brands.some((b) => b.id === promo.brandId) || (limited && limited !== promo.brandId)) return go("/promo-studio");
  (await cookies()).set("pc_brand", promo.brandId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
  });
  return go(`/promo-studio/${promoId}`);
}
