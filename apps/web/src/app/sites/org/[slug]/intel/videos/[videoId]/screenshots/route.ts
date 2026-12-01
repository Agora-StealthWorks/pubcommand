import { tenantDb } from "@pubcommand/db";
import { zipSync } from "fflate";
import { intelAccess, isConsoleScope } from "@/features/intel/context";
import { videoHome } from "@/features/intel/video-data";

/** Every screenshot of a captured video as one .zip (JPEGs named by their time in the video). */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; videoId: string }> }) {
  const { slug, videoId } = await params;
  const access = await intelAccess("read", slug, "vidripper");
  if (!access.ok || !/^[0-9a-f-]{36}$/i.test(videoId)) return new Response("Not found", { status: 404 });
  // The admin console (platform staff) reads any organization's video where it lives; organizations only their own.
  const home = await videoHome(access.scope, await isConsoleScope(access.scope), videoId);
  if (!home) return new Response("Not found", { status: 404 });
  const db = tenantDb(home.organizationId);
  const video = await db.intelVideo.findFirst({ where: { id: videoId, brandId: home.brandId, deletedAt: null }, select: { id: true, title: true } });
  if (!video) return new Response("Not found", { status: 404 });
  const frames = await db.intelVideoFrame.findMany({ where: { videoId: video.id }, orderBy: { position: "asc" }, select: { position: true, atSec: true, data: true } });
  if (!frames.length) return new Response("Not found", { status: 404 });
  const stamp = (sec: number) => `${String(Math.floor(sec / 3600)).padStart(2, "0")}-${String(Math.floor((sec % 3600) / 60)).padStart(2, "0")}-${String(sec % 60).padStart(2, "0")}`;
  const files: Record<string, [Uint8Array, { level: 0 }]> = {};
  for (const frame of frames) files[`screenshot-${String(frame.position + 1).padStart(2, "0")}-at-${stamp(frame.atSec)}.jpg`] = [new Uint8Array(frame.data), { level: 0 }];
  const zip = zipSync(files);
  const filename = `${(video.title ?? "video").replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 80) || "video"} screenshots.zip`;
  return new Response(Buffer.from(zip), {
    headers: {
      "content-type": "application/zip",
      "content-length": String(zip.byteLength),
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
