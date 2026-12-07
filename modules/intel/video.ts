/**
 * Video capture (VidRipper): a page URL in, a transcript (Rev AI first when it
 * is set up), screenshots and the page text out. Pure: the pipeline takes every side effect
 * (page fetch, yt-dlp, ffmpeg, speech-to-text) as an injected dependency, so it
 * is unit-tested with fakes. The real tools live in apps/web/src/features/intel/video-tools.ts.
 */
import { decodeEntities } from "./mime";

export const VIDEO_PLATFORMS = ["youtube", "vimeo", "wistia", "vidalytics", "brightcove", "jwplayer", "file", "other"] as const;
export type VideoPlatform = (typeof VIDEO_PLATFORMS)[number];

export const VIDEO_STEPS = ["page", "probe", "captions", "download", "audio", "transcribe", "frames", "extract"] as const;
export type VideoStep = (typeof VIDEO_STEPS)[number];

export const VIDEO_STEP_LABELS: Record<VideoStep, string> = {
  page: "Reading the page",
  probe: "Finding the video",
  captions: "Looking for captions",
  download: "Downloading",
  audio: "Extracting audio",
  transcribe: "Transcribing",
  frames: "Taking screenshots",
  extract: "AI extraction",
};

export type VideoLimits = {
  /** Longer videos are refused before downloading. */
  maxDurationSec: number;
  /** yt-dlp --max-filesize. */
  maxDownloadBytes: number;
  /** How many screenshots to take, evenly spaced through the video. */
  frames: number;
};

export const DEFAULT_SCREENSHOTS = 12;
export const MAX_SCREENSHOTS = 30;

export function videoLimits(env: Record<string, string | undefined>): VideoLimits {
  const minutes = Number(env.INTEL_VIDEO_MAX_MINUTES);
  const megabytes = Number(env.INTEL_VIDEO_MAX_MB);
  const shots = Number(env.INTEL_VIDEO_SCREENSHOTS);
  return {
    maxDurationSec: Math.round((Number.isFinite(minutes) && minutes > 0 ? Math.min(minutes, 240) : 120) * 60),
    maxDownloadBytes: Math.round((Number.isFinite(megabytes) && megabytes > 0 ? Math.min(megabytes, 2000) : 600) * 1024 * 1024),
    frames: Number.isFinite(shots) && shots >= 1 ? Math.min(Math.floor(shots), MAX_SCREENSHOTS) : DEFAULT_SCREENSHOTS,
  };
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function hostIs(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/** Which platform a URL belongs to, by host. */
export function detectPlatform(url: string): VideoPlatform {
  const host = hostOf(url);
  if (!host) return "other";
  if (hostIs(host, "youtube.com") || hostIs(host, "youtu.be") || hostIs(host, "youtube-nocookie.com")) return "youtube";
  if (hostIs(host, "vimeo.com")) return "vimeo";
  if (hostIs(host, "wistia.com") || hostIs(host, "wistia.net") || hostIs(host, "wi.st")) return "wistia";
  if (hostIs(host, "vidalytics.com")) return "vidalytics";
  if (hostIs(host, "brightcove.net") || hostIs(host, "brightcove.com") || hostIs(host, "bcove.video")) return "brightcove";
  if (hostIs(host, "jwplayer.com") || hostIs(host, "jwplatform.com") || hostIs(host, "jwpcdn.com")) return "jwplayer";
  if (/\.(mp4|m4v|mov|webm|m3u8)(\?|#|$)/i.test(url)) return "file";
  return "other";
}

/** A platform URL is handed straight to the downloader; any other page is read first to find its embed. */
export function isDirectVideoUrl(url: string): boolean {
  return detectPlatform(url) !== "other";
}

export type EmbeddedVideo = { url: string; platform: VideoPlatform };

/**
 * Video embeds on a page, best first: YouTube, Vimeo, Wistia, Vidalytics,
 * Brightcove and JW Player players, then <video>/og:video sources and direct
 * .mp4/.m3u8 links. Relative URLs resolve against the page.
 */
export function findEmbeddedVideos(html: string, pageUrl: string, max = 6): EmbeddedVideo[] {
  const found: EmbeddedVideo[] = [];
  const seen = new Set<string>();
  const add = (raw: string | undefined, platform?: VideoPlatform) => {
    if (!raw) return;
    let url: string;
    try {
      url = new URL(decodeEntities(raw.trim()).replace(/^\/\//, "https://"), pageUrl).toString();
    } catch {
      return;
    }
    if (!/^https?:/i.test(url) || seen.has(url)) return;
    seen.add(url);
    found.push({ url, platform: platform ?? detectPlatform(url) });
  };
  const source = html.slice(0, 4 * 1024 * 1024);

  for (const match of source.matchAll(/(?:https?:)?\/\/(?:www\.)?(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?v=|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/gi)) {
    add(`https://www.youtube.com/watch?v=${match[1]}`, "youtube");
  }
  for (const match of source.matchAll(/(?:https?:)?\/\/(?:player\.)?vimeo\.com\/(?:video\/)?(\d{6,12})(?:[^"'\s<>]*?[?&]h=([0-9a-f]+))?/gi)) {
    add(`https://player.vimeo.com/video/${match[1]}${match[2] ? `?h=${match[2]}` : ""}`, "vimeo");
  }
  // Wistia: the classic async div, iframes and .jsonp scripts, the current
  // <wistia-player media-id="…"> element with its fast.wistia.com/embed/<id>.js
  // script, popover links (wistia_embed … wistia_async_<id>), JS embeds
  // (Wistia.embed("id"), _wq.push({ id: "…" })) and share links (wi.st/medias/<id>).
  const wistia = [
    ...source.matchAll(/wistia_async_([a-z0-9]{6,})/gi),
    ...source.matchAll(/(?:fast\.)?wistia\.(?:net|com)\/(?:embed\/(?:iframe|medias)\/|medias\/)([a-z0-9]{6,})/gi),
    ...source.matchAll(/(?:fast\.)?wistia\.(?:net|com)\/embed\/([a-z0-9]{6,})\.js/gi),
    ...source.matchAll(/<wistia-player\b[^>]*\bmedia-id\s*=\s*["']?([a-z0-9]{6,})/gi),
    ...source.matchAll(/data-wistia-id\s*=\s*["']([a-z0-9]{6,})/gi),
    ...source.matchAll(/data-wistia-media-id\s*=\s*["']([a-z0-9]{6,})/gi),
    ...source.matchAll(/Wistia\.embed\(\s*["']([a-z0-9]{6,})["']/g),
    ...source.matchAll(/_wq\.push\(\s*\{[^}]*?\bid\s*:\s*["']([a-z0-9]{6,})["']/gi),
    ...source.matchAll(/\bwi\.st\/medias\/([a-z0-9]{6,})/gi),
    ...source.matchAll(/\.wistia\.com\/medias\/([a-z0-9]{6,})/gi),
  ];
  for (const match of wistia) add(`https://fast.wistia.net/embed/iframe/${match[1]!.toLowerCase()}`, "wistia");
  for (const match of source.matchAll(/(?:https?:)?\/\/(?:fast|quick)\.vidalytics\.com\/(?:embeds|video)\/([\w-]+)\/([\w-]+)/gi)) {
    add(`https://fast.vidalytics.com/embeds/${match[1]}/${match[2]}/`, "vidalytics");
  }
  for (const match of source.matchAll(/(?:https?:)?\/\/players\.brightcove\.net\/(\d+)\/([\w-]+)_[\w-]+\/index\.html\?videoId=(\d+)/gi)) {
    add(`https://players.brightcove.net/${match[1]}/${match[2]}_default/index.html?videoId=${match[3]}`, "brightcove");
  }
  for (const tag of source.matchAll(/<(?:video-js|video)\b[^>]*\bdata-account\s*=\s*["'](\d+)["'][^>]*>/gi)) {
    const account = tag[1];
    const videoId = tag[0].match(/\bdata-video-id\s*=\s*["'](\d+)["']/i)?.[1];
    const player = tag[0].match(/\bdata-player\s*=\s*["']([\w-]+)["']/i)?.[1] ?? "default";
    if (account && videoId) add(`https://players.brightcove.net/${account}/${player}_default/index.html?videoId=${videoId}`, "brightcove");
  }
  for (const match of source.matchAll(/(?:https?:)?\/\/(?:cdn|content)\.jwplayer\.com\/(?:players|v2\/media|previews)\/([a-z0-9]{8})/gi)) {
    add(`https://cdn.jwplayer.com/v2/media/${match[1]}`, "jwplayer");
  }
  for (const match of source.matchAll(/<meta\b[^>]*property\s*=\s*["']og:video(?::secure_url|:url)?["'][^>]*>/gi)) {
    add(match[0].match(/\bcontent\s*=\s*["']([^"']+)["']/i)?.[1]);
  }
  for (const match of source.matchAll(/<(?:video|source)\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)) {
    if (!/^(blob|data):/i.test(match[1]!)) add(match[1]);
  }
  for (const match of source.matchAll(/["'(\s](https?:\/\/[^"'()\s<>]+?\.(?:mp4|m3u8|m4v|webm)(?:\?[^"'()\s<>]*)?)["')\s]/gi)) add(match[1]);

  return found.slice(0, max);
}

/**
 * Scripts the page loads from its own site (same host or a subdomain of the
 * same parent), where funnel builders often keep the player's media id. Third
 * party scripts (analytics, CDNs) are skipped.
 */
export function pageScriptUrls(html: string, pageUrl: string, max = 6): string[] {
  const host = hostOf(pageUrl);
  if (!host) return [];
  const site = host.split(".").slice(-2).join(".");
  const out: string[] = [];
  for (const match of html.slice(0, 4 * 1024 * 1024).matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)) {
    let url: URL;
    try {
      url = new URL(decodeEntities(match[1]!.trim()).replace(/^\/\//, "https://"), pageUrl);
    } catch {
      continue;
    }
    const scriptHost = url.hostname.toLowerCase().replace(/^www\./, "");
    if (!/^https?:$/.test(url.protocol) || !hostIs(scriptHost, site) || /(jquery|bootstrap|analytics|gtag|gtm|pixel|polyfill)/i.test(url.pathname)) continue;
    if (!out.includes(url.toString())) out.push(url.toString());
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Plain text from a WebVTT (or SRT) caption file. Cue timings, tags and
 * numbering go; the rolling duplicates of auto-captions (each cue repeating the
 * previous line) collapse.
 */
export function captionsToText(vtt: string): string {
  const lines: string[] = [];
  const blocks = vtt.replace(/\r\n?/g, "\n").split(/\n{2,}/);
  for (const block of blocks) {
    const rows = block.split("\n");
    const timing = rows.findIndex((row) => /-->/.test(row));
    if (timing < 0) continue;
    for (const row of rows.slice(timing + 1)) {
      const text = decodeEntities(row.replace(/<[^>]+>/g, "").replace(/\{\\[^}]*\}/g, ""))
        .replace(/\s+/g, " ")
        .trim();
      if (!text || /^\[(music|applause|laughter|silence)\]$/i.test(text)) continue;
      if (lines[lines.length - 1] === text) continue;
      lines.push(text);
    }
  }
  // Join into paragraphs of roughly 600 characters so the transcript reads well.
  const paragraphs: string[] = [];
  let current = "";
  for (const line of lines) {
    current = current ? `${current} ${line}` : line;
    if (current.length > 600 && /[.!?]["')\]]?$/.test(line)) {
      paragraphs.push(current);
      current = "";
    }
  }
  if (current) paragraphs.push(current);
  return paragraphs.join("\n\n");
}

/**
 * Evenly spaced screenshot times. The first is two seconds in, where a video
 * sales letter shows its headline card (read for the promo's headline); the
 * last stops short of the end.
 */
export function keyframeTimes(durationSec: number | null, count: number): number[] {
  if (!durationSec || durationSec < 2 || count < 1) return [0];
  if (durationSec < 10) return [Math.floor(durationSec / 2)];
  const start = Math.min(2, durationSec * 0.05);
  const end = durationSec - Math.min(5, durationSec * 0.05);
  const step = (end - start) / Math.max(1, count - 1);
  const times = Array.from({ length: count }, (_, index) => Math.floor(start + step * index));
  return [...new Set(times)];
}

export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds < 0) return "";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

// ── Speech-to-text ──────────────────────────────────────────────────────────

/**
 * Speech-to-text:
 * - revai: Rev AI, REVAI_ACCESS_TOKEN (what OxfordHub's VidRipper uses). The default
 *   when its token is set, and then it transcribes every video, captions or not:
 *   platform captions are only the fallback when Rev AI fails.
 * - whisper: any OpenAI-compatible /v1/audio/transcriptions endpoint. Set
 *   INTEL_WHISPER_URL to a self-hosted server (faster-whisper-server, speaches,
 *   whisper.cpp server: free) or leave it blank with OPENAI_API_KEY set to use OpenAI.
 *   Whisper is only used for videos without captions.
 * INTEL_STT_PROVIDER (revai, whisper, captions) picks one when both are configured.
 */
export type SttConfig =
  | { provider: "whisper"; url: string; apiKey: string | null; model: string }
  | { provider: "revai"; token: string };

export const OPENAI_TRANSCRIPTIONS_URL = "https://api.openai.com/v1/audio/transcriptions";

export function sttConfig(env: Record<string, string | undefined>): SttConfig | null {
  const pick = env.INTEL_STT_PROVIDER?.trim().toLowerCase();
  const whisperUrl = env.INTEL_WHISPER_URL?.trim();
  const openAiKey = env.INTEL_WHISPER_API_KEY?.trim() || env.OPENAI_API_KEY?.trim() || "";
  const whisper: SttConfig | null =
    whisperUrl || openAiKey
      ? { provider: "whisper", url: whisperUrl || OPENAI_TRANSCRIPTIONS_URL, apiKey: openAiKey || null, model: env.INTEL_WHISPER_MODEL?.trim() || "whisper-1" }
      : null;
  const revToken = env.REVAI_ACCESS_TOKEN?.trim();
  const rev: SttConfig | null = revToken ? { provider: "revai", token: revToken } : null;
  if (pick === "revai") return rev;
  if (pick === "whisper") return whisper;
  if (pick === "none" || pick === "captions") return null;
  return rev ?? whisper;
}

/** Rev AI transcribes every video (its transcript is the promo copy); Whisper only fills in when there are no captions. */
export function sttFirst(config: SttConfig | null): boolean {
  return config?.provider === "revai";
}

export function sttLabel(config: SttConfig | null): string {
  if (!config) return "captions only";
  if (config.provider === "revai") return "Rev AI";
  return config.url === OPENAI_TRANSCRIPTIONS_URL ? "OpenAI Whisper" : "Whisper (self-hosted)";
}

/** A fetch that can send multipart bodies (FormData) and read text or JSON. */
export type HttpLike = (
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: FormData | string },
) => Promise<{ ok: boolean; status: number; text(): Promise<string>; json(): Promise<unknown> }>;

export type AudioChunk = { name: string; data: Uint8Array; mime: string };

function blobOf(chunk: AudioChunk): Blob {
  return new Blob([chunk.data as unknown as ArrayBuffer], { type: chunk.mime });
}

async function errorText(response: { status: number; text(): Promise<string> }, what: string): Promise<string> {
  const body = (await response.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 200);
  return `${what} returned ${response.status}${body ? `: ${body}` : ""}`;
}

/** Transcribe audio chunks in order with an OpenAI-compatible endpoint. */
export async function whisperTranscribe(http: HttpLike, config: Extract<SttConfig, { provider: "whisper" }>, chunks: readonly AudioChunk[]): Promise<string> {
  const parts: string[] = [];
  for (const chunk of chunks) {
    const form = new FormData();
    form.append("file", blobOf(chunk), chunk.name);
    form.append("model", config.model);
    form.append("response_format", "text");
    const response = await http(config.url, { method: "POST", headers: config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}, body: form });
    if (!response.ok) throw new Error(await errorText(response, "The transcription service"));
    const text = (await response.text()).trim();
    // Some servers ignore response_format and answer JSON.
    parts.push(text.startsWith("{") ? String((JSON.parse(text) as { text?: string }).text ?? "").trim() : text);
  }
  return parts.filter(Boolean).join("\n\n");
}

export const REVAI_API = "https://api.rev.ai/speechtotext/v1";

/** Transcribe with Rev AI: upload each chunk, poll until done, read the plain-text transcript. */
export async function revAiTranscribe(
  http: HttpLike,
  config: Extract<SttConfig, { provider: "revai" }>,
  chunks: readonly AudioChunk[],
  options: { sleep: (ms: number) => Promise<void>; pollMs?: number; maxPolls?: number } = { sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) },
): Promise<string> {
  const auth = { Authorization: `Bearer ${config.token}` };
  const parts: string[] = [];
  for (const chunk of chunks) {
    const form = new FormData();
    form.append("media", blobOf(chunk), chunk.name);
    // Speaker detection on: a promo with a host and a guru reads "Speaker 1: …", "Speaker 2: …" (named after the AI read).
    form.append("options", JSON.stringify({ language: "en" }));
    const created = await http(`${REVAI_API}/jobs`, { method: "POST", headers: auth, body: form });
    if (!created.ok) throw new Error(await errorText(created, "Rev AI"));
    const job = (await created.json()) as { id?: string };
    if (!job.id) throw new Error("Rev AI did not return a job id.");
    let status = "in_progress";
    for (let poll = 0; poll < (options.maxPolls ?? 180) && status === "in_progress"; poll += 1) {
      await options.sleep(options.pollMs ?? 10_000);
      const check = await http(`${REVAI_API}/jobs/${job.id}`, { method: "GET", headers: auth });
      if (!check.ok) throw new Error(await errorText(check, "Rev AI"));
      const body = (await check.json()) as { status?: string; failure_detail?: string };
      status = body.status ?? "failed";
      if (status === "failed") throw new Error(`Rev AI could not transcribe it${body.failure_detail ? `: ${body.failure_detail}` : "."}`);
    }
    if (status !== "transcribed") throw new Error("Rev AI took too long.");
    const transcript = await http(`${REVAI_API}/jobs/${job.id}/transcript`, { method: "GET", headers: { ...auth, Accept: "text/plain" } });
    if (!transcript.ok) throw new Error(await errorText(transcript, "Rev AI"));
    parts.push(await transcript.text());
  }
  return labelRevTranscript(parts);
}

const REV_LINE = /^Speaker (\d+)\s+\d{1,2}:\d{2}(?::\d{2})?\s+/;

/**
 * Rev AI's text transcripts (one per 20-minute part) as one transcript. With two or more voices every paragraph
 * starts with its speaker ("Speaker 1: …", consecutive paragraphs of one speaker joined); with one voice there are no
 * labels. Rev AI numbers speakers per part, so each part's speakers get their own numbers (part 2's first speaker
 * after part 1's last): the AI read names them (`nameSpeakers`), the same person can carry two numbers.
 */
export function labelRevTranscript(parts: readonly string[]): string {
  const paragraphs: { speaker: number | null; text: string }[] = [];
  let offset = 0;
  for (const part of parts) {
    let highest = -1;
    for (const line of part.split(/\n+/)) {
      const m = line.match(REV_LINE);
      const text = line.replace(REV_LINE, "").trim();
      if (!text) continue;
      const local = m ? Number(m[1]) : null;
      if (local !== null) highest = Math.max(highest, local);
      paragraphs.push({ speaker: local === null ? null : offset + local + 1, text });
    }
    offset += highest + 1;
  }
  const voices = new Set(paragraphs.map((p) => p.speaker).filter((n) => n !== null));
  if (voices.size < 2) return paragraphs.map((p) => p.text).join("\n\n");
  const turns: typeof paragraphs = [];
  for (const p of paragraphs) {
    const last = turns[turns.length - 1];
    if (last && p.speaker !== null && last.speaker === p.speaker) last.text += ` ${p.text}`;
    else turns.push({ ...p });
  }
  return turns.map((p) => (p.speaker !== null ? `Speaker ${p.speaker}: ${p.text}` : p.text)).join("\n\n");
}

/** The speaker labels at the start of a transcript's paragraphs ("Speaker 1"), in order of first appearance. */
export function speakerLabels(transcript: string): string[] {
  const seen = new Set<string>();
  for (const m of transcript.matchAll(/(?:^|\n)(Speaker \d+): /g)) seen.add(m[1]!);
  return [...seen];
}

/** Each speaker's first words (at most `chars` per label), so the AI can name speakers that come after its cut-off. */
export function speakerSamples(transcript: string, chars = 400): { label: string; sample: string }[] {
  const out = new Map<string, string>();
  for (const paragraph of transcript.split(/\n{2,}/)) {
    const m = paragraph.match(/^(Speaker \d+): ([\s\S]*)$/);
    if (!m) continue;
    const had = out.get(m[1]!) ?? "";
    if (had.length < chars) out.set(m[1]!, `${had}${had ? " … " : ""}${m[2]!.trim()}`.slice(0, chars));
  }
  return [...out].map(([label, sample]) => ({ label, sample }));
}

/**
 * Puts names on the speaker labels ("Speaker 2: …" → "Doug Hill: …") for the labels the AI named; unnamed labels stay.
 * A name is only a name: letters, spaces, dots, apostrophes and hyphens, at most 60 characters.
 */
export function nameSpeakers(transcript: string, names: readonly { label: string; name: string | null }[]): string {
  const byLabel = new Map<string, string>();
  for (const n of names) {
    const name = n.name?.replace(/\s+/g, " ").trim() ?? "";
    if (/^Speaker \d+$/.test(n.label) && name && name.length <= 60 && /^[\p{L}][\p{L} .'’-]*$/u.test(name)) byLabel.set(n.label, name);
  }
  if (!byLabel.size) return transcript;
  return transcript.replace(/(^|\n)(Speaker \d+): /g, (all, start: string, label: string) => (byLabel.has(label) ? `${start}${byLabel.get(label)}: ` : all));
}

/** Rev AI's text format prefixes every paragraph with "Speaker 0    00:00:01    ". */
export function cleanRevTranscript(text: string): string {
  return text
    .split(/\n+/)
    .map((line) => line.replace(/^Speaker \d+\s+\d{1,2}:\d{2}(?::\d{2})?\s+/, "").trim())
    .filter(Boolean)
    .join("\n\n");
}

// ── The pipeline ────────────────────────────────────────────────────────────

export type ProbeResult = {
  title: string | null;
  uploader: string | null;
  durationSec: number | null;
  thumbnailUrl: string | null;
  /** The platform's description (YouTube descriptions often link the sales page). */
  description: string | null;
  /** Caption tracks the platform has (manual or automatic). */
  hasCaptions: boolean;
};

export type CaptureDeps = {
  /** Guarded page fetch. Null when the page could not be read (the URL may still be a video). */
  fetchPage: (url: string) => Promise<{ finalUrl: string; html: string } | null>;
  /** Turns an embed the downloader cannot read into one it can (a Vidalytics embed into its HLS stream). Null keeps the URL. */
  resolveMedia?: (mediaUrl: string) => Promise<string | null>;
  /** Guarded fetch of one of the page's own scripts (text), to find a player configured in JS. Null when unreadable. */
  fetchScript?: (url: string) => Promise<string | null>;
  probe: (mediaUrl: string) => Promise<ProbeResult>;
  /** WebVTT text of the best English caption track, or null. */
  captions: (mediaUrl: string) => Promise<string | null>;
  download: (mediaUrl: string) => Promise<{ path: string; bytes: number }>;
  /** Audio as chunks small enough for the speech-to-text service. */
  audio: (videoPath: string, maxSec: number) => Promise<AudioChunk[]>;
  /** Null when no speech-to-text service is configured. */
  transcribe: ((chunks: AudioChunk[]) => Promise<{ text: string; source: string }>) | null;
  /** Transcribe with speech-to-text even when the platform has captions (Rev AI); captions become the fallback. */
  speechFirst?: boolean;
  frames: (videoPath: string, times: number[]) => Promise<{ atSec: number; data: Uint8Array }[]>;
  /** Called as each step starts (the page shows it). */
  step: (step: VideoStep) => Promise<void>;
};

export type CaptureResult = {
  mediaUrl: string;
  platform: VideoPlatform;
  title: string | null;
  uploader: string | null;
  durationSec: number | null;
  thumbnailUrl: string | null;
  description: string | null;
  transcript: string;
  transcriptSource: string | null;
  frames: { atSec: number; data: Uint8Array }[];
  page: { finalUrl: string; html: string } | null;
  /** Things that went wrong without stopping the capture. */
  warnings: string[];
};

export class CaptureError extends Error {}

function message(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** The whole capture. Throws CaptureError when nothing useful could be captured. */
export async function runCapturePipeline(deps: CaptureDeps, input: { url: string; limits: VideoLimits; mediaUrl?: string | null }): Promise<CaptureResult> {
  const warnings: string[] = [];
  let mediaUrl = input.mediaUrl || input.url;
  let page: CaptureResult["page"] = null;

  // The Chrome extension already found the video in the person's browser: no page fetch (it is often Cloudflare-gated).
  if (!input.mediaUrl && !isDirectVideoUrl(input.url)) {
    await deps.step("page");
    page = await deps.fetchPage(input.url);
    if (page) {
      let embeds = findEmbeddedVideos(page.html, page.finalUrl);
      if (!embeds[0] && deps.fetchScript) {
        for (const scriptUrl of pageScriptUrls(page.html, page.finalUrl)) {
          const code = await deps.fetchScript(scriptUrl).catch(() => null);
          embeds = code ? findEmbeddedVideos(code, page.finalUrl).filter((embed) => embed.platform !== "file" && embed.platform !== "other") : [];
          if (embeds[0]) break;
        }
      }
      if (embeds[0]) mediaUrl = embeds[0].url;
      else warnings.push("No video player was found on the page, so the page URL itself was tried.");
    } else {
      warnings.push("The page could not be read, so the URL itself was tried as a video.");
    }
  }

  await deps.step("probe");
  if (deps.resolveMedia) mediaUrl = (await deps.resolveMedia(mediaUrl).catch(() => null)) ?? mediaUrl;
  let probe: ProbeResult;
  try {
    probe = await deps.probe(mediaUrl);
  } catch (error) {
    const why = mediaUrl === input.url && !isDirectVideoUrl(input.url) ? (page ? " No video player was found in the page or its scripts: it only loads in a browser (often a Cloudflare-protected page)." : " The page itself could not be read (it may block automated visitors).") : "";
    throw new CaptureError(`No downloadable video was found: ${message(error, "the downloader could not read it").replace(/\.$/, "")}.${why} Open the page in Chrome and click the VidRipper extension: it captures the video, the page and its headline from your browser.`);
  }
  if (probe.durationSec && probe.durationSec > input.limits.maxDurationSec) {
    throw new CaptureError(`The video is ${formatDuration(probe.durationSec)} long; the limit is ${formatDuration(input.limits.maxDurationSec)}.`);
  }

  let transcript = "";
  let transcriptSource: string | null = null;
  const speechFirst = Boolean(deps.transcribe && deps.speechFirst);
  let captionsTried = false;
  const tryCaptions = async () => {
    if (!probe.hasCaptions || captionsTried || transcript) return;
    captionsTried = true;
    await deps.step("captions");
    try {
      const vtt = await deps.captions(mediaUrl);
      const text = vtt ? captionsToText(vtt) : "";
      if (text.length >= 40) {
        transcript = text;
        transcriptSource = "captions";
      }
    } catch (error) {
      warnings.push(`Captions could not be read: ${message(error, "unknown error")}`);
    }
  };
  if (!speechFirst) await tryCaptions();

  await deps.step("download");
  let video: { path: string; bytes: number } | null = null;
  try {
    video = await deps.download(mediaUrl);
  } catch (error) {
    await tryCaptions();
    if (!transcript) throw new CaptureError(`The video could not be downloaded: ${message(error, "unknown error")}`);
    warnings.push(`The video could not be downloaded, so there are no screenshots: ${message(error, "unknown error")}`);
  }

  if (!transcript && video) {
    if (!deps.transcribe) {
      warnings.push("This video has no captions and no speech-to-text service is set up, so there is no transcript. Set REVAI_ACCESS_TOKEN (Rev AI).");
    } else {
      await deps.step("audio");
      const chunks = await deps.audio(video.path, input.limits.maxDurationSec);
      await deps.step("transcribe");
      try {
        const result = await deps.transcribe(chunks);
        transcript = result.text.trim();
        transcriptSource = transcript ? result.source : null;
        if (!transcript) warnings.push("The transcription came back empty (the video may have no speech).");
      } catch (error) {
        warnings.push(`Transcription failed: ${message(error, "unknown error")}`);
      }
    }
  }
  await tryCaptions();

  let frames: CaptureResult["frames"] = [];
  if (video) {
    await deps.step("frames");
    try {
      frames = await deps.frames(video.path, keyframeTimes(probe.durationSec, input.limits.frames));
    } catch (error) {
      warnings.push(`Screenshots failed: ${message(error, "unknown error")}`);
    }
  }

  return {
    mediaUrl,
    platform: detectPlatform(mediaUrl),
    title: probe.title,
    uploader: probe.uploader,
    durationSec: probe.durationSec,
    thumbnailUrl: probe.thumbnailUrl,
    description: probe.description,
    transcript,
    transcriptSource,
    frames,
    page,
    warnings,
  };
}

/** The useful fields of `yt-dlp -J` output. */
export function parseProbeJson(json: string): ProbeResult {
  const data = JSON.parse(json) as Record<string, unknown>;
  const text = (value: unknown, max = 300) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);
  const tracks = (value: unknown) =>
    Boolean(value && typeof value === "object" && Object.keys(value as object).some((lang) => /^en(\b|[-_])/i.test(lang) || lang === "en"));
  const duration = typeof data.duration === "number" && Number.isFinite(data.duration) ? Math.round(data.duration) : null;
  return {
    title: text(data.title),
    uploader: text(data.uploader) ?? text(data.channel) ?? text(data.uploader_id, 120),
    durationSec: duration,
    thumbnailUrl: text(data.thumbnail, 2000),
    description: text(data.description, 20_000),
    hasCaptions: tracks(data.subtitles) || tracks(data.automatic_captions),
  };
}

// ── Publisher, headline and the promo text ─────────────────────────────────

/** The fields of an iSpy publisher used to recognise a video's page. */
export type PublisherForMatch = { id: string; name: string; domains: readonly string[]; website: string | null };

/**
 * Which iSpy publisher put out a video: the page's host against each
 * publisher's domains and website (most specific wins). Platform pages
 * (youtube.com, wistia.com…) never match. Null when unknown.
 */
export function matchVideoPublisher(pageUrl: string, publishers: readonly PublisherForMatch[]): string | null {
  const host = hostOf(pageUrl);
  if (!host || detectPlatform(pageUrl) !== "other") return null;
  let best: { id: string; length: number } | null = null;
  for (const publisher of publishers) {
    for (const entry of [...publisher.domains, ...(publisher.website ? [publisher.website] : [])]) {
      const domain = hostOf(/^[a-z]+:\/\//i.test(entry) ? entry : `https://${entry.replace(/^.*@/, "")}`);
      if (domain && hostIs(host, domain) && (!best || domain.length > best.length)) best = { id: publisher.id, length: domain.length };
    }
  }
  return best?.id ?? null;
}

/**
 * Which iSpy publisher sent an email: an exact from address first, then the
 * sender's domain against each publisher's domains (a subdomain matches; most
 * specific wins). Null when unknown.
 */
export function matchSenderPublisher(
  fromAddress: string,
  publishers: readonly { id: string; domains: readonly string[]; fromAddresses: readonly string[] }[],
): { id: string; matchedBy: "address" | "domain" } | null {
  const address = fromAddress.trim().toLowerCase();
  const domain = address.split("@")[1]?.replace(/^www\./, "") ?? "";
  if (!address) return null;
  for (const publisher of publishers) {
    if (publisher.fromAddresses.some((entry) => entry.trim().toLowerCase() === address)) return { id: publisher.id, matchedBy: "address" };
  }
  if (!domain) return null;
  let best: { id: string; length: number } | null = null;
  for (const publisher of publishers) {
    for (const entry of publisher.domains) {
      const value = entry.trim().toLowerCase().replace(/^.*@/, "").replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
      if (value && hostIs(domain, value) && (!best || value.length > best.length)) best = { id: publisher.id, length: value.length };
    }
  }
  return best ? { id: best.id, matchedBy: "domain" } : null;
}

/** How lists show an assigned publication: its pub code (WAR), else its name. */
export function publicationLabel(input: { assignedPublicationCode?: string | null; assignedPublicationName?: string | null }): string | null {
  return input.assignedPublicationCode?.trim() || input.assignedPublicationName?.trim() || null;
}

export function cleanHeadline(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim().replace(/^["'“”]+|["'“”]+$/g, "").trim();
  return text.length >= 4 ? text.slice(0, 300) : null;
}

/** The page's own headline when it has one in text: its first h1-h3, else its title. */
export function pageHeadline(page: { title: string | null; headings: readonly string[] } | null): string | null {
  if (!page) return null;
  return cleanHeadline(page.headings.find((heading) => heading.trim().length >= 8) ?? null) ?? cleanHeadline(page.title);
}

/** The promo's headline block, as VidRipper reads it: eyebrow, headline, subhead, subhead2. */
export type HeadlineBlock = { eyebrow: string | null; headline: string | null; subhead: string | null; subhead2: string | null };

export const EMPTY_HEADLINE: HeadlineBlock = { eyebrow: null, headline: null, subhead: null, subhead2: null };

export function cleanHeadlineBlock(raw: unknown): HeadlineBlock {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const line = (key: string, min = 2) => {
    const text = typeof value[key] === "string" ? (value[key] as string).replace(/\s+/g, " ").trim().replace(/^["'“”]+|["'“”]+$/g, "").trim() : "";
    return text.length >= min ? text.slice(0, 400) : null;
  };
  return { eyebrow: line("eyebrow"), headline: line("headline", 4), subhead: line("subhead"), subhead2: line("subhead2") };
}

export function hasHeadline(block: HeadlineBlock): boolean {
  return Boolean(block.eyebrow || block.headline || block.subhead || block.subhead2);
}

/** The original VidRipper's instructions, kept word for word where they apply. */
export const HEADLINE_SYSTEM = `You read the promo headline block of a financial (or health) newsletter promo for a newsletter publisher's research team. Report text verbatim; never invent, summarise or correct it.`;

export const HEADLINE_IMAGE_PROMPT = `This image is either the top of a financial promo landing page or the pre-play thumbnail of its VSL video (or an early frame of the video). Extract the promo headline block, verbatim, in these parts:
- "eyebrow": the small pre-headline line ABOVE the headline (e.g. "FORMER CIA ADVISOR RELEASES:").
- "headline": the single largest / most prominent line (e.g. "THE AI BLACK PAPER").
- "subhead": the line directly under the headline (e.g. "WARNS THE AI BUBBLE IS SET TO POP ON JULY 29TH AT 6:30PM").
- "subhead2": a secondary subhead or pull-quote, often below the video (e.g. "The Dow Could Drop By 80% - Former CIA Advisor Jim Rickards").
Which text to read: if there is promo text ABOVE the video, use that; otherwise read the headline block from the video thumbnail shown in the image.
Ignore only an obvious cookie/consent/privacy popup or an "I AGREE" access box overlaying the page. Still read the main promo hero (the largest heading and its sub-lines), including confirmation-style headers (e.g. "MEETING CONFIRMED"). Return all nulls ONLY if the image is purely a bot/security verification page, a blank frame, or has no marketing content.
Use null for any part that is not present.`;

export function headlineTextPrompt(heroText: string): string {
  return `The following is the raw hero/top text scraped from a financial promo landing page (order roughly matches on-page order):

"""
${heroText.slice(0, 2000)}
"""

Extract the promo headline block, verbatim, in these parts:
- "eyebrow": the small pre-headline line above the headline.
- "headline": the single largest / most prominent line.
- "subhead": the line directly under the headline.
- "subhead2": a secondary subhead or pull-quote.
Ignore nav links, buttons, disclaimers, boilerplate and cookie/consent popups. If there is no promo headline, return all nulls. Use null for any part not present.`;
}

export const HEADLINE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["eyebrow", "headline", "subhead", "subhead2"],
  properties: {
    eyebrow: { type: ["string", "null"] },
    headline: { type: ["string", "null"] },
    subhead: { type: ["string", "null"] },
    subhead2: { type: ["string", "null"] },
  },
} as const;

/**
 * The promo copy a video becomes (download, extraction, Promo Analyzer): its
 * headline block on top, in VidRipper's order (eyebrow, headline, subhead,
 * subhead2), then the transcript.
 */
export function videoPromoText(input: { eyebrow?: string | null; headline: string | null; subhead?: string | null; subhead2?: string | null; transcript: string }): string {
  const transcript = input.transcript.trim();
  const lines = [
    input.eyebrow ? `EYEBROW: ${input.eyebrow}` : null,
    input.headline ? `HEADLINE: ${input.headline}` : null,
    input.subhead ? `SUBHEAD: ${input.subhead}` : null,
    input.subhead2 ? `SUBHEAD 2: ${input.subhead2}` : null,
  ].filter(Boolean);
  return lines.length ? `${lines.join("\n")}\n\n${transcript}` : transcript;
}

/**
 * The reverse of `videoPromoText`: the headline block lines at the top of a promo's copy and the transcript under
 * them. `block` is null when the copy does not start with any block line (not a captured video or page).
 */
export function parseVideoPromoText(text: string): { block: HeadlineBlock | null; transcript: string } {
  const lines = text.replace(/\r\n?/g, "\n").trim().split("\n");
  const block: HeadlineBlock = { ...EMPTY_HEADLINE };
  let i = 0;
  for (; i < lines.length; i++) {
    const m = lines[i]!.trim().match(/^(EYEBROW|HEADLINE|SUBHEAD 2|SUBHEAD):\s*(.*)$/);
    if (!m) break;
    const value = m[2]!.trim() || null;
    if (m[1] === "EYEBROW") block.eyebrow = value;
    else if (m[1] === "HEADLINE") block.headline = value;
    else if (m[1] === "SUBHEAD") block.subhead = value;
    else block.subhead2 = value;
  }
  return i > 0 ? { block, transcript: lines.slice(i).join("\n").trim() } : { block: null, transcript: lines.join("\n").trim() };
}

// ── Vidalytics ──────────────────────────────────────────────────────────────

/** A Vidalytics embed URL's account and embed ids. */
export function vidalyticsEmbed(url: string): { account: string; embed: string } | null {
  const match = url.match(/fast\.vidalytics\.com\/embeds\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)/);
  return match ? { account: match[1]!, embed: match[2]! } : null;
}

/**
 * The playable HLS stream inside a Vidalytics embed's loader.min.js (the embed
 * page itself is Cloudflare-protected and refuses downloaders; the loader is
 * public). An embed can hold several videos (the VSL plus short intro/CTA
 * loops): the one with the longest duration is the VSL. As the original
 * VidRipper does it.
 */
export function vidalyticsStreamFromLoader(loaderJs: string, account: string): string | null {
  const src = loaderJs.replace(/\\\//g, "/");
  const escaped = account.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const streams = new Map<string, string>();
  for (const match of src.matchAll(new RegExp(`fast\\.vidalytics\\.com/video/${escaped}/([A-Za-z0-9_-]+)/\\d+/\\d+__FFMPEG/stream\\.m3u8`, "g"))) {
    if (!streams.has(match[1]!)) streams.set(match[1]!, `https://${match[0]}`);
  }
  if (!streams.size) return null;
  let best: { id: string; duration: number } | null = null;
  for (const match of src.matchAll(/"duration"\s*:\s*([\d.]+)/g)) {
    const duration = Number(match[1]);
    if (!Number.isFinite(duration)) continue;
    // The duration belongs to the video named nearest before it.
    const before = src.slice(Math.max(0, (match.index ?? 0) - 600), match.index ?? 0);
    const ids = [...before.matchAll(new RegExp(`/video/${escaped}/([A-Za-z0-9_-]+)/`, "g"))].map((video) => video[1]!).filter((id) => streams.has(id));
    const id = ids[ids.length - 1];
    if (id && (!best || duration > best.duration)) best = { id, duration };
  }
  return streams.get(best?.id ?? [...streams.keys()][0]!) ?? null;
}

// ── The Chrome extension ────────────────────────────────────────────────────

export type ExtensionCapture = {
  pageUrl: string;
  /** The video the extension found on the page, or null to let the server look. */
  mediaUrl: string | null;
  title: string | null;
  heroText: string | null;
  /** JPEG bytes of the visible top of the page. */
  screenshot: Uint8Array | null;
  /** The creative (promo) code the person typed, which links the promo's stats. */
  creativeCode: string | null;
  /** video (find and download the video) or page (an HTML transcript page: its copy is the promo). */
  kind: "video" | "page";
  /** Page captures: the page's copy, as the browser shows it. */
  copy: string | null;
  /** The whole page, top to bottom, as JPEG pieces (the page's PDF). */
  pageShots: { data: Uint8Array; width: number; height: number }[];
  /** A promo from outside Agora (no creative code); it is named instead. */
  nonAgora: boolean;
  promoName: string | null;
};

export const MAX_EXTENSION_SCREENSHOT = 8 * 1024 * 1024;
/** The full-page screenshot: at most this many pieces, each at most 6 MB, 45 MB in all. */
export const MAX_PAGE_SHOTS = 60;
export const MAX_PAGE_SHOTS_BYTES = 45 * 1024 * 1024;
/** The largest capture body the extension may send (the full page dominates; base64 adds a third). */
export const MAX_EXTENSION_BODY = Math.ceil((MAX_PAGE_SHOTS_BYTES + MAX_EXTENSION_SCREENSHOT) * 1.4) + 2 * 1024 * 1024;
/** A page's copy is kept up to this many characters. */
export const MAX_PAGE_COPY = 600_000;

/** Check and tidy what the Chrome extension posts. */
export function parseExtensionCapture(body: unknown): { ok: true; value: ExtensionCapture } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Send JSON." };
  const raw = body as Record<string, unknown>;
  const url = (value: unknown) => {
    if (typeof value !== "string" || value.length > 4000) return null;
    try {
      const parsed = new URL(value.trim());
      return /^https?:$/.test(parsed.protocol) ? parsed.toString() : null;
    } catch {
      return null;
    }
  };
  const pageUrl = url(raw.pageUrl ?? raw.page_url);
  if (!pageUrl) return { ok: false, error: "pageUrl must be an http(s) address." };
  const mediaUrl = url(raw.mediaUrl ?? raw.url);
  let screenshot: Uint8Array | null = null;
  if (typeof raw.screenshot === "string") {
    const match = raw.screenshot.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (match) {
      const bytes = Uint8Array.from(Buffer.from(match[2]!, "base64"));
      if (bytes.byteLength > MAX_EXTENSION_SCREENSHOT) return { ok: false, error: "The screenshot is too large." };
      screenshot = bytes.byteLength ? bytes : null;
    }
  }
  const text = (value: unknown, max: number) => (typeof value === "string" && value.trim() ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max) : null);
  const kind = raw.kind === "page" ? "page" : "video";
  const copy = kind === "page" ? text(raw.copy, MAX_PAGE_COPY) : null;
  if (kind === "page" && (!copy || copy.length < 200)) return { ok: false, error: "No transcript text was found on this page." };
  const pageShots: ExtensionCapture["pageShots"] = [];
  let shotBytes = 0;
  if (Array.isArray(raw.pageShots)) {
    for (const item of raw.pageShots.slice(0, MAX_PAGE_SHOTS)) {
      const shot = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
      const match = typeof shot.data === "string" ? shot.data.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/) : null;
      const width = Number(shot.width);
      const height = Number(shot.height);
      if (!match || !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 10_000 || height > 20_000) continue;
      const bytes = Uint8Array.from(Buffer.from(match[1]!, "base64"));
      if (!bytes.byteLength || bytes.byteLength > 6 * 1024 * 1024) continue;
      shotBytes += bytes.byteLength;
      if (shotBytes > MAX_PAGE_SHOTS_BYTES) return { ok: false, error: "The full-page screenshot is too large." };
      pageShots.push({ data: bytes, width, height });
    }
  }
  const nonAgora = raw.nonAgora === true;
  return {
    ok: true,
    value: {
      pageUrl,
      mediaUrl: mediaUrl && mediaUrl !== pageUrl ? mediaUrl : null,
      title: text(raw.title, 300),
      heroText: text(raw.heroText ?? raw.hero_text, 4000),
      screenshot,
      creativeCode: nonAgora ? null : cleanCreativeCode(raw.creativeCode),
      kind,
      copy,
      pageShots,
      nonAgora,
      promoName: text(raw.promoName, 200)?.replace(/\s+/g, " ") ?? null,
    },
  };
}

/** A creative (promo) code as typed: trimmed, inner spaces removed, at most 80 characters. Several codes may be comma-separated. Null when empty or not a code. */
export function cleanCreativeCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().replace(/\s*([,;])\s*/g, "$1").replace(/\s+/g, "").slice(0, 80);
  return code && /^[A-Za-z0-9][A-Za-z0-9_.,;:/-]*$/.test(code) ? code : null;
}

/** The name a captured promo is listed under: the one people gave it, else its headline, else the video's title. */
export function videoPromoName(video: { promoName?: string | null; headline?: string | null; title?: string | null }): string | null {
  return video.promoName?.trim() || video.headline?.trim() || video.title?.trim() || null;
}

/** A publication's pub code (WAR, XAI…): upper case letters and digits (and - _), at most 20. Null when empty or not a code. */
export function cleanPubCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return /^[A-Z0-9][A-Z0-9_-]{0,19}$/.test(code) ? code : null;
}
