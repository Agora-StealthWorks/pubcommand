import { describe, expect, it } from "vitest";
import { inviteEmail, passwordResetEmail, renderEmailLayout, renderSystemEmail } from "./email-layout";
import { parseSystemEmailLogoWidth, parseSystemEmailOverrides, SYSTEM_EMAIL_LOGO_WIDTH, systemEmailLogoWidth } from "./system-emails";

describe("email layout", () => {
  it("escapes every value and keeps the link in both versions", () => {
    const email = renderEmailLayout({
      senderName: "Free <Market>",
      logoUrl: "https://example.com/logo.png?a=1&b=2",
      heading: "Hi & welcome",
      paragraphs: ["Line <one>"],
      button: { label: "Go", url: "https://example.com/x?token=abc&next=%2Fmy", color: "#123456" },
      footnote: "Ignore \"this\"",
    });
    expect(email.html).toContain("Free &lt;Market&gt;");
    expect(email.html).toContain("Hi &amp; welcome");
    expect(email.html).toContain("Line &lt;one&gt;");
    expect(email.html).toContain("token=abc&amp;next=%2Fmy");
    expect(email.html).toContain("logo.png?a=1&amp;b=2");
    expect(email.html).toContain("background:#123456");
    expect(email.text).toContain("Go: https://example.com/x?token=abc&next=%2Fmy");
    expect(email.text).toContain("Line <one>");
    expect(email.text).not.toContain("<p");
  });

  it("uses the sender name when there is no logo, and refuses unsafe URLs and colors", () => {
    const email = renderEmailLayout({
      senderName: "Site",
      logoUrl: "javascript:alert(1)",
      heading: "H",
      paragraphs: [],
      button: { label: "Go", url: "javascript:alert(1)", color: "red;x:y" },
    });
    expect(email.html).not.toContain("<img");
    expect(email.html).not.toContain("javascript:");
    expect(email.html).toContain(">Site</span>");
    expect(email.html).toContain("background:#7C3AED");
  });

  it("builds the PubCommand reset email with the logo and the exact subject", () => {
    const email = passwordResetEmail({ link: "https://app.pubcommand.com/reset-password?token=t", logoUrl: "https://app.pubcommand.com/brand/logo-light.png", minutes: 30 });
    expect(email.subject).toBe("Reset your PubCommand password");
    expect(email.html).toContain('src="https://app.pubcommand.com/brand/logo-light.png"');
    expect(email.html).toContain("30 minutes");
    expect(email.text).toContain("https://app.pubcommand.com/reset-password?token=t");
    expect(email.text).not.toMatch(/sign-in link/i);
  });

  it("puts the black Agora StealthWorks bar under the PubCommand masthead, and names the owner in the footer", () => {
    const email = passwordResetEmail({ link: "https://app.pubcommand.com/reset-password?token=t", origin: "https://app.pubcommand.com", minutes: 30 });
    const bar = email.html.indexOf("agora-stealthworks-white.png");
    const masthead = email.html.indexOf("logo-light.png");
    expect(bar).toBeGreaterThan(-1);
    expect(masthead).toBeGreaterThan(-1);
    expect(bar).toBeGreaterThan(masthead);
    expect(email.html).toContain("background:#000000");
    expect(email.html).toContain('alt="By Agora StealthWorks"');
    expect(email.html).toContain("PubCommand by Agora StealthWorks");
    expect(email.text).toContain("PubCommand by Agora StealthWorks");
  });

  it("uses staff edits, fills placeholders, and keeps the real link", () => {
    const email = inviteEmail({
      link: "https://acme.pubcommand.com/api/auth/magic-link/verify?token=abc",
      origin: "https://acme.pubcommand.com",
      organizationName: "Acme <News>",
      overrides: { invite_organization: { subject: "Welcome to {organization}", body: "First.\n\nSecond\nline.", buttonLabel: "Let me in" } },
    });
    expect(email.subject).toBe("Welcome to Acme <News>");
    expect(email.html).toContain("Acme &lt;News&gt;");
    expect(email.html).toContain(">First.</p>");
    expect(email.html).toContain(">Second line.</p>");
    expect(email.html).toContain("Let me in");
    // Fields left alone keep the default.
    expect(email.html).toContain("Join Acme &lt;News&gt; on PubCommand");
    expect(email.text).toContain("Let me in: https://acme.pubcommand.com/api/auth/magic-link/verify?token=abc");
  });

  it("uses the staff invite when there is no organization", () => {
    expect(inviteEmail({ link: "https://admin.pubcommand.com/x", origin: null }).subject).toBe("You're invited to PubCommand");
  });
});

describe("masthead logo width", () => {
  const origin = "https://admin.pubcommand.com";

  it("sizes the PubCommand logo with a width attribute and style (Outlook reads the attribute)", () => {
    const email = renderSystemEmail("sign_in", { link: `${origin}/x`, origin });
    expect(email.html).toContain(`width="${SYSTEM_EMAIL_LOGO_WIDTH.default}"`);
    expect(email.html).toContain(`width:${SYSTEM_EMAIL_LOGO_WIDTH.default}px;max-width:100%;height:auto`);
    // Larger than the old 36px-tall logo (512 × 127 → about 145px wide).
    expect(SYSTEM_EMAIL_LOGO_WIDTH.default).toBeGreaterThan(145);
  });

  it("uses the saved width, kept in range", () => {
    expect(renderSystemEmail("sign_in", { link: `${origin}/x`, origin, overrides: { layout: { logoWidth: 320 } } }).html).toContain('width="320"');
    expect(systemEmailLogoWidth({ layout: { logoWidth: 9000 } })).toBe(SYSTEM_EMAIL_LOGO_WIDTH.max);
    expect(systemEmailLogoWidth({ layout: { logoWidth: 10 } })).toBe(SYSTEM_EMAIL_LOGO_WIDTH.min);
    expect(systemEmailLogoWidth(null)).toBe(SYSTEM_EMAIL_LOGO_WIDTH.default);
  });

  it("reads the stored layout next to the copy, and checks submitted widths", () => {
    expect(parseSystemEmailOverrides({ layout: { logoWidth: 300 }, sign_in: { subject: "Hi" } })).toEqual({ layout: { logoWidth: 300 }, sign_in: { subject: "Hi" } });
    expect(parseSystemEmailOverrides({ layout: { logoWidth: "big" } })).toEqual({});
    expect(parseSystemEmailLogoWidth("260")).toBe(260);
    expect(parseSystemEmailLogoWidth("79")).toBeNull();
    expect(parseSystemEmailLogoWidth("401")).toBeNull();
    expect(parseSystemEmailLogoWidth("")).toBeNull();
  });

  it("keeps the old 36px-tall logo when a layout call passes no width", () => {
    const email = renderEmailLayout({ senderName: "S", logoUrl: "https://example.com/l.png", heading: "H", paragraphs: [], button: { label: "Go", url: "https://example.com" } });
    expect(email.html).toContain('height="36"');
  });
});
