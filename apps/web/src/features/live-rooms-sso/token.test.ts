import { createHash, createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { CHATROOM_ROLES, chatroomRoleLabel, isChatroomRole } from "./roles";
import { allowedReturnUrl, buildStaffPayload, escapeHtml, signStaffToken, staffDisplayName, verifyStaffToken } from "./token";

const ROOMS_TOKEN = "test-rooms-token-0123456789";
// Computed independently with openssl: base64url(payload) "." base64url(HMAC-SHA256(key = hex SHA-256("staff-sso:" + token) as a string, body)).
const KNOWN_TOKEN =
  "eyJ2IjoxLCJzdWIiOiIxMTExMTExMS0xMTExLTQxMTEtODExMS0xMTExMTExMTExMTEiLCJuYW1lIjoiUGF0IiwicGhvdG9VcmwiOm51bGwsInJvbGVzIjpbeyJicmFuZFJlZiI6IjIyMjIyMjIyLTIyMjItNDIyMi04MjIyLTIyMjIyMjIyMjIyMiIsInJvbGUiOiJob3N0In1dLCJpYXQiOjE3NjUwMDAwMDAsImV4cCI6MTc2NTAwMDEyMCwibm9uY2UiOiJBQUFBQUFBQUFBQUFBQUFBQUFBQUFBIn0" +
  ".IVJs7sgRaLXtSG55dxIh9LhugqwYeSE-uXylGumTzY4";

const knownPayload = () =>
  buildStaffPayload({
    userId: "11111111-1111-4111-8111-111111111111",
    name: "Pat",
    photoUrl: null,
    roles: [{ brandRef: "22222222-2222-4222-8222-222222222222", role: "host" }],
    now: new Date(1765000000 * 1000),
    nonce: "AAAAAAAAAAAAAAAAAAAAAA",
  });

describe("staff sign-in token", () => {
  it("matches a known vector", () => {
    expect(signStaffToken(knownPayload(), ROOMS_TOKEN)).toBe(KNOWN_TOKEN);
  });

  it("signs the base64url payload string with SHA-256('staff-sso:' + token) as the key", () => {
    const token = signStaffToken(knownPayload(), ROOMS_TOKEN);
    const [body, signature] = token.split(".");
    // Exactly Webinar Rooms' ssoKey() + readSsoToken() (src/lib/staff.ts).
    const key = createHash("sha256").update(`staff-sso:${ROOMS_TOKEN}`).digest("hex");
    expect(signature).toBe(createHmac("sha256", key).update(body!).digest("base64url"));
    expect(JSON.parse(Buffer.from(body!, "base64url").toString("utf8"))).toEqual({
      v: 1,
      sub: "11111111-1111-4111-8111-111111111111",
      name: "Pat",
      photoUrl: null,
      roles: [{ brandRef: "22222222-2222-4222-8222-222222222222", role: "host" }],
      iat: 1765000000,
      exp: 1765000120,
      nonce: "AAAAAAAAAAAAAAAAAAAAAA",
    });
  });

  it("verifies its own tokens and refuses tampering or another key", () => {
    const token = signStaffToken(buildStaffPayload({ userId: "u", name: "N", photoUrl: "https://app.example.com/api/avatar/u", roles: [] }), ROOMS_TOKEN);
    expect(verifyStaffToken(token, ROOMS_TOKEN)?.sub).toBe("u");
    expect(verifyStaffToken(token, "another-token-0123456789")).toBeNull();
    const [body, signature] = token.split(".");
    const forged = base64Edit(body!);
    expect(verifyStaffToken(`${forged}.${signature}`, ROOMS_TOKEN)).toBeNull();
    expect(verifyStaffToken(`${token}.x`, ROOMS_TOKEN)).toBeNull();
  });

  it("gives each token a fresh 16-byte nonce and a 120 second life", () => {
    const a = buildStaffPayload({ userId: "u", name: "N", photoUrl: null, roles: [] });
    const b = buildStaffPayload({ userId: "u", name: "N", photoUrl: null, roles: [] });
    expect(a.nonce).not.toBe(b.nonce);
    expect(Buffer.from(a.nonce, "base64url")).toHaveLength(16);
    expect(a.exp - a.iat).toBe(120);
  });
});

describe("return address", () => {
  const rooms = "https://watch.example.org";
  it("accepts only the exact Live Rooms origin", () => {
    expect(allowedReturnUrl("https://watch.example.org/r/abc?x=1", rooms)).toBe("https://watch.example.org/r/abc?x=1");
    expect(allowedReturnUrl("https://watch.example.org", rooms)).toBe("https://watch.example.org/");
    expect(allowedReturnUrl("https://watch.example.org.evil.com/r/abc", rooms)).toBeNull();
    expect(allowedReturnUrl("https://evil.com/?https://watch.example.org", rooms)).toBeNull();
    expect(allowedReturnUrl("http://watch.example.org/r/abc", rooms)).toBeNull();
    expect(allowedReturnUrl("https://watch.example.org:8443/r", rooms)).toBeNull();
    expect(allowedReturnUrl("https://user@watch.example.org/r", rooms)).toBeNull();
    expect(allowedReturnUrl("//watch.example.org/r", rooms)).toBeNull();
    expect(allowedReturnUrl("javascript:alert(1)", rooms)).toBeNull();
    expect(allowedReturnUrl("", rooms)).toBeNull();
    expect(allowedReturnUrl(null, rooms)).toBeNull();
  });

  it("accepts any brand's room address, exactly", () => {
    const origins = ["https://watch.example.org", "https://live.pubcommand.com", "https://live.brand.com"];
    expect(allowedReturnUrl("https://live.brand.com/r/outlook", origins)).toBe("https://live.brand.com/r/outlook");
    expect(allowedReturnUrl("https://live.pubcommand.com/s/abc", origins)).toBe("https://live.pubcommand.com/s/abc");
    expect(allowedReturnUrl("https://watch.example.org/r/a", origins)).toBe("https://watch.example.org/r/a");
    expect(allowedReturnUrl("https://live.brand.com.evil.com/r/a", origins)).toBeNull();
    expect(allowedReturnUrl("https://evil.live.brand.com/r/a", origins)).toBeNull();
    expect(allowedReturnUrl("http://live.brand.com/r/a", origins)).toBeNull();
    expect(allowedReturnUrl("https://other.com/r/a", origins)).toBeNull();
    expect(allowedReturnUrl("https://live.brand.com/r/a", [])).toBeNull();
    expect(allowedReturnUrl("https://live.brand.com/r/a", ["not a url"])).toBeNull();
  });
});

describe("helpers", () => {
  it("names people by name, else the email's local part", () => {
    expect(staffDisplayName(" Pat Lee ", "pat@example.com")).toBe("Pat Lee");
    expect(staffDisplayName(null, "pat@example.com")).toBe("pat");
  });
  it("escapes HTML", () => {
    expect(escapeHtml(`"><script>&'`)).toBe("&quot;&gt;&lt;script&gt;&amp;&#39;");
  });
  it("lists the chat roles", () => {
    expect(CHATROOM_ROLES).toEqual(["none", "moderator", "host", "admin", "guest_expert"]);
    expect(isChatroomRole("host")).toBe(true);
    expect(isChatroomRole("owner")).toBe(false);
    expect(chatroomRoleLabel("guest_expert")).toBe("Guest expert");
    expect(chatroomRoleLabel("bogus")).toBe("None");
  });
});

function base64Edit(body: string): string {
  const json = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { sub: string };
  json.sub = "someone-else";
  return Buffer.from(JSON.stringify(json)).toString("base64url");
}

describe("silent sign-in helpers", () => {
  it("sends non-staff back with staff=none and builds silent room links", async () => {
    const { withStaffNone, staffRoomHref } = await import("./token");
    expect(withStaffNone("https://watch.example.org/r/outlook")).toBe("https://watch.example.org/r/outlook?staff=none");
    expect(withStaffNone("https://watch.example.org/r/outlook?ref=x")).toBe("https://watch.example.org/r/outlook?ref=x&staff=none");
    expect(staffRoomHref("https://watch.example.org/r/a b")).toBe("/api/live-rooms/staff-sign-in?silent=1&return=https%3A%2F%2Fwatch.example.org%2Fr%2Fa%20b");
  });
});

describe("chat labels", () => {
  it("accepts up to 24 characters and refuses markup", async () => {
    const { cleanChatroomLabel } = await import("./roles");
    expect(cleanChatroomLabel("  The   Publisher ")).toBe("The Publisher");
    expect(cleanChatroomLabel("")).toBe("");
    expect(cleanChatroomLabel("x".repeat(25))).toBeNull();
    expect(cleanChatroomLabel("<b>Host</b>")).toBeNull();
  });
});
