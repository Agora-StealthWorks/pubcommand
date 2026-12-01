import { tenantDb } from "@pubcommand/db";
import { intelAccess, isConsoleScope } from "@/features/intel/context";
import { captureNames, loadNameMaps } from "@/features/intel/names";
import { videoHome } from "@/features/intel/video-data";
import { videoPromoText } from "../../../../../../../../../../../modules/intel/index";

/** The transcript as a plain-text download. */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; videoId: string }> }) {
  const { slug, videoId } = await params;
  const access = await intelAccess("read", slug, "vidripper");
  if (!access.ok || !/^[0-9a-f-]{36}$/i.test(videoId)) return new Response("Not found", { status: 404 });
  // The admin console (platform staff) reads any organization's video where it lives; organizations only their own.
  const home = await videoHome(access.scope, await isConsoleScope(access.scope), videoId);
  if (!home) return new Response("Not found", { status: 404 });
  const video = await tenantDb(home.organizationId).intelVideo.findFirst({
    where: { id: videoId, brandId: home.brandId, deletedAt: null },
    select: { title: true, url: true, transcript: true, transcriptSource: true, eyebrow: true, headline: true, subhead: true, subhead2: true, ispyPublisherId: true, publisherName: true, assignedPublicationId: true, assignedPublicationName: true, assignedPublicationCode: true },
  });
  if (!video?.transcript) return new Response("Not found", { status: 404 });
  const names = captureNames(video, await loadNameMaps([video]));
  const meta = [video.title ?? "Video", video.url, names.publisher ? `Publisher: ${names.publisher}` : null, names.publicationName ? `Publication: ${names.publicationName}` : null, `Transcript source: ${video.transcriptSource ?? "unknown"}`];
  const body = `${meta.filter(Boolean).join("\n")}\n\n${videoPromoText(video)}\n`;
  const filename = `${(video.title ?? "transcript").replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 80) || "transcript"}.txt`;
  return new Response(body, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
