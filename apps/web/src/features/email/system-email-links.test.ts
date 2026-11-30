import { describe, expect, it } from "vitest";
import { passwordResetLinkOrigin, systemEmailFrom } from "@/lib/mail";

describe("system email From header and reset links", () => {
  it("sends system emails from the From name set in Admin → Emails", () => {
    const env = { EMAIL_FROM: "Old Name <login@pubcommand.com>" };
    expect(systemEmailFrom({}, env)).toBe('"PubCommand" <login@pubcommand.com>');
    expect(systemEmailFrom({ layout: { fromName: "PubCommand Support" } }, env)).toBe('"PubCommand Support" <login@pubcommand.com>');
  });

  it("never sends password reset links to the admin host or a host PubCommand does not own", () => {
    expect(passwordResetLinkOrigin("https://admin.pubcommand.com", "pubcommand.com")).toBe("https://app.pubcommand.com");
    expect(passwordResetLinkOrigin("https://app.pubcommand.com", "pubcommand.com")).toBe("https://app.pubcommand.com");
    expect(passwordResetLinkOrigin("https://oxford.pubcommand.com", "pubcommand.com")).toBe("https://oxford.pubcommand.com");
    expect(passwordResetLinkOrigin("https://evil.example.com", "pubcommand.com")).toBe("https://app.pubcommand.com");
    expect(passwordResetLinkOrigin("https://pubcommand.com", "pubcommand.com")).toBe("https://app.pubcommand.com");
  });
});
