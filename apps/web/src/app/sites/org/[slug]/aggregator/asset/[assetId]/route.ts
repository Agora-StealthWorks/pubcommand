import { tenantDb } from "@pubcommand/db";
import { aggregatorContext, feedFor } from "@/features/aggregator/context";

/** A saved chart or infographic, served only to people who can view its feed. */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; assetId: string }> }) {
  const { slug, assetId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(assetId)) return new Response("Not found", { status: 404 });
  const context = await aggregatorContext(slug);
  if (!context.ok) return new Response("Not found", { status: 404 });
  const asset = await tenantDb(context.viewer.organizationId).aggregatorAsset.findFirst({ where: { id: assetId }, select: { feedId: true, data: true, mimeType: true } });
  if (!asset || !(await feedFor(context.viewer, asset.feedId))) return new Response("Not found", { status: 404 });
  const type = /^image\/(png|jpeg|webp|gif)$/.test(asset.mimeType) ? asset.mimeType : "application/octet-stream";
  return new Response(new Uint8Array(asset.data), {
    headers: { "Content-Type": type, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'" },
  });
}
