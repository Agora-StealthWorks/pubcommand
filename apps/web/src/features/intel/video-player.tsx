import { platformTx } from "@pubcommand/db";
import { videoEmbed, type VideoEmbed } from "../../../../../modules/intel/index";

/**
 * Plays a captured video on our pages: the original host's own player (Wistia, YouTube, Vimeo, Brightcove) in an
 * iframe, or a direct video file. We never keep the file, so the host serves it. When the host has no public player
 * (Vidalytics, JW Player) the box links to the page the video was captured from instead.
 */
export function VideoPlayer({ embed, pageUrl, title }: { embed: VideoEmbed | null; pageUrl: string | null; title: string }) {
  if (!embed) {
    return pageUrl ? (
      <p className="text-sm text-muted">
        This video's host has no player we can show here.{" "}
        <a href={pageUrl} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold text-accent underline">
          Watch it on the original page
        </a>
      </p>
    ) : null;
  }
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-black">
      <div className="relative w-full" style={{ paddingTop: "56.25%" }}>
        {embed.kind === "iframe" ? (
          <iframe
            src={embed.src}
            title={title}
            className="absolute inset-0 h-full w-full"
            allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
            allowFullScreen
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
          />
        ) : (
          <video src={embed.src} controls preload="none" className="absolute inset-0 h-full w-full" title={title} />
        )}
      </div>
    </div>
  );
}

/**
 * The VidRipper capture behind a promo (source `intel-video:<id>`, else the capture handed to this promo), for its
 * player. Captures can live in the admin console, so this reads across organizations; call it only after the page
 * has checked the viewer may open the promo. Gives only the player and the captured page, never the transcript.
 */
export async function capturedVideoFor(promoId: string, source: string | null | undefined): Promise<{ embed: VideoEmbed | null; pageUrl: string } | null> {
  const videoId = source?.startsWith("intel-video:") ? source.slice("intel-video:".length) : null;
  const select = { mediaUrl: true, url: true } as const;
  // The capture the promo was made from, else the newest capture handed to this promo.
  const video = await platformTx(
    async (tx) =>
      (videoId && /^[0-9a-f-]{36}$/i.test(videoId) ? await tx.intelVideo.findFirst({ where: { id: videoId, deletedAt: null }, select }) : null) ??
      (await tx.intelVideo.findFirst({ where: { analyzerPromoId: promoId, deletedAt: null }, orderBy: { createdAt: "desc" }, select })),
  );
  return video ? { embed: videoEmbed(video.mediaUrl ?? video.url), pageUrl: video.url } : null;
}
