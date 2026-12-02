import { tenantDb } from "@pubcommand/db";
import { intelAccess, isConsoleScope } from "@/features/intel/context";
import { videoHome } from "@/features/intel/video-data";

/** One piece of the page's full-page screenshot (JPEG from the PubCommand Extension). */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; videoId: string; position: string }> }) {
  const { slug, videoId, position } = await params;
  const access = await intelAccess("read", slug, "vidripper");
  if (!access.ok || !/^[0-9a-f-]{36}$/i.test(videoId) || !/^\d{1,3}$/.test(position)) return new Response("Not found", { status: 404 });
  const home = await videoHome(access.scope, await isConsoleScope(access.scope), videoId);
  if (!home) return new Response("Not found", { status: 404 });
  const db = tenantDb(home.organizationId);
  const video = await db.intelVideo.findFirst({ where: { id: videoId, brandId: home.brandId, deletedAt: null }, select: { id: true } });
  if (!video) return new Response("Not found", { status: 404 });
  const shot = await db.intelPageShot.findFirst({ where: { videoId: video.id, position: Number(position) }, select: { data: true } });
  if (!shot) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(shot.data), {
    headers: { "content-type": "image/jpeg", "content-length": String(shot.data.byteLength), "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff" },
  });
}
