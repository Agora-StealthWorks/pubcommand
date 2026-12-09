import { describe, expect, it } from "vitest";
import {
  THEME_FIELDS,
  THEME_PRESETS,
  themePreviewBody,
  themePreviewUrl,
  themeUsage,
  toBase64Url,
  embedProvider,
  fillJoinHours,
  formatDuration,
  formatScript,
  parseChannelForm,
  parseDuration,
  parseHostPost,
  parseScript,
  percent,
  shareOf,
  sniffRoomFile,
  parseTopBar, topBarApiBody, topBarOf, topBarModeOf, TOP_BAR_MODE_API, parseChatRules, chatRulesOf, chatRulesPartOf, chatRulesAudit, cleanDomain,
  eventChatsOf, parseEventChats, eventChatsApiBody, eventChatButtons, MODE_HAS_EVENT_CHATS, ROOM_MODES, parseBotForm, parseChannelBots,
  ctaGroups, ctaLookOf, folderFilter, parseCtaStyle, parseFolderForm, withOpacity,
  parseBeforeShow, parseClock, parseCountdownLook, parseEvergreenPlan, parseRecording, parseOffAir, parseResources, sidebarLabel,
  ctaOnAir, roomModeNow, parseEntryForm, entryApiBody, modeVideoGap, MODE_PLAYS, entryLayoutOf, entryFieldDefault, roomLinks, SHORT_CODE, normalizeColor, parseCtaForm, parseRoomForm, parseStreamForm, parseThemeForm, roomUrl, roomsAt, roomSlugProblem, roomUpdateValues, slugify, themeApiBody, themeFromBranding } from "./rooms";

function form(values: Record<string, string | string[]>) {
  return {
    get: (key: string) => {
      const v = values[key];
      return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
    },
    getAll: (key: string) => {
      const v = values[key];
      return v === undefined ? [] : Array.isArray(v) ? v : [v];
    },
  };
}

const toIso = (local: string) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local) ? `${local}:00.000Z` : null);
const allowed = { streamIds: ["s1", "s2"], paidPublicationIds: ["p-paid"], freePublicationIds: ["p-free"] };

describe("theme from the brand's branding", () => {
  it("falls back to the Webinar Rooms defaults when nothing is set", () => {
    const theme = themeFromBranding({ brand: null });
    for (const f of THEME_FIELDS) expect(theme[f.key]).toBe(f.fallback);
  });
  it("uses a dark brand color as the stage and fills fonts, footer and logos", () => {
    const theme = themeFromBranding({
      brand: { primaryColor: "#0A2240", accentColor: "#f5a623", headingFont: "Playfair Display, serif", bodyFont: "'Inter'", footerText: " Past results… ", backgroundColor: "#fafafa", textColor: "#111111" },
      logos: { dark: "https://acme.example.com/p/rooms-logo/b/dark", light: "https://acme.example.com/p/rooms-logo/b/light" },
    });
    expect(theme.colorPrimary).toBe("#0a2240");
    expect(theme.colorDeep).not.toBe("#0a2240");
    expect(theme.colorAccent).toBe("#f5a623");
    expect(theme.colorSurface).toBe("#fafafa");
    expect(theme.colorInk).toBe("#111111");
    expect(theme.fontDisplay).toBe("Playfair Display");
    expect(theme.fontBody).toBe("Inter");
    expect(theme.disclosure).toBe("Past results…");
    expect(theme.logoUrl).toMatch(/\/dark$/);
    expect(theme.logoLightUrl).toMatch(/\/light$/);
  });
  it("turns a light brand color into the accent and uses the organization color when the brand has none", () => {
    expect(themeFromBranding({ brand: { primaryColor: "#ffd400" } }).colorAccent).toBe("#ffd400");
    expect(themeFromBranding({ brand: null, orgPrimaryColor: "#1f2a44" }).colorPrimary).toBe("#1f2a44");
  });
});

describe("theme form", () => {
  const full = Object.fromEntries(THEME_FIELDS.map((f) => [f.key, f.fallback]));
  it("accepts every field and sends empty logos as null", () => {
    const parsed = parseThemeForm(form({ ...full, name: "Outlook look", colorAccent: "#ABC", logoUrl: "https://cdn.example.com/logo.svg" }));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.values.colorAccent).toBe("#aabbcc");
    expect(themeApiBody(parsed.values)).toMatchObject({ logoUrl: "https://cdn.example.com/logo.svg", logoLightUrl: null, iconUrl: null });
  });
  it("rejects bad colors, fonts and http logos", () => {
    expect(parseThemeForm(form({ ...full, name: "x", colorLive: "red" })).ok).toBe(false);
    expect(parseThemeForm(form({ ...full, name: "x", fontBody: "Inter<script>" })).ok).toBe(false);
    expect(parseThemeForm(form({ ...full, name: "x", logoUrl: "http://x.com/a.png" })).ok).toBe(false);
    expect(parseThemeForm(form({ ...full, name: "" })).ok).toBe(false);
  });
  it("logo size is a whole number of pixels from 24 to 160, sent to the API as a number", () => {
    const parsed = parseThemeForm(form({ ...full, name: "x", logoHeight: "96" }));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(themeApiBody(parsed.values).logoHeight).toBe(96);
    for (const bad of ["23", "161", "40.5", "", "big", "-30"]) expect(parseThemeForm(form({ ...full, name: "x", logoHeight: bad })).ok).toBe(false);
    expect(parseThemeForm(form({ ...full, name: "x", logoHeight: "24" })).ok).toBe(true);
    expect(parseThemeForm(form({ ...full, name: "x", logoHeight: "160" })).ok).toBe(true);
  });
  it("resetting to the brand's branding puts the logo size back to 56 px", () => {
    const theme = themeFromBranding({ brand: { primaryColor: "#1f2a44" }, logos: { dark: "https://x.example/logo.svg" } });
    expect(theme.logoHeight).toBe("56");
    expect(themeApiBody(theme).logoHeight).toBe(56);
  });
});

describe("theme background picture", () => {
  const full = Object.fromEntries(THEME_FIELDS.map((f) => [f.key, f.fallback]));
  it("defaults to no picture, 70% colour over it, kept still", () => {
    const body = themeApiBody(themeFromBranding({ brand: null }));
    expect(body).toMatchObject({ backgroundImageUrl: null, backgroundOverlay: 70, backgroundFixed: true });
  });
  it("takes an https link, an overlay from 0 to 95 and the still switch", () => {
    const parsed = parseThemeForm(form({ ...full, name: "x", backgroundImageUrl: "https://cdn.example.com/bg.jpg", backgroundOverlay: "40", backgroundFixed: "" }));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(themeApiBody(parsed.values)).toMatchObject({ backgroundImageUrl: "https://cdn.example.com/bg.jpg", backgroundOverlay: 40, backgroundFixed: false });
    const on = parseThemeForm(form({ ...full, name: "x", backgroundFixed: "on" }));
    expect(on.ok && themeApiBody(on.values).backgroundFixed).toBe(true);
  });
  it("an empty picture is sent as null (that clears it)", () => {
    const parsed = parseThemeForm(form({ ...full, name: "x", backgroundImageUrl: "" }));
    expect(parsed.ok && themeApiBody(parsed.values).backgroundImageUrl).toBe(null);
  });
  it("refuses http links and overlays out of range", () => {
    expect(parseThemeForm(form({ ...full, name: "x", backgroundImageUrl: "http://x.com/a.jpg" })).ok).toBe(false);
    for (const bad of ["96", "-1", "50.5", "", "lots"]) expect(parseThemeForm(form({ ...full, name: "x", backgroundOverlay: bad })).ok).toBe(false);
    expect(parseThemeForm(form({ ...full, name: "x", backgroundOverlay: "0" })).ok).toBe(true);
    expect(parseThemeForm(form({ ...full, name: "x", backgroundOverlay: "95" })).ok).toBe(true);
  });
});

describe("theme presets", () => {
  it("each preset sets every colour field to a valid colour", () => {
    const colours = THEME_FIELDS.filter((f) => f.kind === "color").map((f) => f.key).sort();
    expect(THEME_PRESETS.map((p) => p.label)).toEqual(["Navy and gold", "Light", "Dark"]);
    for (const preset of THEME_PRESETS) {
      expect(Object.keys(preset.colors).sort()).toEqual(colours);
      for (const v of Object.values(preset.colors)) expect(normalizeColor(v)).toBe(v);
    }
  });
  it("every editor section has fields and only colours are advanced", () => {
    for (const group of ["logo", "colours", "background", "fonts", "disclosure"]) expect(THEME_FIELDS.some((f) => f.group === group)).toBe(true);
    expect(THEME_FIELDS.filter((f) => f.advanced).every((f) => f.kind === "color")).toBe(true);
  });
});

describe("theme live preview", () => {
  it("sends only valid unsaved values, so one half-typed field never blanks the preview", () => {
    const body = themePreviewBody(
      form({ name: "Gold", colorPrimary: "#ABC", colorAccent: "#12", fontBody: "Inter<", logoHeight: "300", backgroundOverlay: "55", backgroundFixedShown: "1", disclosure: "Hi" }),
    );
    expect(body).toEqual({ name: "Gold", colorPrimary: "#aabbcc", backgroundOverlay: 55, backgroundFixed: false, disclosure: "Hi" });
  });
  it("removed or emptied images become null; uploads not yet saved are left out", () => {
    expect(themePreviewBody(form({ logoUrlRemove: "on", backgroundImageUrl: "" }))).toMatchObject({ logoUrl: null, backgroundImageUrl: null });
    expect(themePreviewBody(form({ backgroundImageUrl: "https://x.example/bg.png" })).backgroundImageUrl).toBe("https://x.example/bg.png");
    expect("backgroundImageUrl" in themePreviewBody(form({ backgroundImageUrl: "http://x" }))).toBe(false);
    expect("logoUrl" in themePreviewBody(form({}))).toBe(false);
  });
  it("builds the preview link with base64url JSON", () => {
    expect(toBase64Url("é?>")).not.toMatch(/[+/=]/);
    const url = themePreviewUrl("https://watch.example.org/", "th1", { colorPrimary: "#000000" });
    const t = new URL(url).searchParams.get("t")!;
    expect(url.startsWith("https://watch.example.org/live/preview/theme?id=th1&t=")).toBe(true);
    expect(JSON.parse(Buffer.from(t, "base64url").toString("utf8"))).toEqual({ colorPrimary: "#000000" });
    expect(themePreviewUrl("https://w.example", "th1", {})).toBe("https://w.example/live/preview/theme?id=th1");
  });
  it("counts the rooms using each theme", () => {
    const usage = themeUsage([{ themeId: "a" }, { themeId: "a" }, { themeId: "b" }, { themeId: null }]);
    expect(usage.get("a")).toBe(2);
    expect(usage.get("b")).toBe(1);
    expect(usage.get("c")).toBeUndefined();
  });
});

describe("room form", () => {
  const base = { title: "2027 Outlook", slug: "", sidebar: "QA", gate: "MEMBERS" };
  it("slugs the title; the start time (Before the show) and who gets in (Entry) are saved elsewhere", () => {
    const parsed = parseRoomForm(form({ ...base, streamId: "s2", accessPublicationIds: ["p-paid"], startsAt: "2027-01-05T14:00" }), allowed);
    expect(parsed).toMatchObject({ ok: true, values: { slug: "2027-outlook", streamId: "s2", questionsEnabled: false } });
    expect(parsed.ok && ("startsAt" in parsed.values || "gate" in parsed.values || "accessPublicationIds" in parsed.values)).toBe(false);
  });
  it("refuses another brand's stream and an unknown sidebar", () => {
    expect(parseRoomForm(form({ ...base, streamId: "other" }), allowed)).toMatchObject({ ok: false });
    expect(parseRoomForm(form({ ...base, sidebar: "BOTH" }), allowed)).toMatchObject({ ok: false });
  });
  it("lets a room keep a reserved link name it already has, but never take one", () => {
    // A production room is called "live": saving its settings must not fail.
    const kept = parseRoomForm(form({ ...base, slug: "live", streamId: "s2" }), { ...allowed, currentSlug: "live" });
    expect(kept).toMatchObject({ ok: true, values: { slug: "live" } });
    expect(kept.ok && roomUpdateValues(kept.values, "live")).not.toHaveProperty("slug");
    expect(parseRoomForm(form({ ...base, slug: "live", streamId: "s2" }), allowed)).toMatchObject({ ok: false, error: expect.stringContaining("taken by a page of its own") });
    expect(parseRoomForm(form({ ...base, slug: "staff", streamId: "s2" }), { ...allowed, currentSlug: "live" })).toMatchObject({ ok: false });
    const renamed = parseRoomForm(form({ ...base, slug: "new-name", streamId: "s2" }), { ...allowed, currentSlug: "live" });
    expect(renamed.ok && roomUpdateValues(renamed.values, "live")).toMatchObject({ slug: "new-name" });
  });
  it("slugify keeps only safe characters", () => {
    expect(slugify("  Hello, World! Ünïcode  ")).toBe("hello-world-unicode");
  });
});

describe("stream form", () => {
  it("accepts IVS addresses and refuses anything else", () => {
    const ok = parseStreamForm(
      form({ name: "Main", publicationRef: "p-paid", playbackUrl: "https://abc.us-east-1.playback.live-video.net/x.m3u8", ingestServer: "rtmps://abc.global-contribute.live-video.net:443/app/", ivsChannelArn: "arn:aws:ivs:us-east-1:123456789012:channel/AbC" }),
      ["p-paid"],
    );
    expect(ok).toMatchObject({ ok: true, values: { chatRoomArn: null, publicationRef: "p-paid" } });
    expect(parseStreamForm(form({ name: "Main", publicationRef: "elsewhere" }), ["p-paid"]).ok).toBe(false);
    expect(parseStreamForm(form({ name: "Main", ingestServer: "rtmp://insecure" }), []).ok).toBe(false);
    expect(parseStreamForm(form({ name: "Main", chatRoomArn: "not-an-arn" }), []).ok).toBe(false);
  });
});

describe("call-to-action form", () => {
  it("needs the trigger's own setting and drops the others", () => {
    expect(parseCtaForm(form({ kind: "BANNER", name: "Half off", trigger: "AT_MINUTE" }), toIso).ok).toBe(false);
    expect(parseCtaForm(form({ kind: "POPUP", name: "Clock", trigger: "AT_TIME" }), toIso).ok).toBe(false);
    expect(parseCtaForm(form({ kind: "BANNER", name: "Half off", trigger: "AT_MINUTE", triggerMinute: "45", triggerAt: "2027-01-05T15:00" }), toIso)).toMatchObject({
      ok: true,
      values: { triggerMinute: 45, triggerAt: null },
    });
    expect(parseCtaForm(form({ kind: "BANNER", name: "x", buttonUrl: "javascript:alert(1)" }), toIso).ok).toBe(false);
    expect(parseCtaForm(form({ kind: "NOPE", name: "x" }), toIso).ok).toBe(false);
  });
  it("on air: manual ones when showing, timed ones unless switched off", () => {
    expect(ctaOnAir({ trigger: "MANUAL", showing: true, hidden: false })).toBe(true);
    expect(ctaOnAir({ trigger: "MANUAL", showing: false, hidden: false })).toBe(false);
    expect(ctaOnAir({ trigger: "AT_MINUTE", showing: false, hidden: true })).toBe(false);
  });
});

describe("room mode now", () => {
  it("counts a finished countdown as the new mode", () => {
    const now = Date.parse("2027-01-05T15:00:00Z");
    expect(roomModeNow({ mode: "LIVE_CHAT", pendingMode: "LIVE_ONLY", transitionAt: "2027-01-05T14:59:57Z" }, now)).toEqual({ mode: "LIVE_ONLY", switchingTo: null });
    expect(roomModeNow({ mode: "LIVE_CHAT", pendingMode: "LIVE_ONLY", transitionAt: "2027-01-05T15:00:02Z" }, now)).toEqual({ mode: "LIVE_CHAT", switchingTo: "LIVE_ONLY" });
    expect(roomModeNow({ mode: "LIVE_CHAT", pendingMode: null, transitionAt: null }, now)).toEqual({ mode: "LIVE_CHAT", switchingTo: null });
  });
});

describe("helpers", () => {
  it("formats links, colors and watch time", () => {
    expect(roomUrl("https://watch.example.org/", "outlook-2027")).toBe("https://watch.example.org/live/outlook-2027");
    expect(normalizeColor("FFF")).toBe("#ffffff");
    expect(normalizeColor("nope")).toBeNull();
  });
  it("puts every Rooms path under /live once", () => {
    expect(roomsAt("https://validea.pubcommand.com", "/s/ol")).toBe("https://validea.pubcommand.com/live/s/ol");
    expect(roomsAt("https://validea.pubcommand.com/", "/live/api/me/avatar")).toBe("https://validea.pubcommand.com/live/api/me/avatar");
    expect(roomsAt("https://validea.pubcommand.com", "/")).toBe("https://validea.pubcommand.com/live");
    expect(roomsAt("https://x.com", "/livestream")).toBe("https://x.com/live/livestream");
    expect(roomUrl("https://validea.pubcommand.com", "free-room")).toBe("https://validea.pubcommand.com/live/free-room");
  });
  it("refuses link names Webinar Rooms keeps for its own pages", () => {
    for (const slug of ["account", "admin", "api", "j", "p", "r", "s", "staff", "preview", "brand", "ivs", "live"]) {
      expect(roomSlugProblem(slug)).toMatch(/That address is taken by a page of its own/);
    }
    expect(roomSlugProblem("live-show")).toBeNull();
    expect(roomSlugProblem("x")).toBe("The link name needs at least two letters or numbers.");
    expect(roomSlugProblem("x", "The address needs at least two letters or numbers.")).toBe("The address needs at least two letters or numbers.");
    const parsed = parseRoomForm(form({ title: "Staff", slug: "staff", sidebar: "CHAT" }), { streamIds: [] });
    expect(parsed.ok).toBe(false);
  });
});

describe("room video, evergreen and entry screen", () => {
  const base = { title: "Briefing", slug: "briefing", sidebar: "CHAT", gate: "OPEN" };
  it("keeps the defaults when the new fields are left alone", () => {
    expect(parseRoomForm(form(base), allowed)).toMatchObject({
      ok: true,
      values: { videoSource: "IVS", embedUrl: null, videoWidth: 960 },
    });
  });
  it("takes a YouTube, Vimeo or Wistia link only, and needs one for EMBED", () => {
    const ok = parseRoomForm(form({ ...base, videoSource: "EMBED", embedUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", videoWidth: "1280" }), allowed);
    expect(ok).toMatchObject({ ok: true, values: { videoSource: "EMBED", embedUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", videoWidth: 1280 } });
    expect(parseRoomForm(form({ ...base, videoSource: "EMBED" }), allowed).ok).toBe(false);
    expect(parseRoomForm(form({ ...base, videoSource: "EMBED", embedUrl: "https://evil.example.com/v" }), allowed).ok).toBe(false);
    expect(parseRoomForm(form({ ...base, videoSource: "FILE" }), allowed).ok).toBe(false);
    for (const w of ["479", "1921", "800.5"]) expect(parseRoomForm(form({ ...base, videoWidth: w }), allowed).ok).toBe(false);
  });
  it("entry card wording is saved on the Entry tab", () => {
    expect(parseEntryForm(form({ gate: "SIGNUP", layout: "overlay", gateHeadline: "Join us", gateText: "Free briefing", gateButton: "Let me in" }), { paidPublicationIds: [], freePublicationIds: [] }, { heroUrl: null, hostPhotoUrl: null })).toMatchObject({
      ok: true,
      values: { gateStyle: "OVERLAY", gateHeadline: "Join us", gateText: "Free briefing", gateButton: "Let me in" },
    });
    expect(parseEntryForm(form({ gate: "SIGNUP", layout: "modal" }), { paidPublicationIds: [], freePublicationIds: [] }, { heroUrl: null, hostPhotoUrl: null }).ok).toBe(false);
  });
  it("embed hosts and durations", () => {
    expect(embedProvider("https://youtu.be/abcd1234")).toBe("youtube");
    expect(embedProvider("https://vimeo.com/123456")).toBe("vimeo");
    expect(embedProvider("https://acme.wistia.com/medias/abc123")).toBe("wistia");
    expect(embedProvider("http://youtube.com/watch?v=x")).toBeNull();
    expect(embedProvider("https://notyoutube.com/x")).toBeNull();
    expect(embedProvider("https://youtube.com/")).toBeNull();
    expect(embedProvider("https://vimeo.com/about")).toBeNull();
    expect(parseDuration("45")).toBe(2700);
    expect(parseDuration("45:10")).toBe(2710);
    expect(parseDuration("")).toBeNull();
    expect(parseDuration("1:75:00")).toBeNaN();
    expect(parseDuration("75:00")).toBe(4500);
    expect(formatDuration(3750)).toBe("1:02:30");
    expect(formatDuration(65)).toBe("1:05");
    expect(formatDuration(null)).toBe("");
  });
});

describe("call-to-action colors", () => {
  const base = { kind: "BANNER", name: "Offer" };
  it("reads the kind's colors, drops the ones it doesn't have, refuses non-colors", () => {
    expect(parseCtaForm(form({ ...base, colorBg: "#ABC", colorText: "#ffffff", colorButton: "#00ff00", colorButtonText: "#000000" }), toIso)).toMatchObject({
      ok: true,
      values: { colorBg: "#aabbcc", colorText: "#ffffff", colorButton: "#00ff00", colorButtonText: "#000000" },
    });
    // A pinned note's link color is colorButton; it has no button text color. A highlight has neither.
    expect(parseCtaForm(form({ kind: "PINNED", name: "Note", colorButton: "#00ff00", colorButtonText: "#000000" }), toIso)).toMatchObject({ ok: true, values: { colorButton: "#00ff00", colorButtonText: null } });
    expect(parseCtaForm(form({ kind: "HIGHLIGHT", name: "Hi", colorButton: "#00ff00" }), toIso)).toMatchObject({ ok: true, values: { colorButton: null } });
    expect(parseCtaForm(form({ ...base, colorText: "red" }), toIso).ok).toBe(false);
  });
});

describe("chat", () => {
  it("channel form", () => {
    expect(parseChannelForm(form({ name: "Trade ideas", staffOnly: "on", sortOrder: "2" }))).toEqual({ ok: true, values: { name: "Trade ideas", staffOnly: true, sortOrder: 2 } });
    expect(parseChannelForm(form({ name: "General" }))).toEqual({ ok: true, values: { name: "General", staffOnly: false, sortOrder: 0 } });
    expect(parseChannelForm(form({ name: "" })).ok).toBe(false);
    expect(parseChannelForm(form({ name: "x", sortOrder: "1.5" })).ok).toBe(false);
  });
  it("host posts only into this room's channels", () => {
    expect(parseHostPost(form({ channelId: "c1", body: "Welcome!" }), ["c1"])).toEqual({ ok: true, values: { channelId: "c1", body: "Welcome!", name: "Host" } });
    expect(parseHostPost(form({ channelId: "other", body: "Hi" }), ["c1"]).ok).toBe(false);
    expect(parseHostPost(form({ channelId: "c1", body: "  " }), ["c1"]).ok).toBe(false);
  });
  it("script: lines or pasted CSV, sorted by time, header skipped, commas kept in the message", () => {
    const parsed = parseScript('time,name,message\n2:05, Host, Welcome, everyone\n\n30\tDana\tHi from Ohio\n"1:00:00","Sam","""Great"" call"');
    expect(parsed).toEqual({
      ok: true,
      values: [
        { atSecond: 30, name: "Dana", body: "Hi from Ohio" },
        { atSecond: 125, name: "Host", body: "Welcome, everyone" },
        { atSecond: 3600, name: "Sam", body: '"Great" call' },
      ],
    });
    if (parsed.ok) expect(parseScript(formatScript(parsed.values))).toEqual(parsed);
    expect(parseScript("")).toEqual({ ok: true, values: [] });
    // Unquoted text keeps its quotes; a fully quoted message survives a save and reload.
    expect(parseScript('5, Dana, I said ""hi""')).toMatchObject({ ok: true, values: [{ body: 'I said ""hi""' }] });
    const quoted = [{ atSecond: 5, name: "Dana", body: '"Wow"' }];
    expect(parseScript(formatScript(quoted))).toEqual({ ok: true, values: quoted });
    expect(parseScript("soon, Dana, hi").ok).toBe(false);
    expect(parseScript("1:00, , hi").ok).toBe(false);
    expect(parseScript("1:00 Dana hi").ok).toBe(false);
  });
});

describe("uploads", () => {
  const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)]);
  it("knows a file by its first bytes, never its name", () => {
    expect(sniffRoomFile(bytes(0x89, 0x50, 0x4e, 0x47))).toBe("png");
    expect(sniffRoomFile(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("jpg");
    expect(sniffRoomFile(bytes(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50))).toBe("webp");
    expect(sniffRoomFile(bytes(0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d))).toBe("mp4");
    // QuickTime ("qt  ") and M4A audio are not MP4 video.
    expect(sniffRoomFile(bytes(0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x71, 0x74, 0x20, 0x20))).toBeNull();
    expect(sniffRoomFile(bytes(0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20))).toBeNull();
    expect(sniffRoomFile(new TextEncoder().encode('<!-- logo --><!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe("svg");
    expect(sniffRoomFile(new TextEncoder().encode('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe("svg");
    expect(sniffRoomFile(new TextEncoder().encode("<html><script>alert(1)</script>"))).toBeNull();
    expect(sniffRoomFile(bytes(0x50, 0x4b, 0x03, 0x04))).toBeNull();
  });
});

describe("stats", () => {
  it("percentages and the 48 join hours", () => {
    expect(percent(0.1234)).toBe("12.3%");
    expect(percent(0)).toBe("0%");
    expect(shareOf(1, 0)).toBe("0%");
    expect(shareOf(1, 4)).toBe("25%");
    const now = Date.parse("2026-12-08T10:30:00Z");
    const hours = fillJoinHours([{ hour: "2026-12-08T09:00:00.000Z", joins: 7 }], now);
    expect(hours).toHaveLength(48);
    expect(hours.at(-1)).toEqual({ hour: "2026-12-08T10:00:00.000Z", joins: 0 });
    expect(hours.at(-2)).toEqual({ hour: "2026-12-08T09:00:00.000Z", joins: 7 });
  });
});

describe("call-to-action look", () => {
  it("a blank Button takes the defaults, box off unless ticked", () => {
    const parsed = parseCtaForm(form({ kind: "BUTTON", name: "Offer" }), toIso);
    expect(parsed).toMatchObject({
      ok: true,
      values: {
        kind: "BUTTON",
        folderId: null,
        style: { box: { show: false, opacity: 100, borderStyle: "none" }, button: { fontSize: 18, radius: 8, effect: "none", fullWidth: false }, align: "left", badges: [], image: null },
      },
    });
  });
  it("reads every Button field", () => {
    const parsed = parseCtaStyle(
      form({
        styleBox: "on",
        styleOpacity: "40",
        styleBorder: "dashed",
        styleBorderColor: "#ABC",
        styleBorderWidth: "3",
        styleBoxRadius: "20",
        styleFontSize: "24",
        styleButtonRadius: "40",
        styleFullWidth: "on",
        styleEffect: "pulse",
        styleFinePrint: "  Money-back guarantee ",
        styleBadges: ["secure", "visa", "visa"],
        styleCenter: "on",
        imagePosition: "left",
        countdownOn: "on",
        countdownLabel: "Ends in",
        countdownPosition: "below",
        countdownHide: "on",
      }),
      "BUTTON",
      "https://cdn.example.com/a.png",
    );
    expect(parsed).toEqual({
      ok: true,
      values: {
        box: { show: true, opacity: 40, borderStyle: "dashed", borderColor: "#aabbcc", borderWidth: 3, radius: 20 },
        button: { fontSize: 24, radius: 40, fullWidth: true, effect: "pulse" },
        align: "center",
        finePrint: "Money-back guarantee",
        // In the list's order, no repeats.
        badges: ["visa", "secure"],
        image: { url: "https://cdn.example.com/a.png", position: "left" },
        countdown: { label: "Ends in", position: "below", hideWhenDone: true },
      },
    });
  });
  it("keeps only what the kind has", () => {
    const pinned = parseCtaStyle(form({ styleAfterText: " today only", styleFinePrint: "x", styleBadges: ["visa"], styleBox: "on", countdownOn: "on" }), "PINNED");
    expect(pinned).toEqual({ ok: true, values: { afterText: "today only" } });
    const banner = parseCtaStyle(form({ countdownOn: "on", countdownPosition: "left", styleFontSize: "20" }), "BANNER");
    expect(banner).toMatchObject({ ok: true, values: { countdown: { position: "left" }, button: { fontSize: 20 } } });
    expect(banner.ok && banner.values.box).toBeUndefined();
    // A Banner's timer can't go "below"; a Button's can't go "left".
    expect(parseCtaStyle(form({ countdownOn: "on", countdownPosition: "below" }), "BANNER").ok).toBe(false);
    expect(parseCtaStyle(form({ countdownOn: "on", countdownPosition: "left" }), "BUTTON").ok).toBe(false);
    const popup = parseCtaStyle(form({ closable: "on" }), "POPUP");
    expect(popup).toMatchObject({ ok: true, values: { box: { show: true }, closable: true } });
    expect(parseCtaStyle(form({ styleOpacity: "30", styleFontSize: "30" }), "HIGHLIGHT")).toEqual({ ok: true, values: { box: { opacity: 30 } } });
  });
  it("refuses values out of range or not on the lists", () => {
    expect(parseCtaStyle(form({ styleFontSize: "8" }), "BUTTON").ok).toBe(false);
    expect(parseCtaStyle(form({ styleOpacity: "101" }), "BUTTON").ok).toBe(false);
    expect(parseCtaStyle(form({ styleBorderWidth: "1.5" }), "BUTTON").ok).toBe(false);
    expect(parseCtaStyle(form({ styleBorder: "groove" }), "BUTTON").ok).toBe(false);
    expect(parseCtaStyle(form({ styleEffect: "spin" }), "BUTTON").ok).toBe(false);
    expect(parseCtaStyle(form({ styleBadges: ["bitcoin"] }), "BUTTON").ok).toBe(false);
    expect(parseCtaStyle(form({ styleBorderColor: "gold" }), "BUTTON").ok).toBe(false);
    expect(parseCtaStyle(form({ imagePosition: "under" }), "POPUP").ok).toBe(false);
    expect(parseCtaStyle(form({}), "BUTTON", "http://insecure.example.com/a.png").ok).toBe(false);
  });
  it("needs an end time when the countdown is on", () => {
    expect(parseCtaForm(form({ kind: "BUTTON", name: "Offer", countdownOn: "on" }), toIso).ok).toBe(false);
  });
  it("fills a stored partial style", () => {
    const look = ctaLookOf("BUTTON", { button: { effect: "glow" }, badges: ["amex", "nope" as "amex"] }, null);
    expect(look.button).toEqual({ fontSize: 18, radius: 8, fullWidth: false, effect: "glow" });
    expect(look.badges).toEqual(["amex"]);
    // A stored Button without a box setting is boxed (the editor's starting point).
    expect(look.box.show).toBe(true);
    expect(look.countdown.on).toBe(false);
    expect(ctaLookOf("POPUP", { box: { show: false } }, "2026-12-09T20:00:00Z")).toMatchObject({ box: { show: true }, closable: true, countdown: { on: true, position: "top" } });
  });
  it("box background transparency", () => {
    expect(withOpacity("#18304f", 50)).toBe("rgba(24, 48, 79, 0.5)");
    expect(withOpacity("nope", 200)).toBe("rgba(0, 0, 0, 1)");
  });
});

describe("before the show", () => {
  it("by hand needs a time; Calendar takes the event's time", () => {
    expect(parseBeforeShow(form({ countdownSource: "MANUAL" }), toIso, null, null).ok).toBe(false);
    expect(parseBeforeShow(form({ countdownSource: "MANUAL", startsAt: "2026-12-10T20:00", autoGoLive: "on" }), toIso, null, null)).toMatchObject({
      ok: true,
      values: { countdownSource: "MANUAL", startsAt: toIso("2026-12-10T20:00"), calendarEventRef: null, autoGoLive: true, countdownStyle: "TIMER" },
    });
    expect(parseBeforeShow(form({ countdownSource: "CALENDAR", calendarEventRef: "ev1" }), toIso, null, null).ok).toBe(false);
    expect(parseBeforeShow(form({ countdownSource: "CALENDAR", calendarEventRef: "ev1" }), toIso, null, "2026-12-10T01:00:00.000Z")).toMatchObject({
      ok: true,
      values: { calendarEventRef: "ev1", startsAt: "2026-12-10T01:00:00.000Z", autoGoLive: false },
    });
    expect(parseBeforeShow(form({ countdownSource: "NONE", startsAt: "2026-12-10T20:00" }), toIso, null, null)).toMatchObject({ ok: true, values: { startsAt: null } });
    expect(parseBeforeShow(form({ countdownSource: "SOON" }), toIso, null, null).ok).toBe(false);
  });
  it("a countdown video needs the file and a length unless it loops", () => {
    expect(parseCountdownLook(form({ countdownStyle: "VIDEO" }), null).ok).toBe(false);
    expect(parseCountdownLook(form({ countdownStyle: "VIDEO" }), "https://cdn.example.com/c.mp4").ok).toBe(false);
    expect(parseCountdownLook(form({ countdownStyle: "VIDEO", countdownVideoLoop: "loop" }), "https://cdn.example.com/c.mp4")).toMatchObject({ ok: true, values: { countdownVideoLoop: true } });
    expect(parseCountdownLook(form({ countdownStyle: "VIDEO", countdownVideoLoop: "loop", countdownVideoLength: "abc" }), "https://cdn.example.com/c.mp4").ok).toBe(false);
    expect(parseCountdownLook(form({ countdownStyle: "VIDEO", countdownVideoLength: "5:00" }), "https://cdn.example.com/c.mp4")).toMatchObject({ ok: true, values: { countdownVideoSeconds: 300 } });
  });
});

describe("evergreen schedule", () => {
  it("clock times", () => {
    expect(parseClock("8:30 pm")).toBe("20:30");
    expect(parseClock("8pm")).toBe("20:00");
    expect(parseClock("12:00 AM")).toBe("00:00");
    expect(parseClock("20:30")).toBe("20:30");
    expect(parseClock("25:00")).toBeNull();
    expect(parseClock("13 pm")).toBeNull();
  });
  it("just in time, with hours", () => {
    expect(parseEvergreenPlan(form({ planType: "JIT", planEvery: "15", planMinWait: "2", planHours: "between", planFrom: "8 am", planTo: "10:00 PM", planChoices: "3", planLate: "on", planLateMinutes: "10" }), toIso, ["America/New_York"])).toEqual({
      ok: true,
      values: { type: "JIT", timeZone: "VIEWER", everyMinutes: 15, minWaitMinutes: 2, activeFrom: "08:00", activeTo: "22:00", choices: 3, watchNow: false, lateJoinMinutes: 10, blackoutDates: [], afterEnd: { kind: "REPLAY", hours: 48 } },
    });
  });
  it("weekly needs days and times", () => {
    expect(parseEvergreenPlan(form({ planType: "WEEKLY", planTimes: "8pm" }), toIso, []).ok).toBe(false);
    expect(parseEvergreenPlan(form({ planType: "WEEKLY", planDays: ["1", "3"], planTimes: "nope" }), toIso, []).ok).toBe(false);
    expect(parseEvergreenPlan(form({ planType: "WEEKLY", planDays: ["3", "1"], planTimes: "8pm, 12:00 PM, 8:00 pm", planZone: "America/New_York", planAfter: "NEXT" }), toIso, ["America/New_York"])).toMatchObject({
      ok: true,
      values: { days: [1, 3], times: ["12:00", "20:00"], timeZone: "America/New_York", afterEnd: { kind: "NEXT" }, lateJoinMinutes: 0 },
    });
    expect(parseEvergreenPlan(form({ planType: "WEEKLY", planDays: ["1"], planTimes: "8pm", planZone: "Mars/Base" }), toIso, ["America/New_York"]).ok).toBe(false);
  });
  it("one time, blackout dates and after it ends", () => {
    expect(parseEvergreenPlan(form({ planType: "ONCE" }), toIso, []).ok).toBe(false);
    const once = parseEvergreenPlan(form({ planType: "ONCE", planOnceAt: "2026-12-20T19:00", planBlackout: "2026-12-25, 2026-12-24", planAfter: "REDIRECT", planRedirect: "https://example.com/offer" }), toIso, []);
    expect(once).toMatchObject({ ok: true, values: { onceAt: toIso("2026-12-20T19:00"), blackoutDates: ["2026-12-24", "2026-12-25"], afterEnd: { kind: "REDIRECT", url: "https://example.com/offer" } } });
    expect(once.ok && once.values.choices).toBeUndefined();
    expect(parseEvergreenPlan(form({ planType: "JIT", planBlackout: "Christmas" }), toIso, []).ok).toBe(false);
    expect(parseEvergreenPlan(form({ planType: "JIT", planBlackout: "2026-02-31" }), toIso, []).ok).toBe(false);
    expect(parseEvergreenPlan(form({ planType: "JIT", planAfter: "REDIRECT", planRedirect: "http://example.com" }), toIso, []).ok).toBe(false);
  });
  it("recording", () => {
    expect(parseRecording(form({ recordingUrl: "https://cdn.example.com/show.mp4", recordingLength: "1:02:30" }))).toEqual({ ok: true, values: { recordingUrl: "https://cdn.example.com/show.mp4", recordingSeconds: 3750 } });
    expect(parseRecording(form({ recordingUrl: "http://cdn.example.com/show.mp4" })).ok).toBe(false);
    expect(parseRecording(form({ recordingLength: "soon" })).ok).toBe(false);
  });
});

describe("CTA folders", () => {
  const folders = [
    { id: "f2", name: "Wednesday", sortOrder: 1 },
    { id: "f1", name: "Tuesday", sortOrder: 0 },
    { id: "f3", name: "Empty", sortOrder: 2 },
  ];
  const ctas = [
    { id: "a", folderId: "f1", sortOrder: 2 },
    { id: "b", folderId: null, sortOrder: 0 },
    { id: "c", folderId: "f1", sortOrder: 1 },
    { id: "d", folderId: "gone", sortOrder: 3 },
    { id: "e", folderId: "f2", sortOrder: 4 },
  ];
  it("groups by folder in order, unknown folders count as No folder", () => {
    const groups = ctaGroups(ctas, folders);
    expect(groups.map((g) => [g.folder?.id ?? "none", g.ctas.map((c) => c.id)])).toEqual([
      ["f1", ["c", "a"]],
      ["f2", ["e"]],
      ["f3", []],
      ["none", ["b", "d"]],
    ]);
    expect(ctaGroups(ctas, folders, "f2").map((g) => g.folder?.id)).toEqual(["f2"]);
    expect(ctaGroups(ctas, folders, "none").map((g) => g.ctas.length)).toEqual([2]);
    expect(ctaGroups([{ id: "x", folderId: "f1", sortOrder: 0 }], [], "all").map((g) => g.folder)).toEqual([null]);
  });
  it("filter falls back to all for an unknown folder", () => {
    expect(folderFilter("f1", folders)).toBe("f1");
    expect(folderFilter("none", folders)).toBe("none");
    expect(folderFilter("zzz", folders)).toBe("all");
    expect(folderFilter(undefined, folders)).toBe("all");
  });
  it("folder form", () => {
    expect(parseFolderForm(form({ name: " Tuesday " }))).toEqual({ ok: true, values: { name: "Tuesday" } });
    expect(parseFolderForm(form({ name: "Tue", sortOrder: "3" }))).toEqual({ ok: true, values: { name: "Tue", sortOrder: 3 } });
    expect(parseFolderForm(form({ name: "" })).ok).toBe(false);
    expect(parseFolderForm(form({ name: "Tue", sortOrder: "-1" })).ok).toBe(false);
  });
});

describe("off-air picture, countdown lead and resources", () => {
  it("off-air picture and its link", () => {
    expect(parseOffAir(form({ offlineImageLink: "https://example.com/offer" }), "https://cdn.example.com/p.png")).toEqual({ ok: true, values: { offlineImageUrl: "https://cdn.example.com/p.png", offlineImageLink: "https://example.com/offer" } });
    // No picture, no link.
    expect(parseOffAir(form({ offlineImageLink: "https://example.com/offer" }), null)).toEqual({ ok: true, values: { offlineImageUrl: null, offlineImageLink: null } });
    expect(parseOffAir(form({ offlineImageLink: "http://example.com" }), "https://cdn.example.com/p.png").ok).toBe(false);
  });
  it("countdown lead minutes: blank = always", () => {
    expect(parseCountdownLook(form({}), null)).toMatchObject({ ok: true, values: { countdownLeadMinutes: null } });
    expect(parseCountdownLook(form({ countdownLeadMinutes: "30" }), null)).toMatchObject({ ok: true, values: { countdownLeadMinutes: 30 } });
    expect(parseCountdownLook(form({ countdownLeadMinutes: "0" }), null).ok).toBe(false);
  });
  it("resources: blank rows dropped, removed rows gone, moves, https only", () => {
    const rows = { resTitle: ["A", "B", "", "C"], resBody: ["a", "b", "", "c"], resUrl: ["https://a.example", "https://b.example", "", "https://c.example"] };
    expect(parseResources(form(rows))).toEqual({ ok: true, values: [{ title: "A", body: "a", url: "https://a.example" }, { title: "B", body: "b", url: "https://b.example" }, { title: "C", body: "c", url: "https://c.example" }] });
    const moved = parseResources(form({ ...rows, resRemove: ["0"], move: "3:up" }));
    expect(moved.ok && moved.values.map((r) => r.title)).toEqual(["C", "B"]);
    expect(parseResources(form({ resTitle: ["A"], resBody: [""], resUrl: ["http://a.example"] })).ok).toBe(false);
    expect(parseResources(form({ resTitle: [""], resBody: ["text"], resUrl: ["https://a.example"] })).ok).toBe(false);
    const many = Array.from({ length: 13 }, (_, i) => String(i));
    expect(parseResources(form({ resTitle: many, resBody: many, resUrl: many.map((i) => `https://x.example/${i}`) })).ok).toBe(false);
  });
  it("evergreen chat is pre-loaded", () => {
    expect(sidebarLabel("EVERGREEN", "CHAT")).toBe("Pre-loaded chat");
    expect(sidebarLabel("LIVE_CHAT", "CHAT")).toBe("Chat");
    expect(sidebarLabel("EVERGREEN", "QA")).toBe("Q&A box");
  });
});

describe("entry", () => {
  const pubs = { paidPublicationIds: ["p-paid"], freePublicationIds: ["p-free"] };
  const none = { heroUrl: null, hostPhotoUrl: null };
  const base = { gate: "SIGNUP", layout: "page", heroKind: "offair", field_firstName: "required", field_lastName: "off", field_phone: "off", field_question: "off", afterKind: "thanks", straightInMinutes: "15" };
  it("maps the layout cards to gateStyle and entry.style, and keeps only the gate's own list", () => {
    const quick = parseEntryForm(form({ ...base, layout: "quick", signupPublicationIds: ["p-free"], accessPublicationIds: ["p-paid"], showWhen: "on", learn: "One\n\nTwo" }), pubs, none);
    expect(quick).toMatchObject({
      ok: true,
      values: { gate: "SIGNUP", gateStyle: "PAGE", signupPublicationIds: ["p-free"], accessPublicationIds: [], entry: { style: "quick", learn: ["One", "Two"], showWhen: true, showHost: false } },
    });
    expect(parseEntryForm(form({ ...base, layout: "overlay" }), pubs, none)).toMatchObject({ ok: true, values: { gateStyle: "OVERLAY", entry: { style: "page" } } });
    expect(entryLayoutOf("OVERLAY", { style: "quick" })).toBe("overlay");
    expect(entryLayoutOf("PAGE", { style: "quick" })).toBe("quick");
    expect(entryLayoutOf(undefined, null)).toBe("page");
  });
  it("takes Watch first and refuses the wrong publications", () => {
    expect(parseEntryForm(form({ ...base, gate: "WATCH" }), pubs, none)).toMatchObject({ ok: true, values: { gate: "WATCH", signupPublicationIds: [] } });
    expect(parseEntryForm(form({ ...base, signupPublicationIds: ["p-paid"] }), pubs, none).ok).toBe(false);
    expect(parseEntryForm(form({ ...base, gate: "MEMBERS", accessPublicationIds: ["p-free"] }), pubs, none).ok).toBe(false);
    expect(parseEntryForm(form({ ...base, gate: "EVERYONE" }), pubs, none).ok).toBe(false);
  });
  it("checks links, lines, colors, the question and the hero upload", () => {
    expect(parseEntryForm(form({ ...base, landingUrl: "http://x.example" }), pubs, none).ok).toBe(false);
    expect(parseEntryForm(form({ ...base, landingUrl: "https://x.example/p" }), pubs, none)).toMatchObject({ ok: true, values: { entry: { landingUrl: "https://x.example/p" } } });
    expect(parseEntryForm(form({ ...base, learn: "a\nb\nc\nd\ne\nf" }), pubs, none).ok).toBe(false);
    expect(parseEntryForm(form({ ...base, cardColorOwn: "on", cardColor: "blue" }), pubs, none).ok).toBe(false);
    expect(parseEntryForm(form({ ...base, cardColorOwn: "on", cardColor: "1d4ed8" }), pubs, none)).toMatchObject({ ok: true, values: { entry: { cardColor: "#1d4ed8" } } });
    const themed = parseEntryForm(form({ ...base, cardColor: "#123456" }), pubs, none);
    expect(themed.ok && "cardColor" in themed.values.entry).toBe(false);
    expect(parseEntryForm(form({ ...base, field_question: "optional" }), pubs, none).ok).toBe(false);
    expect(parseEntryForm(form({ ...base, field_phone: "maybe" }), pubs, none).ok).toBe(false);
    expect(parseEntryForm(form({ ...base, heroKind: "image" }), pubs, none).ok).toBe(false);
    expect(parseEntryForm(form({ ...base, heroKind: "image" }), pubs, { heroUrl: "https://cdn.example/a.png", hostPhotoUrl: null })).toMatchObject({
      ok: true,
      values: { entry: { hero: { kind: "image", url: "https://cdn.example/a.png" } } },
    });
    expect(parseEntryForm(form({ ...base, afterKind: "url" }), pubs, none).ok).toBe(false);
    expect(parseEntryForm(form({ ...base, afterKind: "url", afterUrl: "https://x.example/thanks", straightInMinutes: "" }), pubs, none)).toMatchObject({
      ok: true,
      values: { entry: { after: { kind: "url", url: "https://x.example/thanks", straightInMinutes: 15 } } },
    });
    expect(parseEntryForm(form({ ...base, straightInMinutes: "999" }), pubs, none).ok).toBe(false);
  });
  it("never sends null inside entry (Webinar Rooms refuses it) and keeps to its length limits", () => {
    const parsed = parseEntryForm(form({ ...base, smsConsent: "x".repeat(450), finePrint: "y".repeat(350) }), pubs, none);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(JSON.stringify(parsed.values.entry)).not.toContain("null");
    expect(parsed.values.entry.hero).toEqual({ kind: "offair" });
    expect(parsed.values.entry.smsConsent?.length).toBe(400);
    expect(parsed.values.entry.finePrint?.length).toBe(300);
    expect(entryApiBody({ landingUrl: null, after: { kind: "thanks", url: null } })).toEqual({ after: { kind: "thanks" } });
  });
  it("Open and Watch first change only the gate and fine print, keeping the stored sign-up page", () => {
    const stored = {
      gateStyle: "OVERLAY" as const,
      gateHeadline: "Save your seat",
      signupPublicationIds: ["p-free"],
      accessPublicationIds: [],
      entry: { style: "quick" as const, eyebrow: "Free", fields: { question: "required" as const }, questionLabel: "" },
    };
    // Hidden parts that would fail on their own (a required question with no wording) don't block it.
    const parsed = parseEntryForm(form({ ...base, gate: "WATCH", field_question: "required", finePrint: "By joining you agree." }), pubs, none, stored);
    expect(parsed).toMatchObject({
      ok: true,
      values: { gate: "WATCH", gateStyle: "OVERLAY", gateHeadline: "Save your seat", signupPublicationIds: ["p-free"], entry: { style: "quick", eyebrow: "Free", finePrint: "By joining you agree." } },
    });
  });
  it("asks for first name unless the room is Live only", () => {
    expect(entryFieldDefault("firstName", "LIVE_CHAT")).toBe("required");
    expect(entryFieldDefault("firstName", "LIVE_ONLY")).toBe("off");
    expect(entryFieldDefault("phone", "EVERGREEN")).toBe("off");
  });
});

describe("room links", () => {
  it("builds the room, one-click join and short links with raw merge tags", () => {
    const l = roomLinks("https://watch.example.org/", { slug: "outlook", shortCode: "ol" }, { platform: "mailchimp", source: "news letter", session: "next" });
    expect(l.room).toBe("https://watch.example.org/live/outlook?session=next&utm_source=news%20letter");
    expect(l.join).toBe("https://watch.example.org/live/j/outlook?name=*|FNAME|*&email=*|EMAIL|*&session=next&utm_source=news%20letter");
    expect(l.short).toBe("https://watch.example.org/live/s/ol");
    const plain = roomLinks("https://watch.example.org", { slug: "outlook" });
    expect(plain.room).toBe("https://watch.example.org/live/outlook");
    expect(plain.join).toBe("https://watch.example.org/live/j/outlook?name={{first_name}}&email={{email}}");
    expect(plain.short).toBeNull();
    expect(roomLinks("https://w.example", { slug: "o" }, { session: "2027-01-05T14:00:00.000Z" }).room).toBe("https://w.example/live/o?session=2027-01-05T14%3A00%3A00.000Z");
  });
  it("short codes are 2 to 24 letters, numbers or dashes", () => {
    for (const ok of ["ol", "outlook-2027", "A1"]) expect(SHORT_CODE.test(ok)).toBe(true);
    for (const bad of ["o", "has space", "a".repeat(25), "x_y"]) expect(SHORT_CODE.test(bad)).toBe(false);
  });
});

describe("mode video", () => {
  const room = { streamId: null, videoSource: "IVS" as const, embedUrl: "https://youtu.be/abcd1234", recordingUrl: null };
  it("warns when the mode's video isn't set up", () => {
    expect(modeVideoGap(room, "LIVE_CHAT")).toMatch(/No stream/);
    expect(modeVideoGap({ ...room, videoSource: "EMBED" }, "LIVE_ONLY")).toBeNull();
    expect(modeVideoGap({ ...room, videoSource: "EMBED", embedUrl: null }, "LIVE_ONLY")).toMatch(/link/);
    expect(modeVideoGap(room, "EVERGREEN")).toMatch(/No recording/);
    expect(modeVideoGap({ ...room, recordingUrl: "https://x.example/a.mp4" }, "EVERGREEN")).toBeNull();
    expect(modeVideoGap(room, "COMMUNITY")).toBeNull();
  });
  it("Evergreen says links and the stream are for Live modes", () => {
    expect(MODE_PLAYS.EVERGREEN).toMatch(/only in Live modes/);
  });
});

describe("top bar", () => {
  it("reads links, menus, the button and the profile menu; drops blank and removed rows", () => {
    const parsed = parseTopBar(
      form({
        "tbLabel.0": "Home",
        "tbUrl.0": "https://example.com",
        "tbShow.0": "all",
        "tbLabel.0.0": "About",
        "tbUrl.0.0": "/r/about",
        "tbNewTab.0.0": "on",
        "tbLabel.0.1": "",
        "tbUrl.0.1": "",
        "tbLabel.1": "Gone",
        "tbUrl.1": "https://x.com",
        "tbRemove.1": "on",
        "tbLabel.2": "Members",
        "tbUrl.2": "https://example.com/m",
        "tbShow.2": "members",
        "tbNewTab.2": "on",
        "tbLabel.3": "",
        "tbUrl.3": "",
        tbButtonLabel: "Join",
        tbButtonUrl: "https://example.com/join",
        tbProfileMenu: "on",
      }),
    );
    expect(parsed).toEqual({
      ok: true,
      values: {
        links: [
          { label: "Home", url: "https://example.com", newTab: false, show: "all", children: [{ label: "About", url: "/r/about", newTab: true }] },
          { label: "Members", url: "https://example.com/m", newTab: true, show: "members", children: [] },
        ],
        button: { label: "Join", url: "https://example.com/join" },
        profileMenu: true,
      },
    });
    if (parsed.ok) {
      expect(topBarApiBody(parsed.values)).toEqual({
        links: [
          { label: "Home", url: "https://example.com", show: "all", children: [{ label: "About", url: "/r/about", newTab: true }] },
          { label: "Members", url: "https://example.com/m", newTab: true, show: "members" },
        ],
        button: { label: "Join", url: "https://example.com/join" },
        profileMenu: true,
      });
      expect(topBarApiBody(parsed.values, { profileMenu: false })).not.toHaveProperty("profileMenu");
      expect(topBarOf(topBarApiBody(parsed.values))).toEqual(parsed.values);
    }
  });
  it("an empty bar leaves out its parts", () => {
    const parsed = parseTopBar(form({}));
    expect(parsed).toEqual({ ok: true, values: { links: [], button: null, profileMenu: false } });
    if (parsed.ok) expect(topBarApiBody(parsed.values)).toEqual({ profileMenu: false });
  });
  it("moves links and menu items", () => {
    const base = { "tbLabel.0": "A", "tbUrl.0": "/a", "tbLabel.1": "B", "tbUrl.1": "/b", "tbLabel.1.0": "B1", "tbUrl.1.0": "/b1", "tbLabel.1.2": "B2", "tbUrl.1.2": "/b2" };
    const up = parseTopBar(form({ ...base, tbMove: "1:up" }));
    expect(up.ok && up.values.links.map((l) => l.label)).toEqual(["B", "A"]);
    const kid = parseTopBar(form({ ...base, tbMove: "1.2:up" }));
    expect(kid.ok && kid.values.links[1]!.children.map((c) => c.label)).toEqual(["B2", "B1"]);
    const edge = parseTopBar(form({ ...base, tbMove: "0:up" }));
    expect(edge.ok && edge.values.links.map((l) => l.label)).toEqual(["A", "B"]);
  });
  it("refuses bad links and too many rows", () => {
    expect(parseTopBar(form({ "tbLabel.0": "A", "tbUrl.0": "http://a.com" })).ok).toBe(false);
    expect(parseTopBar(form({ "tbLabel.0": "A", "tbUrl.0": "javascript:alert(1)" })).ok).toBe(false);
    expect(parseTopBar(form({ "tbLabel.0": "", "tbUrl.0": "/a" })).ok).toBe(false);
    expect(parseTopBar(form({ "tbLabel.0": "A".repeat(41), "tbUrl.0": "/a" })).ok).toBe(false);
    expect(parseTopBar(form({ tbButtonLabel: "Join" })).ok).toBe(false);
    const nine = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [[`tbLabel.${i}`, `L${i}`], [`tbUrl.${i}`, `/l${i}`]]).flat());
    expect(parseTopBar(form(nine))).toEqual({ ok: false, error: "Up to 8 links." });
    const kids = Object.fromEntries([["tbLabel.0", "A"], ["tbUrl.0", "/a"], ...Array.from({ length: 9 }, (_, j) => [[`tbLabel.0.${j}`, `K${j}`], [`tbUrl.0.${j}`, `/k${j}`]]).flat()]);
    expect(parseTopBar(form(kids)).ok).toBe(false);
  });
  it("reads stored bars and modes leniently", () => {
    expect(topBarOf(null)).toEqual({ links: [], button: null, profileMenu: true });
    expect(topBarOf({ links: [{ label: "A", url: "/a", show: "weird" }, { nope: 1 }] }).links).toEqual([{ label: "A", url: "/a", newTab: false, show: "all", children: [] }]);
    expect(topBarModeOf("OWN")).toBe("own");
    expect(topBarModeOf(undefined)).toBe("brand");
    expect(TOP_BAR_MODE_API.none).toBe("NONE");
  });
});

describe("chat rules", () => {
  it("brand: missing rules take the defaults, links default to the site's own domain", () => {
    expect(parseChatRules(form({}), { siteDomain: "https://www.example.com/x" })).toEqual({
      ok: true,
      values: {
        wordAction: "hold",
        links: "list",
        linkDomains: ["www.example.com"],
        slowSeconds: 0,
        newViewerWaitSeconds: 0,
        caps: "lower",
        duplicates: "block",
        holdAll: false,
        reports: true,
        reportThreshold: 3,
        displayNames: true,
        photos: true,
        photoReview: "after",
        replies: true,
      },
    });
    expect(chatRulesOf(null, "example.com")).toMatchObject({ wordAction: "hold", linkDomains: ["example.com"], reportThreshold: 3 });
    expect(chatRulesOf({ slowSeconds: 30, wordAction: "toString", reportThreshold: 99 }).slowSeconds).toBe(30);
    expect(chatRulesOf({ wordAction: "toString", reportThreshold: 99 })).toMatchObject({ wordAction: "hold", reportThreshold: 3 });
  });
  it("brand: reads every field; standard words leave the list out", () => {
    const parsed = parseChatRules(
      form({
        crWordsMode: "own",
        crWords: "scam\nGuaranteed, guaranteed\n",
        crWordAction: "star",
        crLinks: "allow",
        crDomains: "example.com\nhttps://Other.org/page",
        crSlow: "10",
        crNewWait: "600",
        crCaps: "allow",
        crDuplicates: "allow",
        crHoldAll: "on",
        crReports: "off",
        crThreshold: "5",
        crDisplayNames: "off",
        crPhotos: "off",
        crPhotoReview: "before",
        crReplies: "off",
      }),
    );
    expect(parsed).toEqual({
      ok: true,
      values: {
        blockedWords: ["scam", "Guaranteed"],
        wordAction: "star",
        links: "allow",
        linkDomains: ["example.com", "other.org"],
        slowSeconds: 10,
        newViewerWaitSeconds: 600,
        caps: "allow",
        duplicates: "allow",
        holdAll: true,
        reports: false,
        reportThreshold: 5,
        displayNames: false,
        photos: false,
        photoReview: "before",
        replies: false,
      },
    });
    const standard = parseChatRules(form({ crWordsMode: "standard", crWords: "x" }));
    expect(standard.ok && "blockedWords" in standard.values).toBe(false);
    expect(parseChatRules(form({ crDomains: "" }), { siteDomain: "example.com" })).toMatchObject({ ok: true, values: { linkDomains: [] } });
  });
  it("room: only the overridden rules are kept", () => {
    expect(parseChatRules(form({ crWordsMode: "brand", crWordAction: "", crLinks: "staff", crDomainsMode: "brand", crDomains: "a.com", crSlow: "", crHoldAll: "brand", crReplies: "off" }), { partial: true })).toEqual({
      ok: true,
      values: { links: "staff", replies: false },
    });
    expect(parseChatRules(form({ crWordsMode: "own", crWords: "", crDomainsMode: "own", crDomains: "a.com" }), { partial: true })).toEqual({
      ok: true,
      values: { blockedWords: [], linkDomains: ["a.com"] },
    });
    expect(chatRulesPartOf({ links: "staff", slowSeconds: 9999, holdAll: "yes", extra: 1 })).toEqual({ links: "staff" });
  });
  it("refuses values out of range", () => {
    expect(parseChatRules(form({ crSlow: "301" })).ok).toBe(false);
    expect(parseChatRules(form({ crNewWait: "-1" })).ok).toBe(false);
    expect(parseChatRules(form({ crThreshold: "1" })).ok).toBe(false);
    expect(parseChatRules(form({ crThreshold: "21" })).ok).toBe(false);
    expect(parseChatRules(form({ crWordAction: "toString" })).ok).toBe(false);
    expect(parseChatRules(form({ crHoldAll: "maybe" })).ok).toBe(false);
    expect(parseChatRules(form({ crDomains: "not a domain!" })).ok).toBe(false);
    expect(parseChatRules(form({ crWordsMode: "own", crWords: "x".repeat(41) })).ok).toBe(false);
    expect(cleanDomain("*.example.com")).toBe("*.example.com");
    expect(cleanDomain("localhost")).toBeNull();
  });
  it("audit keeps settings and counts, never the words", () => {
    const audit = chatRulesAudit({ blockedWords: ["scam", "bad"], linkDomains: ["a.com"], links: "list", holdAll: true });
    expect(audit).toEqual({ blockedWordsCount: 2, linkDomainsCount: 1, links: "list", holdAll: true });
    expect(JSON.stringify(audit)).not.toContain("scam");
    expect(chatRulesAudit({})).toEqual({ blockedWords: "standard" });
  });
});

describe("event chats", () => {
  it("defaults, parsing and the API body", () => {
    expect(eventChatsOf(null)).toEqual({ perEvent: false, name: "{date} · {title}", after: "close", communityRoomId: null, removeAfterDays: 7, closeOnEnd: true, signedUpOnly: false });
    const parsed = parseEventChats(form({ ecPerEvent: "on", ecName: "", ecAfter: "keepThenRemove", ecCommunity: "c1", ecRemoveDays: "30", ecCloseOnEnd: "on" }), ["c1"]);
    expect(parsed).toEqual({ ok: true, values: { perEvent: true, name: "{date} · {title}", after: "keepThenRemove", communityRoomId: "c1", removeAfterDays: 30, closeOnEnd: true, signedUpOnly: false } });
    const closed = parseEventChats(form({ ecAfter: "close" }), []);
    expect(closed.ok && eventChatsApiBody(closed.values)).not.toHaveProperty("communityRoomId");
    if (parsed.ok) expect(eventChatsApiBody(parsed.values)).toMatchObject({ communityRoomId: "c1" });
  });
  it("refuses other brands' rooms, keeping without a room and bad day counts", () => {
    expect(parseEventChats(form({ ecAfter: "keep", ecCommunity: "other" }), ["c1"]).ok).toBe(false);
    expect(parseEventChats(form({ ecAfter: "keep" }), ["c1"]).ok).toBe(false);
    expect(parseEventChats(form({ ecAfter: "close", ecRemoveDays: "0" }), []).ok).toBe(false);
    expect(parseEventChats(form({ ecAfter: "close", ecRemoveDays: "366" }), []).ok).toBe(false);
    expect(parseEventChats(form({ ecAfter: "later" }), []).ok).toBe(false);
  });
  it("only Live + chat and Evergreen rooms; buttons follow the status", () => {
    expect(ROOM_MODES.filter((m) => MODE_HAS_EVENT_CHATS[m])).toEqual(["LIVE_CHAT"]);
    expect(eventChatButtons("live", true)).toEqual(["keep", "close", "remove"]);
    expect(eventChatButtons("closed", false)).toEqual(["reopen", "remove"]);
    expect(eventChatButtons("kept", true)).toEqual(["close", "remove"]);
    expect(eventChatButtons("removed", true)).toEqual(["reopen"]);
  });
});

describe("bots", () => {
  it("names and channel ticks", () => {
    expect(parseBotForm(form({ name: " Market Close " }))).toEqual({ ok: true, values: { name: "Market Close" } });
    expect(parseBotForm(form({ name: "x" })).ok).toBe(false);
    expect(parseBotForm(form({ name: "x".repeat(41) })).ok).toBe(false);
    expect(parseChannelBots(form({ botIds: ["b1", "b2"] }), ["b1", "b2"])).toEqual({ ok: true, values: ["b1", "b2"] });
    expect(parseChannelBots(form({}), ["b1"])).toEqual({ ok: true, values: [] });
    expect(parseChannelBots(form({ botIds: "other" }), ["b1"]).ok).toBe(false);
  });
});
