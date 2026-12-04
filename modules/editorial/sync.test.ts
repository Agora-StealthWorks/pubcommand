import { describe, expect, it } from "vitest";
import {
  contentHash,
  entryUid,
  escapeText,
  eventEntry,
  foldLine,
  googleEventBody,
  graphEventBody,
  issueEntry,
  launchEntry,
  planSync,
  renderIcs,
  timedSpan,
  type SyncEntry,
  type SyncMapping,
} from "./sync";
import { authUrl, calendarClient, exchangeCode, googleEventId, graphTransactionId, pkceChallenge, pkcePair, providerEnv, signSyncState, verifySyncState, type FetchLike } from "./sync-providers";

const NOW = new Date("2026-12-04T15:00:00Z");

function entry(over: Partial<SyncEntry> = {}): SyncEntry {
  return { key: "issue:1", kind: "issue", title: "XAI: Weekly update", description: "Brand: MTA", url: "https://mta.example.com/editorial/issues/1", startDay: "2026-12-09", endDay: "2026-12-09", startTime: null, endTime: null, updatedAt: null, ...over };
}

function unfold(ics: string): string[] {
  return ics.replace(/\r\n /g, "").split("\r\n");
}

describe("ICS text", () => {
  it("escapes backslashes, semicolons, commas and newlines", () => {
    expect(escapeText("a\\b;c,d\ne\r\nf")).toBe("a\\\\b\\;c\\,d\\ne\\nf");
  });

  it("folds lines at 75 octets with a leading space, never inside a character", () => {
    const line = `SUMMARY:${"é".repeat(60)}`;
    const folded = foldLine(line);
    for (const part of folded.split("\r\n")) expect(Buffer.byteLength(part, "utf8")).toBeLessThanOrEqual(75);
    expect(folded.split("\r\n").slice(1).every((part) => part.startsWith(" "))).toBe(true);
    expect(folded.replace(/\r\n /g, "")).toBe(line);
    expect(foldLine("SHORT:x")).toBe("SHORT:x");
  });
});

describe("renderIcs", () => {
  it("writes a valid calendar with CRLF lines, all-day and timed items", () => {
    const ics = renderIcs({
      name: "MTA, Calendar",
      now: NOW,
      entries: [
        entry(),
        entry({ key: "event:2", kind: "event", title: "Webinar; live", startDay: "2026-12-10", endDay: "2026-12-10", startTime: "14:00", endTime: "15:30", description: "Hosts: A, B" }),
      ],
    });
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/\n/);
    const lines = unfold(ics);
    expect(lines).toContain("X-WR-CALNAME:MTA\\, Calendar");
    expect(lines).toContain("BEGIN:VTIMEZONE");
    expect(lines).toContain("DTSTART;VALUE=DATE:20261209");
    expect(lines).toContain("DTEND;VALUE=DATE:20261210");
    expect(lines).toContain("DTSTART;TZID=America/New_York:20261210T140000");
    expect(lines).toContain("DTEND;TZID=America/New_York:20261210T153000");
    expect(lines).toContain("SUMMARY:Webinar\\; live");
    expect(lines).toContain("DTSTAMP:20261204T150000Z");
    expect(lines.filter((l) => l === "BEGIN:VEVENT")).toHaveLength(2);
    expect(lines.some((l) => l.startsWith("DESCRIPTION:Hosts: A\\, B\\n\\nOpen in PubCommand: https://"))).toBe(true);
  });

  it("keeps one UID per item across renders and feeds", () => {
    const a = unfold(renderIcs({ name: "A", entries: [entry()], now: NOW })).find((l) => l.startsWith("UID:"));
    const b = unfold(renderIcs({ name: "B", entries: [entry({ title: "Renamed", startDay: "2026-12-11", endDay: "2026-12-11" })], now: new Date() })).find((l) => l.startsWith("UID:"));
    expect(a).toBe(b);
    expect(a).toBe(`UID:${entryUid("issue:1")}`);
    expect(entryUid("issue:1")).not.toBe(entryUid("event:1"));
  });
});

describe("entries", () => {
  it("an event spans its own days only; no date = not shown", () => {
    const e = eventEntry({ id: "e1", name: "Open House", eventType: "Webinar", format: null, stage: "Confirmed", hosts: ["Bryan"], eventDate: "2026-12-14", eventEnd: "2026-12-16", startTime: null, endTime: null, updatedAt: null }, "MTA", null);
    expect(e).toMatchObject({ key: "event:e1", startDay: "2026-12-14", endDay: "2026-12-16", startTime: null });
    expect(e?.description).toContain("Hosts: Bryan");
    expect(eventEntry({ id: "e2", name: "x", eventType: null, format: null, stage: "Idea", hosts: [], eventDate: null, eventEnd: null, startTime: "10:00", endTime: null, updatedAt: null }, "MTA", null)).toBeNull();
  });

  it("an issue shows its publication code and never its body", () => {
    const i = issueEntry({ id: "i1", title: "Weekly", publicationCode: "XAI", mailDate: "2026-12-09", status: "Planned", issueType: null, writer: "Matt", updatedAt: null }, "MTA", null);
    expect(i?.title).toBe("XAI: Weekly");
    expect(Object.keys(i!)).not.toContain("body");
  });

  it("a launch shows the name only, marked when estimated", () => {
    const l = launchEntry({ id: "p1", name: "AI's Second Wave", publicationCode: "XAI", launchDate: "2026-12-29", estimated: true, updatedAt: null }, "MTA", null);
    expect(l?.title).toBe("Promo launch: AI's Second Wave (est.)");
    expect(l?.description).toContain("estimate");
  });

  it("a timed item without an end lasts an hour, rolling past midnight", () => {
    expect(timedSpan(entry({ startTime: "23:30" }))).toEqual({ start: { day: "2026-12-09", time: "23:30" }, end: { day: "2026-12-10", time: "00:30" } });
    expect(timedSpan(entry({ startTime: "10:00", endTime: "09:00" }))?.end).toEqual({ day: "2026-12-09", time: "11:00" });
    expect(timedSpan(entry({ startTime: "10:00", endTime: "09:00", endDay: "2026-12-10" }))?.end).toEqual({ day: "2026-12-10", time: "09:00" });
  });
});

describe("planSync", () => {
  const mapping = (e: SyncEntry, over: Partial<SyncMapping> = {}): SyncMapping => ({ itemKey: e.key, remoteId: `r-${e.key}`, contentHash: contentHash(e), endsOn: e.endDay, ...over });

  it("creates new items, updates changed ones, leaves unchanged ones", () => {
    const same = entry({ key: "issue:same" });
    const changed = entry({ key: "issue:changed" });
    const fresh = entry({ key: "issue:new" });
    const plan = planSync([same, { ...changed, title: "New title" }, fresh], [mapping(same), mapping(changed)], "2026-11-01");
    expect(plan.creates.map((c) => c.key)).toEqual(["issue:new"]);
    expect(plan.updates).toEqual([{ entry: expect.objectContaining({ key: "issue:changed", title: "New title" }), remoteId: "r-issue:changed" }]);
    expect(plan.unchanged).toBe(1);
    expect(plan.deletes).toEqual([]);
  });

  it("deletes items that are gone, but keeps past ones that only left the window", () => {
    const gone = entry({ key: "issue:gone", startDay: "2026-12-20", endDay: "2026-12-20" });
    const old = entry({ key: "issue:old", startDay: "2026-01-05", endDay: "2026-01-05" });
    const plan = planSync([], [mapping(gone), mapping(old)], "2026-11-01");
    expect(plan.deletes.map((d) => d.itemKey)).toEqual(["issue:gone"]);
    expect(plan.kept).toBe(1);
  });

  it("caps a run, deletes first, nearest dates next, and counts the rest as deferred", () => {
    const entries = Array.from({ length: 5 }, (_, n) => entry({ key: `issue:${n}`, startDay: `2026-12-1${5 - n}`, endDay: `2026-12-1${5 - n}` }));
    const gone = entry({ key: "issue:gone" });
    const plan = planSync(entries, [mapping(gone)], "2026-11-01", 3);
    expect(plan.deletes).toHaveLength(1);
    expect(plan.creates.map((c) => c.startDay)).toEqual(["2026-12-11", "2026-12-12"]);
    expect(plan.deferred).toBe(3);
  });

  it("a payload change re-sends (hash covers what is shown)", () => {
    const e = entry();
    expect(contentHash(e)).toBe(contentHash({ ...e, updatedAt: new Date() }));
    expect(contentHash(e)).not.toBe(contentHash({ ...e, startTime: "09:00" }));
  });
});

describe("provider payloads", () => {
  it("Google: all-day uses date with an exclusive end; timed uses Eastern time", () => {
    expect(googleEventBody(entry())).toMatchObject({ start: { date: "2026-12-09" }, end: { date: "2026-12-10" }, transparency: "transparent" });
    expect(googleEventBody(entry({ startTime: "14:00", endTime: "15:00" }))).toMatchObject({ start: { dateTime: "2026-12-09T14:00:00", timeZone: "America/New_York" } });
  });

  it("Microsoft: all-day spans midnight to midnight, shown as free", () => {
    expect(graphEventBody(entry())).toMatchObject({ isAllDay: true, showAs: "free", start: { dateTime: "2026-12-09T00:00:00" }, end: { dateTime: "2026-12-10T00:00:00" } });
  });
});

describe("providers", () => {
  it("is not set up without both environment variables", () => {
    expect(providerEnv("google", {})).toBeNull();
    expect(providerEnv("microsoft", { MICROSOFT_CALENDAR_CLIENT_ID: "id" })).toBeNull();
    expect(providerEnv("microsoft", { MICROSOFT_CALENDAR_CLIENT_ID: "id", MICROSOFT_CALENDAR_CLIENT_SECRET: "s" })).toEqual({ clientId: "id", clientSecret: "s", tenant: "common" });
  });

  it("signs and checks the OAuth state", () => {
    const token = signSyncState({ provider: "google", organizationId: "o", orgSlug: "acme", userId: "u" }, "secret-secret-secret", 1000);
    expect(verifySyncState(token, "secret-secret-secret", 2000)).toMatchObject({ provider: "google", orgSlug: "acme" });
    expect(verifySyncState(token, "another-secret-value", 2000)).toBeNull();
    expect(verifySyncState(token, "secret-secret-secret", 1000 + 16 * 60 * 1000)).toBeNull();
    expect(verifySyncState(`${token}x`, "secret-secret-secret", 2000)).toBeNull();
  });

  it("asks Microsoft for offline calendar access", () => {
    const url = new URL(authUrl("microsoft", { clientId: "id", clientSecret: "s", tenant: "common" }, { redirectUri: "https://app.example.com/cb", state: "st", codeChallenge: "ch" }));
    expect(url.pathname).toBe("/common/oauth2/v2.0/authorize");
    expect(url.searchParams.get("code_challenge")).toBe("ch");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("scope")).toContain("Calendars.ReadWrite");
    expect(url.searchParams.get("scope")).toContain("offline_access");
  });

  it("uses PKCE S256 and sends the verifier with the code", async () => {
    const { verifier, challenge } = pkcePair();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    // base64url(sha256(verifier)), no padding (worked out separately).
    expect(pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUlnJXOAwrdXCxMtjNQhs")).toBe("zZML63kzdGkaYyl4jWVI-W92nqDxlMp8viOJFmq5eb0");
    expect(challenge).toBe(pkceChallenge(verifier));
    const url = new URL(authUrl("google", { clientId: "id", clientSecret: "s", tenant: "common" }, { redirectUri: "https://app.example.com/cb", state: "st", codeChallenge: challenge }));
    expect(url.searchParams.get("code_challenge")).toBe(challenge);
    let sent = "";
    const fetchImpl: FetchLike = async (_url, init) => {
      sent = init?.body ?? "";
      return { ok: true, status: 200, json: async () => ({ access_token: "a", refresh_token: "r", expires_in: 3600 }), text: async () => "" };
    };
    await exchangeCode(fetchImpl, "google", { clientId: "id", clientSecret: "s", tenant: "common" }, { code: "c", redirectUri: "https://app.example.com/cb", codeVerifier: verifier });
    expect(new URLSearchParams(sent).get("code_verifier")).toBe(verifier);
  });

  it("creates remote events with a stable id, so a repeated run does not duplicate them", async () => {
    expect(googleEventId("k")).toBe(googleEventId("k"));
    expect(googleEventId("k")).not.toBe(googleEventId("k2"));
    expect(googleEventId("k")).toMatch(/^[0-9a-f]{64}$/);
    expect(graphTransactionId("k")).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    const calls: { method?: string; url: string; body?: string }[] = [];
    let first = true;
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ method: init?.method, url, body: init?.body });
      if (init?.method === "POST" && first) {
        first = false;
        return { ok: false, status: 409, json: async () => ({}), text: async () => '{"error":{"message":"duplicate"}}' };
      }
      return { ok: true, status: 200, json: async () => ({ id: googleEventId("k") }), text: async () => "" };
    };
    const id = await calendarClient(fetchImpl, "google", "t").createEvent("cal", entry(), "k");
    expect(id).toBe(googleEventId("k"));
    expect(JSON.parse(calls[0]!.body!).id).toBe(googleEventId("k"));
    expect(calls[1]!.method).toBe("PUT");
    expect(calls[1]!.url).toContain(`/events/${googleEventId("k")}`);
    const graphCalls: string[] = [];
    const graphFetch: FetchLike = async (_url, init) => {
      graphCalls.push(init?.body ?? "");
      return { ok: true, status: 201, json: async () => ({ id: "m1" }), text: async () => "" };
    };
    await calendarClient(graphFetch, "microsoft", "t").createEvent("cal", entry(), "k");
    expect(JSON.parse(graphCalls[0]!).transactionId).toBe(graphTransactionId("k"));
  });

  it("reads Retry-After from a 429", async () => {
    const fetchImpl: FetchLike = async () => ({ ok: false, status: 429, headers: { get: (n: string) => (n === "retry-after" ? "120" : null) }, json: async () => ({}), text: async () => "" });
    await expect(calendarClient(fetchImpl, "google", "t").deleteEvent("cal", "ev")).rejects.toMatchObject({ status: 429, retryAfterSeconds: 120 });
  });

  it("treats an event already deleted remotely as gone, and reports a missing one on update", async () => {
    const calls: string[] = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push(`${init?.method} ${url}`);
      return { ok: false, status: 410, json: async () => ({}), text: async () => "" };
    };
    const client = calendarClient(fetchImpl, "google", "t");
    await expect(client.deleteEvent("cal", "ev")).resolves.toBeUndefined();
    await expect(client.updateEvent("cal", "ev", entry())).resolves.toBe(false);
    expect(calls[0]).toBe("DELETE https://www.googleapis.com/calendar/v3/calendars/cal/events/ev");
  });
});
