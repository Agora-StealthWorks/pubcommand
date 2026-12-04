import { can } from "@pubcommand/core";
import { tenantDb } from "@pubcommand/db";
import { cookies } from "next/headers";
import { getOrgContext } from "@/lib/org";
import { UUID } from "@/features/calendar/context";
import { isPrefetchRequest } from "@/features/calendar/prefetch";

/**
 * Opens an event, issue or promo project of another brand from the Calendar's "All brands" views: switches the
 * current brand to the item's brand (as the brand switcher does), then opens it. A member limited to one brand never
 * switches. A prefetch never switches (links to it also turn prefetching off).
 */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const url = new URL(request.url);
  const kind = url.searchParams.get("kind");
  const id = url.searchParams.get("id") ?? "";
  const go = (path: string) => new Response(null, { status: 303, headers: { Location: path, "cache-control": "private, no-store" } });
  const ctx = await getOrgContext(slug);
  if (ctx.kind !== "ok" || !ctx.subject.entitledModuleIds.includes("editorial") || !UUID.test(id)) return go("/editorial");
  const db = tenantDb(ctx.resolved.id);
  const found =
    kind === "event"
      ? { row: await db.calendarEvent.findFirst({ where: { id, deletedAt: null }, select: { brandId: true } }), path: `/editorial/events/${id}` }
      : kind === "issue"
        ? { row: await db.calendarIssue.findFirst({ where: { id, deletedAt: null }, select: { brandId: true } }), path: `/editorial/issues/${id}` }
        : kind === "project"
          ? { row: await db.promoProject.findFirst({ where: { id, deletedAt: null }, select: { brandId: true } }), path: `/editorial/promos/${id}` }
          : null;
  if (!found?.row) return go("/editorial");
  const brandId = found.row.brandId;
  const limited = ctx.subject.membershipBrandId;
  if ((limited && limited !== brandId) || !ctx.brands.some((b) => b.id === brandId)) return go("/editorial");
  if (!can(ctx.subject, "editorial.read", { organizationId: ctx.resolved.id, brandId })) return go("/editorial");
  // A prefetch (Next.js or the browser) is not a click: answer without switching the brand.
  if (isPrefetchRequest(request.headers)) return go(found.path);
  if (ctx.brand?.id !== brandId) {
    (await cookies()).set("pc_brand", brandId, { httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 365 });
  }
  return go(found.path);
}
