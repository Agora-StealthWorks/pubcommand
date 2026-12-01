import { tenantDb } from "@pubcommand/db";
import { intelAccess, isConsoleScope } from "@/features/intel/context";
import { videoHome } from "@/features/intel/video-data";

/** One stored keyframe (JPEG we made with ffmpeg). */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; videoId: string; position: string }> }) {
  const { slug, videoId, position } = await params;
  const access = await intelAccess("read", slug, "vidripper");
  if (!access.ok || !/^[0-9a-f-]{36}$/i.test(videoId) || !/^\d{1,2}$/.test(position)) return new Response("Not found", { status: 404 });
  // The admin console (platform staff) reads any organization's video where it lives; organizations only their own.
  const home = await videoHome(access.scope, await isConsoleScope(access.scope), videoId);
  if (!home) return new Response("Not found", { status: 404 });
  const db = tenantDb(home.organizationId);
  const video = await db.intelVideo.findFirst({ where: { id: videoId, brandId: home.brandId, deletedAt: null }, select: { id: true } });
  if (!video) return new Response("Not found", { status: 404 });
  const frame = await db.intelVideoFrame.findFirst({ where: { videoId: video.id, position: Number(position) }, select: { data: true } });
  if (!frame) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(frame.data), {
    headers: { "content-type": "image/jpeg", "content-length": String(frame.data.byteLength), "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff" },
  });
}
