import { tenantDb } from "@pubcommand/db";
import { intelAccess, isConsoleScope } from "@/features/intel/context";
import { captureNames, loadNameMaps } from "@/features/intel/names";
import { downloadName, videoDocx } from "@/features/intel/video-docs";
import { videoHome } from "@/features/intel/video-data";
import { formatDate } from "@/features/intel/ui";
import { videoPromoName } from "../../../../../../../../../../../modules/intel/index";

/** The promo as a Word doc: its headline block on top (as VidRipper lays it out), details, then the transcript or the page's copy. */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; videoId: string }> }) {
  const { slug, videoId } = await params;
  const access = await intelAccess("read", slug, "vidripper");
  if (!access.ok || !/^[0-9a-f-]{36}$/i.test(videoId)) return new Response("Not found", { status: 404 });
  const home = await videoHome(access.scope, await isConsoleScope(access.scope), videoId);
  if (!home) return new Response("Not found", { status: 404 });
  const video = await tenantDb(home.organizationId).intelVideo.findFirst({
    where: { id: videoId, brandId: home.brandId, deletedAt: null },
    omit: { pageScreenshot: true },
  });
  if (!video?.transcript) return new Response("Not found", { status: 404 });
  const names = captureNames(video, await loadNameMaps([video]));
  const page = video.captureKind === "page";
  const name = videoPromoName(video) ?? video.creativeCode ?? (page ? "Promo page" : "Video promo");
  const doc = await videoDocx({
    name,
    eyebrow: video.eyebrow,
    headline: video.headline,
    subhead: video.subhead,
    subhead2: video.subhead2,
    details: [
      ["Promo", video.promoName ?? video.creativeCode],
      ["Creative code", video.nonAgora ? "Non-Agora" : video.creativeCode],
      ["Publisher", names.publisher],
      ["Publication", names.publicationName ? (names.publicationCode ? `${names.publicationCode} (${names.publicationName})` : names.publicationName) : null],
      ["Page", video.url],
      ["Captured", formatDate(video.createdAt)],
      ["Source", page ? "HTML transcript page (the page's copy)" : video.transcriptSource === "revai" ? "Rev AI transcript" : video.transcriptSource === "captions" ? "The platform's captions" : video.transcriptSource],
    ],
    body: video.transcript,
    bodyLabel: page ? "Copy" : "Transcript",
  });
  return new Response(new Uint8Array(doc), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "content-length": String(doc.byteLength),
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(downloadName(name, "docx"))}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
