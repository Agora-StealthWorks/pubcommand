import { tenantDb } from "@pubcommand/db";
import { intelAccess } from "@/features/intel/context";

/** The top of the sales page as the person saw it (JPEG from the VidRipper Chrome extension). */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; videoId: string }> }) {
  const { slug, videoId } = await params;
  const access = await intelAccess("read", slug, "vidripper");
  if (!access.ok || !/^[0-9a-f-]{36}$/i.test(videoId)) return new Response("Not found", { status: 404 });
  const video = await tenantDb(access.scope.organizationId).intelVideo.findFirst({
    where: { id: videoId, brandId: access.scope.brand.id, deletedAt: null },
    select: { pageScreenshot: true },
  });
  if (!video?.pageScreenshot) return new Response("Not found", { status: 404 });
  const data = Buffer.from(video.pageScreenshot);
  return new Response(data, {
    headers: { "content-type": data[0] === 0x89 ? "image/png" : "image/jpeg", "content-length": String(data.byteLength), "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff" },
  });
}
