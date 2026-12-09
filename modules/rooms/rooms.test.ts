import { describe, expect, it } from "vitest";
import {
  THEME_FIELDS,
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
  CTA_STYLE_DEFAULT, ctaGroups, ctaStyleOf, folderFilter, parseCtaStyle, parseFolderForm, withOpacity,
  ctaOnAir, roomModeNow, normalizeColor, parseCtaForm, parseRoomForm, parseStreamForm, parseThemeForm, roomUrl, slugify, themeApiBody, themeFromBranding } from "./rooms";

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

describe("room form", () => {
  const base = { title: "2027 Outlook", slug: "", sidebar: "QA", gate: "MEMBERS" };
  it("slugs the title, keeps only the gate's own publication list and converts the start time", () => {
    const parsed = parseRoomForm(form({ ...base, streamId: "s2", accessPublicationIds: ["p-paid"], signupPublicationIds: ["p-free"], startsAt: "2027-01-05T14:00" }), allowed, toIso);
    expect(parsed).toMatchObject({
      ok: true,
      values: { slug: "2027-outlook", streamId: "s2", accessPublicationIds: ["p-paid"], signupPublicationIds: [], startsAt: "2027-01-05T14:00:00.000Z", questionsEnabled: false },
    });
  });
  it("refuses another brand's stream and publications of the wrong kind", () => {
    expect(parseRoomForm(form({ ...base, streamId: "other" }), allowed, toIso)).toMatchObject({ ok: false });
    expect(parseRoomForm(form({ ...base, accessPublicationIds: ["p-free"] }), allowed, toIso)).toMatchObject({ ok: false });
    expect(parseRoomForm(form({ ...base, gate: "SIGNUP", signupPublicationIds: ["p-paid"] }), allowed, toIso)).toMatchObject({ ok: false });
    expect(parseRoomForm(form({ ...base, sidebar: "BOTH" }), allowed, toIso)).toMatchObject({ ok: false });
    expect(parseRoomForm(form({ ...base, recordingUrl: "http://x" }), allowed, toIso)).toMatchObject({ ok: false });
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
    expect(roomUrl("https://watch.example.org/", "outlook-2027")).toBe("https://watch.example.org/r/outlook-2027");
    expect(normalizeColor("FFF")).toBe("#ffffff");
    expect(normalizeColor("nope")).toBeNull();
  });
});

describe("room video, evergreen and entry screen", () => {
  const base = { title: "Briefing", slug: "briefing", sidebar: "CHAT", gate: "OPEN" };
  it("keeps the defaults when the new fields are left alone", () => {
    expect(parseRoomForm(form(base), allowed, toIso)).toMatchObject({
      ok: true,
      values: { videoSource: "IVS", embedUrl: null, videoWidth: 960, gateStyle: "PAGE", recordingSeconds: null, evergreenEveryMinutes: null, gateHeadline: "" },
    });
  });
  it("takes a YouTube, Vimeo or Wistia link only, and needs one for EMBED", () => {
    const ok = parseRoomForm(form({ ...base, videoSource: "EMBED", embedUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", videoWidth: "1280" }), allowed, toIso);
    expect(ok).toMatchObject({ ok: true, values: { videoSource: "EMBED", embedUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", videoWidth: 1280 } });
    expect(parseRoomForm(form({ ...base, videoSource: "EMBED" }), allowed, toIso).ok).toBe(false);
    expect(parseRoomForm(form({ ...base, videoSource: "EMBED", embedUrl: "https://evil.example.com/v" }), allowed, toIso).ok).toBe(false);
    expect(parseRoomForm(form({ ...base, videoSource: "FILE" }), allowed, toIso).ok).toBe(false);
    for (const w of ["479", "1921", "800.5"]) expect(parseRoomForm(form({ ...base, videoWidth: w }), allowed, toIso).ok).toBe(false);
  });
  it("evergreen: length, one showing or a repeat every 5–1440 minutes", () => {
    expect(parseRoomForm(form({ ...base, recordingLength: "1:02:30", evergreenRepeat: "yes", evergreenEveryMinutes: "90" }), allowed, toIso)).toMatchObject({
      ok: true,
      values: { recordingSeconds: 3750, evergreenEveryMinutes: 90 },
    });
    // "Once" ignores the minutes box.
    expect(parseRoomForm(form({ ...base, evergreenRepeat: "no", evergreenEveryMinutes: "2" }), allowed, toIso)).toMatchObject({ ok: true, values: { evergreenEveryMinutes: null } });
    expect(parseRoomForm(form({ ...base, evergreenRepeat: "yes", evergreenEveryMinutes: "4" }), allowed, toIso).ok).toBe(false);
    expect(parseRoomForm(form({ ...base, recordingLength: "soon" }), allowed, toIso).ok).toBe(false);
  });
  it("entry screen style and wording", () => {
    expect(parseRoomForm(form({ ...base, gateStyle: "OVERLAY", gateHeadline: "Join us", gateText: "Free briefing", gateButton: "Let me in" }), allowed, toIso)).toMatchObject({
      ok: true,
      values: { gateStyle: "OVERLAY", gateHeadline: "Join us", gateText: "Free briefing", gateButton: "Let me in" },
    });
    expect(parseRoomForm(form({ ...base, gateStyle: "MODAL" }), allowed, toIso).ok).toBe(false);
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
  it("unticked colors follow the theme (null); ticked ones must be a color", () => {
    expect(parseCtaForm(form({ ...base, colorBg: "#123456" }), toIso)).toMatchObject({ ok: true, values: { colorBg: null, colorText: null, colorButton: null, colorButtonText: null } });
    expect(parseCtaForm(form({ ...base, colorBgOwn: "on", colorBg: "#ABC", colorButtonOwn: "on", colorButton: "#00ff00" }), toIso)).toMatchObject({
      ok: true,
      values: { colorBg: "#aabbcc", colorButton: "#00ff00", colorText: null },
    });
    expect(parseCtaForm(form({ ...base, colorTextOwn: "on", colorText: "red" }), toIso).ok).toBe(false);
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

describe("call-to-action button look", () => {
  const base = { kind: "BUTTON", name: "Offer" };
  it("blank style fields take the defaults (box off unless ticked)", () => {
    const parsed = parseCtaForm(form(base), toIso);
    expect(parsed).toMatchObject({ ok: true, values: { kind: "BUTTON", folderId: null, style: { ...CTA_STYLE_DEFAULT, box: { ...CTA_STYLE_DEFAULT.box, show: false } } } });
  });
  it("reads every field", () => {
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
        styleAlign: "left",
      }),
    );
    expect(parsed).toEqual({
      ok: true,
      values: {
        box: { show: true, opacity: 40, borderStyle: "dashed", borderColor: "#aabbcc", borderWidth: 3, radius: 20 },
        button: { fontSize: 24, radius: 40, width: "full", effect: "pulse" },
        finePrint: "Money-back guarantee",
        // In the list's order, no repeats.
        badges: ["visa", "secure"],
        align: "left",
      },
    });
  });
  it("refuses values out of range or not on the lists", () => {
    expect(parseCtaStyle(form({ styleFontSize: "8" })).ok).toBe(false);
    expect(parseCtaStyle(form({ styleOpacity: "101" })).ok).toBe(false);
    expect(parseCtaStyle(form({ styleBorderWidth: "1.5" })).ok).toBe(false);
    expect(parseCtaStyle(form({ styleBorder: "groove" })).ok).toBe(false);
    expect(parseCtaStyle(form({ styleEffect: "spin" })).ok).toBe(false);
    expect(parseCtaStyle(form({ styleBadges: ["bitcoin"] })).ok).toBe(false);
    expect(parseCtaStyle(form({ styleBorderColor: "gold" })).ok).toBe(false);
  });
  it("fills a stored partial style and drops unknown logos", () => {
    expect(ctaStyleOf(null)).toEqual(CTA_STYLE_DEFAULT);
    expect(ctaStyleOf({ button: { effect: "glow" }, badges: ["amex", "nope"] })).toMatchObject({ button: { ...CTA_STYLE_DEFAULT.button, effect: "glow" }, badges: ["amex"], box: CTA_STYLE_DEFAULT.box });
  });
  it("box background transparency", () => {
    expect(withOpacity("#18304f", 50)).toBe("rgba(24, 48, 79, 0.5)");
    expect(withOpacity("nope", 200)).toBe("rgba(0, 0, 0, 1)");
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
