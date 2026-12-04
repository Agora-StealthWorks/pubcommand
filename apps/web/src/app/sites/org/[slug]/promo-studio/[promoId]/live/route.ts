import { can } from "@pubcommand/core";
import { NOT_DRAFT_PROMO, tenantDb } from "@pubcommand/db";
import { isStale } from "@/features/promos/server";
import { getOrgContext } from "@/lib/org";
import { ownerWhere } from "@/features/promo-model/visibility";
import { promoScope } from "@/features/promos/record-scope";

/** The analysis answer so far, for the live view to poll while a run streams. */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; promoId: string }> }) {
  const { slug, promoId } = await params;
  const ctx = await getOrgContext(slug);
  if (ctx.kind !== "ok" || !ctx.brand || !ctx.subject.entitledModuleIds.includes("promo-studio") || !can(ctx.subject, "promo.read", ctx.scope)) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  if (!/^[0-9a-f-]{36}$/i.test(promoId)) return Response.json({ error: "Not found" }, { status: 404 });
  // The console reads any organization's promo (in its owning organization and brand).
  const scope = await promoScope(ctx, promoId);
  if (!scope) return Response.json({ error: "Not found" }, { status: 404 });
  const promo = await tenantDb(scope.organizationId).promo.findFirst({
    // "Platform admins only" promos are hidden from their organization (the console reads them).
    where: { ...NOT_DRAFT_PROMO, id: promoId, brandId: scope.brandId, deletedAt: null, ...(scope.console ? {} : await ownerWhere(scope.organizationId)) },
    select: { analysisStatus: true, analysisError: true, analysisLive: true, analysisStartedAt: true, updatedAt: true },
  });
  if (!promo) return Response.json({ error: "Not found" }, { status: 404 });
  const stale = isStale(promo.analysisStatus, promo.updatedAt);
  return Response.json(
    {
      status: stale ? "FAILED" : promo.analysisStatus,
      error: stale ? "The analysis was interrupted (the server restarted). Run it again." : promo.analysisError,
      text: promo.analysisLive ?? "",
      startedAt: promo.analysisStartedAt?.toISOString() ?? null,
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}
