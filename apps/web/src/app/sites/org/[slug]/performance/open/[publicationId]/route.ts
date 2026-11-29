import { tenantDb } from "@pubcommand/db";
import { NextResponse } from "next/server";
import { getOrgContext } from "@/lib/org";

/**
 * Open a publication's track record from anywhere (the admin console links here): switch to the publication's
 * brand, then go to its record page on this same host. Everyone still passes the record page's own access check.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; publicationId: string }> }) {
  const { slug, publicationId } = await params;
  const valid = /^[0-9a-f-]{36}$/i.test(publicationId);
  const response = new NextResponse(null, { status: 307, headers: { Location: valid ? `/performance/p/${publicationId}` : "/performance" } });
  const ctx = await getOrgContext(slug);
  if (ctx.kind !== "ok" || !valid) return response;
  const publication = await tenantDb(ctx.resolved.id).calendarPublication.findFirst({ where: { id: publicationId }, select: { brandId: true } });
  if (publication && ctx.brands.some((brand) => brand.id === publication.brandId)) {
    response.cookies.set("pc_brand", publication.brandId, { httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 365 });
  }
  return response;
}
