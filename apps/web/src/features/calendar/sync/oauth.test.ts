import { describe, expect, it } from "vitest";
import { oauthCookieOptions, openOAuthCookie, sealOAuthCookie, useNonceOnce } from "./oauth";

const SECRET = "calendar-oauth-test-secret-0123456789";

describe("calendar sync OAuth cookie", () => {
  it("seals the nonce, PKCE verifier and redirect address, and opens only with the same secret", () => {
    const sealed = sealOAuthCookie({ nonce: "n1", verifier: "secret-verifier-value", redirectUri: "https://app.example.com/api/calendar/sync/callback" }, SECRET);
    expect(sealed).not.toContain("secret-verifier-value");
    expect(openOAuthCookie(sealed, SECRET)).toEqual({ nonce: "n1", verifier: "secret-verifier-value", redirectUri: "https://app.example.com/api/calendar/sync/callback" });
    expect(openOAuthCookie(sealed, "another-secret-another-secret-0000")).toBeNull();
    expect(openOAuthCookie(undefined, SECRET)).toBeNull();
    expect(openOAuthCookie("garbage", SECRET)).toBeNull();
  });

  it("is httpOnly, short-lived and sent only to the callback", () => {
    expect(oauthCookieOptions(true)).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax", path: "/api/calendar/sync/callback", maxAge: 900 });
  });

  it("accepts each nonce once", () => {
    const nonce = `n-${Math.random()}`;
    expect(useNonceOnce(nonce)).toBe(true);
    expect(useNonceOnce(nonce)).toBe(false);
  });
});
