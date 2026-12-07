import { describe, expect, it } from "vitest";
import {
  CaptureError,
  buildDigest,
  captionsToText,
  checkPublicUrl,
  checkUrlShape,
  labelRevTranscript,
  nameSpeakers,
  speakerLabels,
  speakerSamples,
  csvCell,
  detectPlatform,
  emailExportCsv,
  entityKey,
  extractionPrompt,
  findEmbeddedVideos,
  guardedFetch,
  isPrivateAddress,
  isSlackWebhookUrl,
  keyframeTimes,
  landingPromptBlock,
  maskWebhook,
  nameConflict,
  normalizeEntityInput,
  parseDigestEmails,
  parseLandingHtml,
  parseProbeJson,
  planMerge,
  planRefMove,
  resolveNames,
  revAiTranscribe,
  runCapturePipeline,
  sttConfig,
  sttFirst,
  toCsv,
  videoExtractionPrompt,
  videoLimits,
  whisperTranscribe,
  type CaptureDeps,
  type FetchOnce,
  type HttpLike,
  type RadarSummary,
  type RegistryEntry,
  type VideoStep,
  matchVideoPublisher,
  matchSenderPublisher,
  publicationLabel,
  pageHeadline,
  pageScriptUrls,
  videoExportCsv,
  videoPromoText,
  cleanHeadline,
  cleanHeadlineBlock,
  hasHeadline,
  parseExtensionCapture,
  vidalyticsEmbed,
  vidalyticsStreamFromLoader,
  cleanCreativeCode,
  cleanPubCode,
  videoPromoName,
} from "./index";

// ── URL guard ───────────────────────────────────────────────────────────────

describe("isPrivateAddress", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "::1",
    "::",
    "fe80::1",
    "fd00::1",
    "fc12:3456::1",
    "::ffff:127.0.0.1",
    "::ffff:10.0.0.1",
    "::ffff:a9fe:a9fe",
    "64:ff9b::10.0.0.1",
    "2002:c0a8:0101::1",
    "ff02::1",
    "not-an-ip",
  ])("blocks %s", (address) => {
    expect(isPrivateAddress(address)).toBe(true);
  });

  it.each(["8.8.8.8", "1.1.1.1", "172.32.0.1", "192.169.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8", "2001:4860:4860::8888"])("allows %s", (address) => {
    expect(isPrivateAddress(address)).toBe(false);
  });
});

describe("checkUrlShape", () => {
  it.each([
    ["ftp://example.com/file", "Only http"],
    ["javascript:alert(1)", "Only http"],
    ["http://localhost:3000/", "non-standard port"],
    ["http://localhost/", "private host"],
    ["http://intranet/", "private host"],
    ["http://db.railway.internal/", "private host"],
    ["http://printer.local/", "private host"],
    ["http://127.0.0.1/", "private address"],
    ["http://[::1]/", "private address"],
    ["http://2130706433/", "private address"],
    ["http://0x7f000001/", "private address"],
    ["https://user:pw@example.com/", "user name"],
    ["https://example.com:8443/", "non-standard port"],
    ["not a url", "not a valid URL"],
  ])("refuses %s", (url, reason) => {
    const result = checkUrlShape(url);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain(reason);
  });

  it("accepts ordinary public URLs", () => {
    expect(checkUrlShape("https://www.example.com/offer?a=1").ok).toBe(true);
    expect(checkUrlShape("http://example.com:80/").ok).toBe(true);
    expect(checkUrlShape("https://8.8.8.8/").ok).toBe(true);
  });
});

describe("checkPublicUrl", () => {
  it("refuses a public-looking name that resolves to a private address", async () => {
    const result = await checkPublicUrl("https://evil.example.com/", async () => ["93.184.216.34", "10.0.0.5"]);
    expect(result).toEqual({ ok: false, reason: "That link points at a private address." });
  });

  it("refuses names that do not resolve", async () => {
    const result = await checkPublicUrl("https://nope.example.com/", async () => {
      throw new Error("ENOTFOUND");
    });
    expect(result.ok).toBe(false);
  });

  it("accepts names that resolve publicly", async () => {
    expect((await checkPublicUrl("https://example.com/", async () => ["93.184.216.34"])).ok).toBe(true);
  });
});

describe("guardedFetch", () => {
  const resolve = async (host: string) => (host === "internal.example.com" ? ["192.168.0.10"] : ["93.184.216.34"]);
  const page = (body: string) => ({ status: 200, headers: { "content-type": "text/html" }, body: new TextEncoder().encode(body), truncated: false });

  it("follows redirects and checks every hop", async () => {
    const seen: string[] = [];
    const fetchOnce: FetchOnce = async (url) => {
      seen.push(url.toString());
      if (url.hostname === "track.example.com") return { status: 302, headers: { location: "https://offer.example.com/vsl" }, body: new Uint8Array(), truncated: false };
      return page("<title>Offer</title>");
    };
    const result = await guardedFetch("https://track.example.com/c/123", { fetchOnce, resolve });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.finalUrl).toBe("https://offer.example.com/vsl");
      expect(result.redirects).toEqual(["https://offer.example.com/vsl"]);
    }
    expect(seen).toEqual(["https://track.example.com/c/123", "https://offer.example.com/vsl"]);
  });

  it("stops a redirect into a private network before requesting it", async () => {
    const seen: string[] = [];
    const fetchOnce: FetchOnce = async (url) => {
      seen.push(url.hostname);
      return { status: 301, headers: { location: "http://169.254.169.254/latest/meta-data/" }, body: new Uint8Array(), truncated: false };
    };
    const result = await guardedFetch("https://track.example.com/x", { fetchOnce, resolve });
    expect(result.ok).toBe(false);
    expect(seen).toEqual(["track.example.com"]);
  });

  it("stops at a host that resolves privately, and after too many redirects", async () => {
    const blocked = await guardedFetch("https://internal.example.com/", { fetchOnce: async () => page("x"), resolve });
    expect(blocked.ok).toBe(false);
    let n = 0;
    const loop = await guardedFetch("https://a.example.com/", {
      fetchOnce: async () => ({ status: 302, headers: { location: `/next-${(n += 1)}` }, body: new Uint8Array(), truncated: false }),
      resolve,
    });
    expect(loop).toMatchObject({ ok: false, reason: "Too many redirects." });
  });
});

// ── Landing pages ───────────────────────────────────────────────────────────

describe("parseLandingHtml", () => {
  const html = `<html><head><title>The 3-Day Retirement Fix &amp; More</title><meta name="description" content="A free briefing."><script>var x = "<h1>no</h1>";</script></head>
  <body><nav><a href="/home">Home</a></nav><h1>Retire on <em>your</em> terms</h1><h2>Order today</h2><h2>Order today</h2>
  <p>Join for just $49 a year.</p><a href="/order?src=vsl">Yes, I want it</a><footer>© Company</footer></body></html>`;

  it("keeps the title, description, headings, text and absolute links, and drops scripts, nav and footer", () => {
    const page = parseLandingHtml(html, "https://offer.example.com/vsl");
    expect(page.title).toBe("The 3-Day Retirement Fix & More");
    expect(page.description).toBe("A free briefing.");
    expect(page.headings).toEqual(["Retire on your terms", "Order today"]);
    expect(page.text).toContain("Join for just $49 a year.");
    expect(page.text).not.toContain("var x");
    expect(page.text).not.toContain("© Company");
    expect(page.links.map((link) => link.href)).toEqual(["https://offer.example.com/order?src=vsl"]);
  });

  it("adds a landing block to the email extraction prompt only when a page was captured", () => {
    const base = { brandContext: "Brand", competitorName: "Rival", fromName: null, fromAddress: "a@rival.com", subject: "S", receivedAt: new Date("2026-11-02T00:00:00Z"), text: "Body", links: [] };
    expect(extractionPrompt(base)).not.toContain("landing page it links to");
    const page = parseLandingHtml(html, "https://offer.example.com/vsl");
    const prompt = extractionPrompt({ ...base, landing: { url: "https://t.example.com/1", finalUrl: "https://offer.example.com/vsl", ...page } });
    expect(prompt).toContain("The landing page it links to (fetched by us, text only):");
    expect(prompt).toContain("URL: https://offer.example.com/vsl");
    expect(prompt).toContain("Headings: Retire on your terms | Order today");
  });

  it("truncates long landing text", () => {
    const block = landingPromptBlock({ url: "https://x.example.com", finalUrl: null, title: null, headings: [], text: "a".repeat(20_000) });
    expect(block).toContain("[…page truncated]");
    expect(block.length).toBeLessThan(9_000);
  });
});

// ── Registries ──────────────────────────────────────────────────────────────

const entries: RegistryEntry[] = [
  { id: "e1", kind: "expert", name: "Dr. Jane O'Neil", aliases: ["Jane Oneil"] },
  { id: "e2", kind: "expert", name: "Sam Lee", aliases: [] },
  { id: "t1", kind: "topic", name: "retirement", aliases: ["retiring"] },
  { id: "l1", kind: "list", name: "The Morning Edge", aliases: ["edge@rival.com"] },
  { id: "l2", kind: "list", name: "Rival Alerts", aliases: [] },
];

describe("registry", () => {
  it("keys names without case, accents or punctuation", () => {
    expect(entityKey("Dr. Jane O'Neil")).toBe("dr jane oneil");
    expect(entityKey("  José   Núñez ")).toBe("jose nunez");
    expect(entityKey("edge@Rival.com")).toBe("edge@rival.com");
  });

  it("resolves extraction names to entries and lists the new ones once", () => {
    const result = resolveNames(entries, "expert", ["dr jane o’neil", "JANE ONEIL", "Sam Lee", "New Person", "new person", " "]);
    expect(result).toEqual({ ids: ["e1", "e2"], create: ["New Person"] });
    expect(resolveNames(entries, "topic", ["Retiring", "Gold Coins"])).toEqual({ ids: ["t1"], create: ["gold coins"] });
  });

  it("plans a merge that folds the source's names into the target", () => {
    const plan = planMerge(entries[1]!, { ...entries[0]!, aliases: ["Jane Oneil", "sam lee"] });
    expect(plan).toEqual({ aliases: ["Jane Oneil", "sam lee"] });
    expect(planMerge({ ...entries[1]!, aliases: ["Samuel Lee"] }, entries[0]!)).toEqual({ aliases: ["Jane Oneil", "Sam Lee", "Samuel Lee"] });
    expect(planMerge(entries[0]!, entries[0]!)).toEqual({ error: "Pick a different entry to merge into." });
    expect(planMerge(entries[2]!, entries[0]!)).toEqual({ error: "Only entries of the same kind can be merged." });
  });

  it("after a merge the old spelling resolves to the target, not a new entry", () => {
    const plan = planMerge(entries[1]!, entries[0]!);
    if ("error" in plan) throw new Error(plan.error);
    const merged = entries.filter((entry) => entry.id !== "e2").map((entry) => (entry.id === "e1" ? { ...entry, aliases: plan.aliases } : entry));
    expect(resolveNames(merged, "expert", ["Sam Lee"])).toEqual({ ids: ["e1"], create: [] });
  });

  it("moves refs without duplicating an email the target already has", () => {
    const plan = planRefMove(
      [
        { id: "r1", emailId: "m1", videoId: null },
        { id: "r2", emailId: "m2", videoId: null },
        { id: "r3", emailId: null, videoId: "v1" },
      ],
      [{ emailId: "m2", videoId: null }],
    );
    expect(plan).toEqual({ move: ["r1", "r3"], drop: ["r2"] });
  });

  it("cleans the edit form and spots names another entry uses", () => {
    const input = normalizeEntityInput("list", { name: "  Gold   Weekly ", aliases: "Gold@Rival.com, gold weekly\nGW", category: "hotlist", notes: "" });
    expect(input).toEqual({ name: "Gold Weekly", aliases: ["gold@rival.com", "GW"], category: "hotlist", notes: null });
    expect(normalizeEntityInput("topic", { name: "Gold", aliases: "", category: "paid", notes: "x" })).toMatchObject({ name: "gold", category: null });
    expect(nameConflict(entries, { id: "e2", kind: "expert", name: "Sam Lee", aliases: ["jane oneil"] })).toContain("Dr. Jane O'Neil");
    expect(nameConflict(entries, { id: "e2", kind: "expert", name: "Samuel", aliases: [] })).toBeNull();
  });
});

// ── Video capture ───────────────────────────────────────────────────────────

describe("video helpers", () => {
  it("detects platforms by host", () => {
    expect(detectPlatform("https://youtu.be/abcdefghijk")).toBe("youtube");
    expect(detectPlatform("https://www.youtube.com/watch?v=abcdefghijk")).toBe("youtube");
    expect(detectPlatform("https://vimeo.com/123456789")).toBe("vimeo");
    expect(detectPlatform("https://fast.wistia.net/embed/iframe/abc123xyz")).toBe("wistia");
    expect(detectPlatform("https://cdn.example.com/vsl.mp4?x=1")).toBe("file");
    expect(detectPlatform("https://offer.example.com/vsl")).toBe("other");
  });

  it("finds embedded players on a sales page, best first", () => {
    const html = `
      <div class="wistia_embed wistia_async_ab12cd34ef videoFoam=true"></div>
      <iframe src="//www.youtube.com/embed/dQw4w9WgXcQ?rel=0"></iframe>
      <iframe src="https://player.vimeo.com/video/76979871?h=8272103f6e&amp;title=0"></iframe>
      <script src="https://fast.vidalytics.com/embeds/AbC123/XyZ789/player.js"></script>
      <video-js data-account="1234567890" data-player="HJx" data-video-id="6300000000001"></video-js>
      <video src="/media/promo.mp4"></video>`;
    const found = findEmbeddedVideos(html, "https://offer.example.com/vsl");
    expect(found.map((video) => video.platform)).toEqual(["youtube", "vimeo", "wistia", "vidalytics", "brightcove", "file"]);
    expect(found[0]!.url).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(found[1]!.url).toBe("https://player.vimeo.com/video/76979871?h=8272103f6e");
    expect(found[2]!.url).toBe("https://fast.wistia.net/embed/iframe/ab12cd34ef");
    expect(found[4]!.url).toBe("https://players.brightcove.net/1234567890/HJx_default/index.html?videoId=6300000000001");
    expect(found[5]!.url).toBe("https://offer.example.com/media/promo.mp4");
    expect(findEmbeddedVideos("<p>No video here</p>", "https://x.example.com")).toEqual([]);
  });

  it("finds every current Wistia embed style", () => {
    const page = "https://pro.paradigm-press.info/p/bil_launch_1126/WBIL6B01/";
    const ids = (html: string) => findEmbeddedVideos(html, page).map((video) => video.url);
    const want = ["https://fast.wistia.net/embed/iframe/a1b2c3d4e5"];
    expect(ids('<script src="https://fast.wistia.com/player.js" async></script><script src="https://fast.wistia.com/embed/a1b2c3d4e5.js" async type="module"></script><wistia-player media-id="a1b2c3d4e5" aspect="1.7777"></wistia-player>')).toEqual(want);
    expect(ids("<wistia-player media-id=a1b2c3d4e5></wistia-player>")).toEqual(want);
    expect(ids('<script src="//fast.wistia.com/embed/medias/a1b2c3d4e5.jsonp" async></script>')).toEqual(want);
    expect(ids('<span class="wistia_embed wistia_async_a1b2c3d4e5 popover=true">&nbsp;</span>')).toEqual(want);
    expect(ids('window._wq = window._wq || []; _wq.push({ id: "a1b2c3d4e5", onReady: function (video) {} });')).toEqual(want);
    expect(ids('Wistia.embed("a1b2c3d4e5", { videoFoam: true });')).toEqual(want);
    expect(ids('<div data-wistia-media-id="a1b2c3d4e5"></div>')).toEqual(want);
  });

  it("lists the page's own scripts to search for a player configured in JS", () => {
    const html = `<script src="/assets/app.4f2.js"></script><script src="https://cdn.paradigm-press.info/vsl/config.js"></script>
      <script src="https://www.googletagmanager.com/gtm.js?id=GTM-1"></script><script src="/js/jquery.min.js"></script>`;
    expect(pageScriptUrls(html, "https://pro.paradigm-press.info/p/x/")).toEqual(["https://pro.paradigm-press.info/assets/app.4f2.js", "https://cdn.paradigm-press.info/vsl/config.js"]);
  });

  it("turns auto-captions into readable text without the rolling repeats", () => {
    const vtt = `WEBVTT
Kind: captions

00:00:00.000 --> 00:00:02.000 align:start position:0%
welcome<00:00:00.500><c> to</c><c> the</c>

00:00:02.000 --> 00:00:04.000
welcome to the

00:00:02.000 --> 00:00:04.000
show &amp; tell

1
00:00:04,000 --> 00:00:05,000
[Music]`;
    expect(captionsToText(vtt)).toBe("welcome to the show & tell");
  });

  it("spaces keyframes through the video", () => {
    expect(keyframeTimes(600, 6)).toEqual([2, 120, 239, 357, 476, 595]);
    expect(keyframeTimes(6, 6)).toEqual([3]);
    expect(keyframeTimes(null, 6)).toEqual([0]);
  });

  it("reads yt-dlp's JSON", () => {
    const probe = parseProbeJson(JSON.stringify({ title: " The Big Reset ", channel: "Rival TV", duration: 1834.6, thumbnail: "https://i.ytimg.com/x.jpg", description: "Order: https://offer.rival.com", automatic_captions: { "en-orig": [{}] } }));
    expect(probe).toEqual({ title: "The Big Reset", uploader: "Rival TV", durationSec: 1835, thumbnailUrl: "https://i.ytimg.com/x.jpg", description: "Order: https://offer.rival.com", hasCaptions: true });
    expect(parseProbeJson(JSON.stringify({ subtitles: { fr: [{}] } })).hasCaptions).toBe(false);
  });

  it("reads limits from the environment with safe caps", () => {
    expect(videoLimits({})).toEqual({ maxDurationSec: 7200, maxDownloadBytes: 600 * 1024 * 1024, frames: 12 });
    expect(videoLimits({ INTEL_VIDEO_MAX_MINUTES: "999", INTEL_VIDEO_MAX_MB: "-1" }).maxDurationSec).toBe(240 * 60);
    expect(videoLimits({ INTEL_VIDEO_SCREENSHOTS: "500" }).frames).toBe(30);
    expect(videoLimits({ INTEL_VIDEO_SCREENSHOTS: "4" }).frames).toBe(4);
  });

  it("picks a speech-to-text service from the environment", () => {
    expect(sttConfig({})).toBeNull();
    expect(sttConfig({ INTEL_WHISPER_URL: "http://whisper:8000/v1/audio/transcriptions" })).toEqual({ provider: "whisper", url: "http://whisper:8000/v1/audio/transcriptions", apiKey: null, model: "whisper-1" });
    expect(sttConfig({ OPENAI_API_KEY: "sk" })).toMatchObject({ provider: "whisper", url: "https://api.openai.com/v1/audio/transcriptions", apiKey: "sk" });
    expect(sttConfig({ REVAI_ACCESS_TOKEN: "rev" })).toEqual({ provider: "revai", token: "rev" });
    expect(sttConfig({ OPENAI_API_KEY: "sk", REVAI_ACCESS_TOKEN: "rev", INTEL_STT_PROVIDER: "revai" })).toEqual({ provider: "revai", token: "rev" });
    expect(sttConfig({ OPENAI_API_KEY: "sk", INTEL_STT_PROVIDER: "captions" })).toBeNull();
    // Rev AI wins when both are set, and transcribes even captioned videos.
    expect(sttConfig({ OPENAI_API_KEY: "sk", REVAI_ACCESS_TOKEN: "rev" })).toEqual({ provider: "revai", token: "rev" });
    expect(sttConfig({ OPENAI_API_KEY: "sk", REVAI_ACCESS_TOKEN: "rev", INTEL_STT_PROVIDER: "whisper" })).toMatchObject({ provider: "whisper" });
    expect(sttFirst(sttConfig({ REVAI_ACCESS_TOKEN: "rev" }))).toBe(true);
    expect(sttFirst(sttConfig({ OPENAI_API_KEY: "sk" }))).toBe(false);
  });
});

describe("speech-to-text clients", () => {
  const chunk = { name: "part-000.mp3", data: new Uint8Array([1, 2, 3]), mime: "audio/mpeg" };
  const reply = (status: number, body: unknown) => ({
    ok: status < 400,
    status,
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
    json: async () => body,
  });

  it("posts each chunk to a Whisper-compatible endpoint and joins the text", async () => {
    const calls: { url: string; auth?: string; model?: unknown }[] = [];
    const http: HttpLike = async (url, init) => {
      calls.push({ url, auth: init.headers?.Authorization, model: (init.body as FormData).get("model") });
      return reply(200, calls.length === 1 ? "Part one." : '{"text":"Part two."}');
    };
    const text = await whisperTranscribe(http, { provider: "whisper", url: "http://whisper.test/v1/audio/transcriptions", apiKey: null, model: "small" }, [chunk, { ...chunk, name: "part-001.mp3" }]);
    expect(text).toBe("Part one.\n\nPart two.");
    expect(calls).toEqual([
      { url: "http://whisper.test/v1/audio/transcriptions", auth: undefined, model: "small" },
      { url: "http://whisper.test/v1/audio/transcriptions", auth: undefined, model: "small" },
    ]);
    const failing: HttpLike = async () => reply(429, "slow down");
    await expect(whisperTranscribe(failing, { provider: "whisper", url: "http://w", apiKey: "k", model: "m" }, [chunk])).rejects.toThrow("returned 429: slow down");
  });

  it("uploads to Rev AI, polls and reads the plain transcript", async () => {
    const seen: string[] = [];
    let polls = 0;
    const http: HttpLike = async (url, init) => {
      seen.push(`${init.method} ${url.replace("https://api.rev.ai/speechtotext/v1", "")}`);
      if (url.endsWith("/jobs")) return reply(200, { id: "job1", status: "in_progress" });
      if (url.endsWith("/transcript")) return reply(200, "Speaker 0    00:00:01    Hello there.\nSpeaker 0    00:01:05    Buy now.");
      polls += 1;
      return reply(200, { status: polls < 2 ? "in_progress" : "transcribed" });
    };
    const text = await revAiTranscribe(http, { provider: "revai", token: "t" }, [chunk], { sleep: async () => undefined });
    expect(text).toBe("Hello there.\n\nBuy now.");
    expect(seen).toEqual(["POST /jobs", "GET /jobs/job1", "GET /jobs/job1", "GET /jobs/job1/transcript"]);
  });
});

function fakeDeps(overrides: Partial<CaptureDeps> = {}) {
  const steps: VideoStep[] = [];
  const calls: string[] = [];
  const deps: CaptureDeps = {
    fetchPage: async (url) => {
      calls.push(`page ${url}`);
      return { finalUrl: url, html: '<iframe src="https://fast.wistia.net/embed/iframe/abc123def"></iframe><h1>Watch</h1>' };
    },
    probe: async (url) => {
      calls.push(`probe ${url}`);
      return { title: "VSL", uploader: null, durationSec: 1200, thumbnailUrl: null, description: null, hasCaptions: false };
    },
    captions: async () => {
      calls.push("captions");
      return "WEBVTT\n\n00:00:00.000 --> 00:00:03.000\nThis is the caption transcript of the promo, long enough to keep.";
    },
    download: async () => {
      calls.push("download");
      return { path: "/tmp/v.mp4", bytes: 1000 };
    },
    audio: async () => {
      calls.push("audio");
      return [{ name: "a.mp3", data: new Uint8Array([1]), mime: "audio/mpeg" }];
    },
    transcribe: async () => {
      calls.push("transcribe");
      return { text: "Spoken words from the speech service.", source: "whisper" };
    },
    frames: async (_path, times) => {
      calls.push(`frames ${times.length}`);
      return times.map((atSec) => ({ atSec, data: new Uint8Array([0xff, 0xd8]) }));
    },
    step: async (step) => {
      steps.push(step);
    },
    ...overrides,
  };
  return { deps, steps, calls };
}

const limits = { maxDurationSec: 3600, maxDownloadBytes: 1e9, frames: 3 };

describe("runCapturePipeline", () => {
  it("reads a sales page, finds the embed, transcribes speech and takes keyframes", async () => {
    const { deps, steps, calls } = fakeDeps();
    const result = await runCapturePipeline(deps, { url: "https://offer.example.com/vsl", limits });
    expect(steps).toEqual(["page", "probe", "download", "audio", "transcribe", "frames"]);
    expect(calls).toEqual(["page https://offer.example.com/vsl", "probe https://fast.wistia.net/embed/iframe/abc123def", "download", "audio", "transcribe", "frames 3"]);
    expect(result).toMatchObject({ mediaUrl: "https://fast.wistia.net/embed/iframe/abc123def", platform: "wistia", transcript: "Spoken words from the speech service.", transcriptSource: "whisper", warnings: [] });
    expect(result.frames.map((frame) => frame.atSec)).toEqual([2, 598, 1195]);
    expect(result.page?.html).toContain("<h1>Watch</h1>");
  });

  it("uses captions when the platform has them and never calls the speech service", async () => {
    const { deps, steps, calls } = fakeDeps({ probe: async () => ({ title: "Talk", uploader: "Rival", durationSec: 300, thumbnailUrl: null, description: null, hasCaptions: true }) });
    const result = await runCapturePipeline(deps, { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", limits });
    expect(steps).toEqual(["probe", "captions", "download", "frames"]);
    expect(calls).not.toContain("transcribe");
    expect(result.transcriptSource).toBe("captions");
    expect(result.transcript).toContain("caption transcript");
  });

  it("sends captioned videos to Rev AI first, and falls back to the captions when it fails", async () => {
    const probe = async () => ({ title: "Talk", uploader: "Rival", durationSec: 300, thumbnailUrl: null, description: null, hasCaptions: true });
    const rev = fakeDeps({ probe, speechFirst: true, transcribe: async () => ({ text: "Rev AI words.", source: "revai" }) });
    const result = await runCapturePipeline(rev.deps, { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", limits });
    expect(rev.steps).toEqual(["probe", "download", "audio", "transcribe", "frames"]);
    expect(rev.calls).not.toContain("captions");
    expect(result).toMatchObject({ transcript: "Rev AI words.", transcriptSource: "revai" });

    const failing = fakeDeps({
      probe,
      speechFirst: true,
      transcribe: async () => {
        throw new Error("Rev AI returned 401");
      },
    });
    const fallback = await runCapturePipeline(failing.deps, { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", limits });
    expect(failing.steps).toEqual(["probe", "download", "audio", "transcribe", "captions", "frames"]);
    expect(fallback.transcriptSource).toBe("captions");
    expect(fallback.warnings[0]).toContain("Rev AI returned 401");

    const noDownload = fakeDeps({
      probe,
      speechFirst: true,
      download: async () => {
        throw new Error("HTTP 403");
      },
    });
    expect((await runCapturePipeline(noDownload.deps, { url: "https://youtu.be/dQw4w9WgXcQ", limits })).transcriptSource).toBe("captions");
  });

  it("finds a player in the page's own scripts when the HTML has none", async () => {
    const { deps, calls } = fakeDeps({
      fetchPage: async (url) => ({ finalUrl: url, html: '<h1>Watch</h1><script src="/static/vsl.js"></script>' }),
      fetchScript: async (url) => (url.endsWith("/static/vsl.js") ? 'player.init({ provider: "wistia" }); _wq.push({ id: "q9w8e7r6t5" });' : null),
    });
    const result = await runCapturePipeline(deps, { url: "https://pro.example.com/p/launch/", limits });
    expect(calls[0]).toBe("probe https://fast.wistia.net/embed/iframe/q9w8e7r6t5");
    expect(result.platform).toBe("wistia");
  });

  it("explains a page with no player when the downloader refuses it", async () => {
    const { deps } = fakeDeps({
      fetchPage: async (url) => ({ finalUrl: url, html: "<p>Loading…</p>" }),
      probe: async () => {
        throw new Error("Unsupported URL: https://pro.example.com/p/launch/");
      },
    });
    await expect(runCapturePipeline(deps, { url: "https://pro.example.com/p/launch/", limits })).rejects.toThrow(/No video player was found in the page or its scripts.*VidRipper extension/);
  });

  it("takes the video the Chrome extension found without reading the page", async () => {
    const { deps, steps, calls } = fakeDeps();
    const result = await runCapturePipeline(deps, { url: "https://pro.example.com/p/launch/", mediaUrl: "https://fast.wistia.com/medias/a1b2c3d4e5", limits });
    expect(steps[0]).toBe("probe");
    expect(calls[0]).toBe("probe https://fast.wistia.com/medias/a1b2c3d4e5");
    expect(result.page).toBeNull();
    expect(result.platform).toBe("wistia");
  });

  it("turns an embed the downloader cannot read into its stream before probing", async () => {
    const { deps, calls } = fakeDeps({ resolveMedia: async (url) => (url.includes("vidalytics") ? "https://fast.vidalytics.com/video/ACC/VID/1/2__FFMPEG/stream.m3u8" : null) });
    await runCapturePipeline(deps, { url: "https://pro.example.com/p/", mediaUrl: "https://fast.vidalytics.com/embeds/ACC/EMB/", limits });
    expect(calls[0]).toBe("probe https://fast.vidalytics.com/video/ACC/VID/1/2__FFMPEG/stream.m3u8");
  });

  it("refuses a video over the length limit before downloading", async () => {
    const { deps, calls } = fakeDeps({ probe: async () => ({ title: null, uploader: null, durationSec: 4000, thumbnailUrl: null, description: null, hasCaptions: false }) });
    await expect(runCapturePipeline(deps, { url: "https://vimeo.com/123456789", limits })).rejects.toBeInstanceOf(CaptureError);
    expect(calls).not.toContain("download");
  });

  it("finishes without a transcript (and says why) when there are no captions and no speech service", async () => {
    const { deps } = fakeDeps({ transcribe: null });
    const result = await runCapturePipeline(deps, { url: "https://vimeo.com/123456789", limits });
    expect(result.transcript).toBe("");
    expect(result.frames).toHaveLength(3);
    expect(result.warnings[0]).toContain("no speech-to-text service");
  });

  it("keeps the captions when the download fails, and fails when there is nothing", async () => {
    const download = async () => {
      throw new Error("HTTP 403");
    };
    const withCaptions = fakeDeps({ download, probe: async () => ({ title: null, uploader: null, durationSec: 60, thumbnailUrl: null, description: null, hasCaptions: true }) });
    const result = await runCapturePipeline(withCaptions.deps, { url: "https://youtu.be/dQw4w9WgXcQ", limits });
    expect(result.transcriptSource).toBe("captions");
    expect(result.frames).toEqual([]);
    expect(result.warnings[0]).toContain("no screenshots");
    const without = fakeDeps({ download });
    await expect(runCapturePipeline(without.deps, { url: "https://youtu.be/dQw4w9WgXcQ", limits })).rejects.toThrow("could not be downloaded: HTTP 403");
  });

  it("falls back to the page URL when the page has no player, and reports probe failures plainly", async () => {
    const { deps, calls } = fakeDeps({ fetchPage: async (url) => ({ finalUrl: url, html: "<p>text only</p>" }) });
    const result = await runCapturePipeline(deps, { url: "https://offer.example.com/vsl", limits });
    expect(calls[0]).toBe("probe https://offer.example.com/vsl");
    expect(result.warnings[0]).toContain("No video player was found");
    const failing = fakeDeps({
      probe: async () => {
        throw new Error("Unsupported URL");
      },
    });
    await expect(runCapturePipeline(failing.deps, { url: "https://offer.example.com/vsl", limits })).rejects.toThrow("No downloadable video was found: Unsupported URL");
  });

  it("builds the video extraction prompt from the transcript and page links", () => {
    const prompt = videoExtractionPrompt({
      brandContext: "Brand",
      competitorName: "Rival",
      title: "The Reset",
      uploader: null,
      url: "https://offer.example.com/vsl",
      durationSec: 1830,
      transcript: "Hello",
      links: [{ href: "https://offer.example.com/order", text: "Order", count: 1 }],
    });
    expect(prompt).toContain("Length: 31 minutes");
    expect(prompt).toContain('1. "Order" → https://offer.example.com/order');
    expect(prompt).toContain("Transcript:\nHello");
  });
});

// ── Digest ──────────────────────────────────────────────────────────────────

const summary: RadarSummary = {
  weekStart: "2026-11-09",
  weekEnd: "2026-11-15",
  totals: { emails: 14, classified: 12, promos: 3, newPromos: 2, competitors: 2 },
  competitors: [
    {
      key: "c:1",
      competitorId: "1",
      name: "Rival <Media>",
      emails: 9,
      types: { promo: 6 },
      promos: [
        { key: "a", headline: "The *Big* Reset", product: "Reset Report", offer: null, priceText: "$49/yr", experts: ["Jane"], landingUrl: "https://offer.rival.com/reset?a=1&b=2", angles: ["fear"], emailIds: ["m1"], sends: 3, firstSent: "2026-11-09", isNew: true },
        { key: "b", headline: "Old Faithful", product: null, offer: null, priceText: null, experts: [], landingUrl: null, angles: [], emailIds: ["m2"], sends: 1, firstSent: "2026-11-10", isNew: false },
      ],
    },
    {
      key: "c:2",
      competitorId: "2",
      name: "Other Pub",
      emails: 5,
      types: { promo: 1 },
      promos: [{ key: "c", headline: "Gold Rush", product: null, offer: null, priceText: null, experts: [], landingUrl: null, angles: [], emailIds: ["m3"], sends: 1, firstSent: "2026-11-12", isNew: true }],
    },
  ],
  angles: [{ angle: "fear", count: 3, competitors: ["Other Pub", "Rival <Media>"] }],
};

describe("buildDigest", () => {
  it("lists new promos first with stated prices, and escapes Slack and HTML", () => {
    const digest = buildDigest({
      brandName: "Gazette",
      summary,
      narrative: { overview: "Fear & urgency dominated.", themes: [], watch: ["Test a reset angle"] },
      radarUrl: "https://gazette.pubcommand.com/intel/radar?week=2026-11-09",
      videos: [{ title: "VSL", competitorName: "Rival <Media>", type: "promo", headline: "Reset VSL", url: "https://gazette.pubcommand.com/intel/videos/v1" }],
    });
    expect(digest.subject).toBe("Promo Radar for Gazette: Nov 9 – Nov 15, 2026");
    expect(digest.text.split("\n").filter((line) => line.startsWith("- ")).slice(0, 3)).toEqual([
      "- Rival <Media>: The *Big* Reset (new; 3 sends; price as stated: $49/yr; Jane) https://offer.rival.com/reset?a=1&b=2",
      "- Other Pub: Gold Rush (new)",
      "- Rival <Media>: Old Faithful",
    ]);
    expect(digest.text).toContain("Worth watching:\n- Test a reset angle");
    const slack = JSON.stringify(digest.slack.blocks);
    expect(slack).toContain("Rival &lt;Media&gt;");
    expect(slack).toContain("<https://offer.rival.com/reset?a=1&amp;b=2|offer.rival.com>");
    expect(slack).toContain("Fear &amp; urgency dominated.");
    expect(digest.html).toContain("Rival &lt;Media&gt;");
    expect(digest.html).not.toContain("<Media>");
    expect(digest.html).toContain("Reset VSL");
  });

  it("caps the promo list and counts the rest", () => {
    const digest = buildDigest({ brandName: "G", summary, narrative: null, radarUrl: "https://x.example.com", maxPromos: 1 });
    expect(digest.text).toContain("…and 2 more.");
    expect(digest.text).not.toContain("Worth watching");
  });

  it("only accepts Slack incoming webhook URLs and masks them", () => {
    expect(isSlackWebhookUrl("https://hooks.slack.com/services/T000/B000/XXXXXXXXXXXX")).toBe(true);
    expect(isSlackWebhookUrl("http://hooks.slack.com/services/T000/B000/XXXX")).toBe(false);
    expect(isSlackWebhookUrl("https://hooks.slack.com.evil.com/services/T000/B000/XXXXXXXX")).toBe(false);
    expect(isSlackWebhookUrl("https://169.254.169.254/services/T000/B000/XXXXXXXX")).toBe(false);
    expect(maskWebhook("https://hooks.slack.com/services/T000/B000/abcd1234")).toBe("https://hooks.slack.com/…1234");
    expect(parseDigestEmails("a@x.com, A@X.com; bad, b@y.org")).toEqual(["a@x.com", "b@y.org"]);
  });
});

// ── CSV ─────────────────────────────────────────────────────────────────────

describe("csv", () => {
  it("quotes, escapes and defuses formulas", () => {
    expect(csvCell('He said "hi", then left')).toBe('"He said ""hi"", then left"');
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe("\"'=HYPERLINK(\"\"http://x\"\")\"");
    expect(csvCell("+1 800")).toBe("'+1 800");
    expect(csvCell(["a", "b"])).toBe("a; b");
    expect(csvCell(null)).toBe("");
    expect(csvCell(new Date("2026-11-02T10:00:00Z"))).toBe("2026-11-02T10:00:00.000Z");
    expect(toCsv(["a", "b"], [[1, "x\ny"]])).toBe('﻿a,b\r\n1,"x\ny"\r\n');
  });

  it("exports an email row with its extraction", () => {
    const csv = emailExportCsv([
      {
        id: "m1",
        receivedAt: new Date("2026-11-02T10:00:00Z"),
        competitor: "Rival",
        list: "Morning Edge",
        fromName: "Jane",
        fromAddress: "jane@rival.com",
        subject: "Last chance",
        source: "gmail",
        placement: "PROMOTIONS",
        landingUrl: "https://offer.rival.com",
        landingTitle: "Order",
        extraction: {
          type: "promo",
          summary: "Sells a report.",
          headline: "Reset",
          bigIdea: null,
          hook: null,
          product: "Report",
          offer: null,
          priceText: "$49",
          discount: null,
          guarantee: null,
          experts: ["Jane", "Sam"],
          cta: "Order",
          urgency: { level: "high", tactics: ["deadline"], deadline: "Friday" },
          landingUrl: null,
          angles: ["fear"],
          topics: ["retirement"],
          takeaway: null,
        },
        link: "https://g.example.com/intel/emails/m1",
      },
    ]);
    const [header, row] = csv.replace("﻿", "").trim().split("\r\n");
    expect(header!.split(",").slice(0, 9)).toEqual(["received_at", "publisher", "list", "from_name", "from_address", "subject", "source", "placement", "type"]);
    expect(row).toContain("Jane; Sam");
    expect(row).toContain("https://offer.rival.com");
    expect(row).toContain("high,deadline,Friday");
  });
});

describe("video publisher, headline and promo text", () => {
  const publishers = [
    { id: "p1", name: "Paradigm Press", domains: ["paradigm-press.info", "paradigmpressgroup.com"], website: null },
    { id: "p2", name: "Paradigm Pro", domains: ["pro.paradigm-press.info"], website: null },
    { id: "p3", name: "Monument Traders Alliance", domains: [], website: "https://www.monumenttradersalliance.com" },
  ];

  it("matches the page host to an iSpy publisher, most specific first", () => {
    expect(matchVideoPublisher("https://pro.paradigm-press.info/p/bil_launch_1126/WBIL6B01/", publishers)).toBe("p2");
    expect(matchVideoPublisher("https://go.paradigm-press.info/x", publishers)).toBe("p1");
    expect(matchVideoPublisher("https://monumenttradersalliance.com/vsl", publishers)).toBe("p3");
    expect(matchVideoPublisher("https://www.youtube.com/watch?v=dQw4w9WgXcQ", publishers)).toBeNull();
    expect(matchVideoPublisher("https://elsewhere.com/", publishers)).toBeNull();
  });

  it("matches an email sender to an iSpy publisher by address, then the most specific domain", () => {
    const list = [
      { id: "oxford", domains: ["oxfordclub.com"], fromAddresses: [] },
      { id: "mta", domains: ["monumenttradersalliance.com", "mail.oxfordclub.com"], fromAddresses: ["bryan@tradeoftheday.com"] },
    ];
    expect(matchSenderPublisher("Bryan@TradeOfTheDay.com", list)).toEqual({ id: "mta", matchedBy: "address" });
    expect(matchSenderPublisher("news@mail.oxfordclub.com", list)).toEqual({ id: "mta", matchedBy: "domain" });
    expect(matchSenderPublisher("news@e.oxfordclub.com", list)).toEqual({ id: "oxford", matchedBy: "domain" });
    expect(matchSenderPublisher("x@unknown.example", list)).toBeNull();
  });

  it("labels a publication by its pub code", () => {
    expect(publicationLabel({ assignedPublicationCode: "WAR", assignedPublicationName: "The War Room" })).toBe("WAR");
    expect(publicationLabel({ assignedPublicationCode: null, assignedPublicationName: "The War Room" })).toBe("The War Room");
    expect(publicationLabel({})).toBeNull();
  });

  it("takes the page's text headline as the fallback", () => {
    expect(pageHeadline({ title: "Paradigm Press", headings: ["Video", "The $1 Trillion Shift Starts Monday"] })).toBe("The $1 Trillion Shift Starts Monday");
    expect(pageHeadline({ title: "Biden's Final Gamble", headings: [] })).toBe("Biden's Final Gamble");
    expect(pageHeadline(null)).toBeNull();
    expect(cleanHeadline('  "Why Gold\n  Hits $5,000"  ')).toBe("Why Gold Hits $5,000");
    expect(cleanHeadline("ok")).toBeNull();
  });

  it("puts the headline on top of the transcript", () => {
    expect(videoPromoText({ headline: "The Big Reset", transcript: " Hello there. " })).toBe("HEADLINE: The Big Reset\n\nHello there.");
    expect(videoPromoText({ headline: null, transcript: "Hello there." })).toBe("Hello there.");
  });

  it("exports videos with publisher, brand, publication and headline", () => {
    const csv = videoExportCsv([
      {
        id: "v1",
        createdAt: new Date("2026-11-02T10:00:00Z"),
        publisher: "Monument Traders Alliance",
        brand: "MTA",
        publication: "War Room",
        headline: "The Big Reset",
        title: "VSL",
        url: "https://monumenttradersalliance.com/vsl",
        platform: "wistia",
        durationSec: 600,
        status: "DONE",
        transcriptSource: "revai",
        transcriptChars: 5000,
        extraction: null,
        link: "https://app.example.com/ispy/videos/v1",
      },
    ]);
    const [header, row] = csv.replace(/^\uFEFF/, "").split("\r\n");
    expect(header!.split(",").slice(0, 6)).toEqual(["captured_at", "publisher", "brand", "publication", "headline", "title"]);
    expect(row).toContain("Monument Traders Alliance,MTA,War Room,The Big Reset,VSL");
  });
});

describe("VidRipper headline block, Vidalytics and the Chrome extension", () => {
  it("cleans the headline block and puts it on top of the transcript in VidRipper's order", () => {
    const block = cleanHeadlineBlock({ eyebrow: " FORMER CIA ADVISOR RELEASES: ", headline: '"THE AI BLACK PAPER"', subhead: "WARNS THE AI BUBBLE IS SET TO POP", subhead2: null, extra: "x" });
    expect(block).toEqual({ eyebrow: "FORMER CIA ADVISOR RELEASES:", headline: "THE AI BLACK PAPER", subhead: "WARNS THE AI BUBBLE IS SET TO POP", subhead2: null });
    expect(hasHeadline(block)).toBe(true);
    expect(hasHeadline(cleanHeadlineBlock({ eyebrow: "", headline: null }))).toBe(false);
    expect(videoPromoText({ ...block, transcript: "Hello." })).toBe("EYEBROW: FORMER CIA ADVISOR RELEASES:\nHEADLINE: THE AI BLACK PAPER\nSUBHEAD: WARNS THE AI BUBBLE IS SET TO POP\n\nHello.");
  });

  it("finds the main Vidalytics stream (the longest video) in its loader", () => {
    expect(vidalyticsEmbed("https://fast.vidalytics.com/embeds/AbC123/XyZ789/")).toEqual({ account: "AbC123", embed: "XyZ789" });
    const loader = String.raw`var a={"videos":[{"src":"https:\/\/fast.vidalytics.com\/video\/AbC123\/intro01\/1\/2__FFMPEG\/stream.m3u8","duration":12.5},{"src":"https:\/\/fast.vidalytics.com\/video\/AbC123\/vsl0042\/3\/4__FFMPEG\/stream.m3u8","duration":2710.2}]}`;
    expect(vidalyticsStreamFromLoader(loader, "AbC123")).toBe("https://fast.vidalytics.com/video/AbC123/vsl0042/3/4__FFMPEG/stream.m3u8");
    expect(vidalyticsStreamFromLoader("nothing here", "AbC123")).toBeNull();
  });

  it("checks what the extension posts", () => {
    const shot = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0x00]).toString("base64")}`;
    const parsed = parseExtensionCapture({ pageUrl: "https://pro.paradigm-press.info/p/bil_launch_1126/EBIL6BAB/", mediaUrl: "https://fast.wistia.com/medias/a1b2c3d4e5", title: " Launch ", heroText: "THE BIG ONE\nWatch now", screenshot: shot });
    expect(parsed.ok && parsed.value).toMatchObject({ mediaUrl: "https://fast.wistia.com/medias/a1b2c3d4e5", title: "Launch", heroText: "THE BIG ONE\nWatch now" });
    expect(parsed.ok && parsed.value.screenshot?.byteLength).toBe(4);
    const same = parseExtensionCapture({ pageUrl: "https://a.example.com/x", mediaUrl: "https://a.example.com/x" });
    expect(same.ok && same.value.mediaUrl).toBeNull();
    expect(parseExtensionCapture({ pageUrl: "javascript:alert(1)" }).ok).toBe(false);
    expect(parseExtensionCapture(null).ok).toBe(false);
  });
});

describe("promo name and creative code", () => {
  it("keeps a creative code as typed, tidied, and refuses anything that is not a code", () => {
    expect(cleanCreativeCode(" WBIL6B01 ")).toBe("WBIL6B01");
    expect(cleanCreativeCode("EBIL6BAB , WBIL6B01")).toBe("EBIL6BAB,WBIL6B01");
    expect(cleanCreativeCode("")).toBeNull();
    expect(cleanCreativeCode("<script>")).toBeNull();
    expect(cleanCreativeCode(42)).toBeNull();
  });

  it("names a promo by what people called it, else its headline, else the video title", () => {
    expect(videoPromoName({ promoName: "Project AI Clone", headline: "THE AI BLACK PAPER", title: "VSL" })).toBe("Project AI Clone");
    expect(videoPromoName({ promoName: " ", headline: "THE AI BLACK PAPER", title: "VSL" })).toBe("THE AI BLACK PAPER");
    expect(videoPromoName({ title: "VSL" })).toBe("VSL");
    expect(videoPromoName({})).toBeNull();
  });

  it("takes the creative code the extension sends", () => {
    const parsed = parseExtensionCapture({ pageUrl: "https://pro.paradigm-press.info/p/x/", creativeCode: " WBIL6B01 " });
    expect(parsed.ok && parsed.value.creativeCode).toBe("WBIL6B01");
  });
});

describe("typed pub codes", () => {
  it("upper-cases a pub code and refuses anything else", () => {
    expect(cleanPubCode(" war ")).toBe("WAR");
    expect(cleanPubCode("XAI-2")).toBe("XAI-2");
    expect(cleanPubCode("The War Room")).toBeNull();
    expect(cleanPubCode("")).toBeNull();
  });
});

describe("HTML transcript pages and Non-Agora promos from the extension", () => {
  const copy = "The AI Wealth Transfer Has Begun. ".repeat(20);
  const piece = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString("base64")}`;

  it("takes a transcript page's copy and full-page pieces", () => {
    const parsed = parseExtensionCapture({ pageUrl: "https://weissratingsplus.com/RPL/is-2512/v2/x", kind: "page", copy, pageShots: [{ data: piece, width: 1200, height: 3200 }, { data: "data:image/png;base64,AAAA", width: 1, height: 1 }] });
    expect(parsed.ok && parsed.value.kind).toBe("page");
    expect(parsed.ok && parsed.value.copy?.startsWith("The AI Wealth")).toBe(true);
    expect(parsed.ok && parsed.value.pageShots.map((shot) => [shot.width, shot.height])).toEqual([[1200, 3200]]);
  });

  it("refuses a transcript page with no copy", () => {
    expect(parseExtensionCapture({ pageUrl: "https://a.example.com/p", kind: "page", copy: "too short" })).toMatchObject({ ok: false });
  });

  it("drops the creative code of a Non-Agora promo and keeps its name", () => {
    const parsed = parseExtensionCapture({ pageUrl: "https://a.example.com/p", nonAgora: true, creativeCode: "WBIL6B01", promoName: "  AI   Wealth Transfer " });
    expect(parsed.ok && parsed.value).toMatchObject({ nonAgora: true, creativeCode: null, promoName: "AI Wealth Transfer", kind: "video" });
  });
});

describe("speaker labels", () => {
  it("labels two voices, joins a speaker's paragraphs and numbers each part's speakers apart", () => {
    const part1 = "Speaker 0    00:00:01    Welcome, I'm Doug Hill.\nSpeaker 1    00:00:09    Thanks, Doug.\nSpeaker 1    00:00:15    SpaceX is going public.";
    const part2 = "Speaker 0    00:00:02    Back again.";
    expect(labelRevTranscript([part1, part2])).toBe("Speaker 1: Welcome, I'm Doug Hill.\n\nSpeaker 2: Thanks, Doug. SpaceX is going public.\n\nSpeaker 3: Back again.");
  });

  it("leaves one voice unlabelled, also across 20-minute parts", () => {
    expect(labelRevTranscript(["Speaker 0    00:00:01    Hello.\nSpeaker 0    00:01:00    Buy now."])).toBe("Hello.\n\nBuy now.");
    expect(labelRevTranscript(["Speaker 0    00:00:01    Part one.", "Speaker 0    1:02:03    Part two."])).toBe("Part one.\n\nPart two.");
  });

  it("names the labels the AI named, keeps the rest and refuses anything that is not a name", () => {
    const text = "Speaker 1: Welcome.\n\nSpeaker 2: Thanks.\n\nSpeaker 3: I love it.\n\nSpeaker 1: Back to you.";
    expect(speakerLabels(text)).toEqual(["Speaker 1", "Speaker 2", "Speaker 3"]);
    const named = nameSpeakers(text, [
      { label: "Speaker 1", name: "Doug Hill" },
      { label: "Speaker 2", name: "James Altucher" },
      { label: "Speaker 3", name: "<b>x</b>" },
      { label: "Speaker 4", name: "HEADLINE" },
    ]);
    expect(named).toBe("Doug Hill: Welcome.\n\nJames Altucher: Thanks.\n\nSpeaker 3: I love it.\n\nDoug Hill: Back to you.");
    expect(speakerSamples(text, 30)).toEqual([
      { label: "Speaker 1", sample: "Welcome. … Back to you." },
      { label: "Speaker 2", sample: "Thanks." },
      { label: "Speaker 3", sample: "I love it." },
    ]);
  });
});
