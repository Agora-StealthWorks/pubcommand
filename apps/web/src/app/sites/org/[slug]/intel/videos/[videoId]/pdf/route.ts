import { tenantDb } from "@pubcommand/db";
import { intelAccess, isConsoleScope } from "@/features/intel/context";
import { downloadName, pageShotsPdf } from "@/features/intel/video-docs";
import { videoHome } from "@/features/intel/video-data";
import { videoPromoName } from "../../../../../../../../../../../modules/intel/index";

/** The page's design as a PDF: the full-page screenshot the PubCommand Extension took, top to bottom. */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; videoId: string }> }) {
  const { slug, videoId } = await params;
  const access = await intelAccess("read", slug, "vidripper");
  if (!access.ok || !/^[0-9a-f-]{36}$/i.test(videoId)) return new Response("Not found", { status: 404 });
  const home = await videoHome(access.scope, await isConsoleScope(access.scope), videoId);
  if (!home) return new Response("Not found", { status: 404 });
  const db = tenantDb(home.organizationId);
  const video = await db.intelVideo.findFirst({ where: { id: videoId, brandId: home.brandId, deletedAt: null }, select: { id: true, promoName: true, headline: true, title: true, creativeCode: true } });
  if (!video) return new Response("Not found", { status: 404 });
  const shots = await db.intelPageShot.findMany({ where: { videoId: video.id }, orderBy: { position: "asc" }, select: { data: true, width: true, height: true } });
  if (!shots.length) return new Response("Not found", { status: 404 });
  const name = videoPromoName(video) ?? video.creativeCode ?? "Promo page";
  const pdf = await pageShotsPdf({ title: name, shots: shots.map((shot) => ({ data: new Uint8Array(shot.data), width: shot.width, height: shot.height })) });
  return new Response(Buffer.from(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-length": String(pdf.byteLength),
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(downloadName(name, "pdf"))}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
