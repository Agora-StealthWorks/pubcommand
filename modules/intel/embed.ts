/**
 * How to play a captured video on our pages, from the media URL the capture found (`intel_videos.media_url`): the
 * platform's own embed player in an iframe, or a direct video file in a <video> element. The file itself is never
 * kept, so the original host plays it. Null when the host has no public embed (Vidalytics, JW Player's API URL, an
 * unknown page): the page then links to the original instead.
 */
export type VideoEmbed = { kind: "iframe"; src: string } | { kind: "file"; src: string };

export function videoEmbed(mediaUrl: string | null | undefined): VideoEmbed | null {
  if (!mediaUrl) return null;
  let url: URL;
  try {
    url = new URL(mediaUrl.startsWith("//") ? `https:${mediaUrl}` : mediaUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const path = url.pathname;

  // Wistia: fast.wistia.net/embed/iframe/<id>, fast.wistia.com/medias/<id>, <account>.wistia.com/medias/<id>, embed/<id>.js
  if (/(^|\.)wistia\.(com|net)$/.test(host) || host === "wi.st") {
    const id = path.match(/\/(?:embed\/(?:iframe|medias)\/|medias\/|embed\/(?=[a-z0-9]+\.js$))([a-z0-9]{6,})/i)?.[1];
    return id ? { kind: "iframe", src: `https://fast.wistia.net/embed/iframe/${id.toLowerCase()}` } : null;
  }
  // YouTube: watch?v=, youtu.be/<id>, /embed/<id>, /shorts/<id>, /live/<id>
  if (host === "youtube.com" || host === "m.youtube.com" || host === "youtu.be" || host === "youtube-nocookie.com") {
    const id = host === "youtu.be" ? path.slice(1) : (url.searchParams.get("v") ?? path.match(/\/(?:embed|shorts|live)\/([\w-]+)/)?.[1] ?? "");
    return /^[\w-]{6,20}$/.test(id) && id !== "videoseries" ? { kind: "iframe", src: `https://www.youtube-nocookie.com/embed/${id}` } : null;
  }
  // Vimeo: vimeo.com/<id>, vimeo.com/<id>/<hash>, player.vimeo.com/video/<id>?h=<hash>
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const m = path.match(/^\/(?:video\/)?(\d+)(?:\/([0-9a-f]+))?/i);
    if (!m) return null;
    const hash = url.searchParams.get("h") ?? m[2] ?? null;
    return { kind: "iframe", src: `https://player.vimeo.com/video/${m[1]}${hash ? `?h=${encodeURIComponent(hash)}` : ""}` };
  }
  // Brightcove: players.brightcove.net/<account>/<player>_<embed>/index.html?videoId=<id>
  if (host === "players.brightcove.net") {
    const m = path.match(/^\/(\d+)\/([\w-]+)\/index\.html$/);
    const videoId = url.searchParams.get("videoId");
    return m && videoId && /^(ref:)?[\w-]+$/.test(videoId)
      ? { kind: "iframe", src: `https://players.brightcove.net/${m[1]}/${m[2]}/index.html?videoId=${encodeURIComponent(videoId)}` }
      : null;
  }
  // A direct video file.
  if (/\.(mp4|webm|m4v)$/i.test(path) && url.protocol === "https:") return { kind: "file", src: url.toString() };
  return null;
}
