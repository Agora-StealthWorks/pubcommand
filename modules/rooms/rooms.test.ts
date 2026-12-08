import { describe, expect, it } from "vitest";
import { THEME_FIELDS, ctaOnAir, roomModeNow, formatWatch, normalizeColor, parseCtaForm, parseRoomForm, parseStreamForm, parseThemeForm, roomUrl, slugify, themeApiBody, themeFromBranding } from "./rooms";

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
    expect(formatWatch(725)).toBe("12m 05s");
    expect(formatWatch(9)).toBe("9s");
  });
});
