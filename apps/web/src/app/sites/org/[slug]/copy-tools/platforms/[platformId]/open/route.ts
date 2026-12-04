import { can } from "@pubcommand/core";
import { tenantDb } from "@pubcommand/db";
import { cookies } from "next/headers";
import { getOrgContext } from "@/lib/org";

/**
 * The link in a copy platform email: switches the current brand to the platform's brand, as the brand switcher does,
 * then opens the platform, so a recipient working in another brand does not get "not found". Only a sent platform, or
 * the person's own unsent one; a member limited to one brand never switches.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; platformId: string }> }) {
  const { slug, platformId } = await params;
  const go = (path: string) => new Response(null, { status: 303, headers: { Location: path, "cache-control": "private, no-store" } });
  const ctx = await getOrgContext(slug);
  if (ctx.kind !== "ok" || !ctx.subject.entitledModuleIds.includes("copy-tools") || !can(ctx.subject, "copy-tools.read", ctx.scope)) return go("/copy-tools/platforms");
  if (!/^[0-9a-f-]{36}$/i.test(platformId)) return go("/copy-tools/platforms");
  const platform = await tenantDb(ctx.resolved.id).copyPlatform.findFirst({
    where: { id: platformId, deletedAt: null, OR: [{ status: "sent" }, { authorId: ctx.effectiveUserId }] },
    select: { brandId: true },
  });
  const limited = ctx.subject.membershipBrandId;
  if (!platform || !ctx.brands.some((b) => b.id === platform.brandId) || (limited && limited !== platform.brandId)) return go("/copy-tools/platforms");
  if (ctx.brand?.id !== platform.brandId) {
    (await cookies()).set("pc_brand", platform.brandId, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: process.env.NODE_ENV === "production",
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  return go(`/copy-tools/platforms/${platformId}`);
}
