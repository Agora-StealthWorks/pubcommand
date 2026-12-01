import { tenantDb } from "@pubcommand/db";
import { intelAccess, isConsoleScope } from "@/features/intel/context";
import { videoHome } from "@/features/intel/video-data";

/** The top of the sales page as the person saw it (JPEG from the VidRipper Chrome extension). */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; videoId: string }> }) {
  const { slug, videoId } = await params;
  const access = await intelAccess("read", slug, "vidripper");
  if (!access.ok || !/^[0-9a-f-]{36}$/i.test(videoId)) return new Response("Not found", { status: 404 });
  // The admin console (platform staff) reads any organization's video where it lives; organizations only their own.
  const home = await videoHome(access.scope, await isConsoleScope(access.scope), videoId);
  if (!home) return new Response("Not found", { status: 404 });
  const video = await tenantDb(home.organizationId).intelVideo.findFirst({
    where: { id: videoId, brandId: home.brandId, deletedAt: null },
    select: { pageScreenshot: true },
  });
  if (!video?.pageScreenshot) return new Response("Not found", { status: 404 });
  const data = Buffer.from(video.pageScreenshot);
  return new Response(data, {
    headers: { "content-type": data[0] === 0x89 ? "image/png" : "image/jpeg", "content-length": String(data.byteLength), "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff" },
  });
}
