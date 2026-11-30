import { describe, expect, it } from "vitest";
import { renderSystemEmail } from "./email-layout";
import { cleanRichBody, isRichBody, plainBodyToRich, richBodyEmailHtml, richBodyText } from "./email-rich-text";
import { parseSystemEmailFromName, parseSystemEmailOverrides, systemEmailAlign, systemEmailCopyProblem, systemEmailFromName, SYSTEM_EMAILS } from "./system-emails";

describe("system email rich text", () => {
  it("keeps the editor's formatting and alignment", () => {
    const html = '<p style="text-align: center">Hello <strong>there</strong>, <em>friend</em> <u>u</u> <s>s</s></p><ul><li><p>One</p></li><li><p>Two</p></li></ul><p><a target="_blank" rel="noopener" href="https://pubcommand.com/help">Help</a></p>';
    expect(cleanRichBody(html)).toBe(
      '<p style="text-align:center">Hello <strong>there</strong>, <em>friend</em> <u>u</u> <s>s</s></p><ul><li>One</li><li>Two</li></ul><p><a href="https://pubcommand.com/help">Help</a></p>',
    );
  });

  it("drops scripts, event handlers, unsafe links and empty paragraphs", () => {
    const html = '<p onclick="x()">Hi<script>alert(1)</script></p><p><br></p><p><a href="javascript:alert(1)">bad</a> <img src=x onerror=alert(1)></p><style>p{}</style>';
    expect(cleanRichBody(html)).toBe("<p>Hi</p><p>bad </p>");
  });

  it("escapes text, including placeholder values", () => {
    expect(richBodyEmailHtml("<p>Join {organization} &amp; more</p>", (text) => text.replace("{organization}", "<b>Evil</b>"))).toContain(
      "Join &lt;b&gt;Evil&lt;/b&gt; &amp; more",
    );
  });

  it("adds inline styles for email clients", () => {
    const html = richBodyEmailHtml('<p style="text-align:center">Hi</p><ol><li>A</li></ol>');
    expect(html).toMatch(/<p style="margin:0 0 16px;[^"]*;text-align:center">Hi<\/p>/);
    expect(html).toMatch(/<ol style="[^"]+"><li style="[^"]+">A<\/li><\/ol>/);
  });

  it("keeps a list whole when it has a sub-list", () => {
    expect(cleanRichBody("<ol><li><p>a</p><ol><li><p>b</p></li></ol></li><li><p>c</p></li></ol>")).toBe("<ol><li>a<br>b</li><li>c</li></ol>");
  });

  it("checks placeholders in the text even when formatting splits them", () => {
    expect(systemEmailCopyProblem("sign_in", { ...SYSTEM_EMAILS.sign_in.defaults, body: "<p>Hi {organ<strong>ization</strong>}</p>" })).toMatch(/\{organization\}/);
  });

  it("writes a plain-text version", () => {
    expect(richBodyText('<p>Hello <a href="https://x.com/">site</a></p><ol><li>One</li><li>Two</li></ol><p>Line<br>break</p>')).toEqual([
      "Hello site (https://x.com/)",
      "1. One\n2. Two",
      "Line\nbreak",
    ]);
  });

  it("tells rich bodies from plain ones and converts plain ones", () => {
    expect(isRichBody(SYSTEM_EMAILS.sign_in.defaults.body)).toBe(false);
    expect(isRichBody("<p>Hi</p>")).toBe(true);
    expect(plainBodyToRich(["A & B", "C"])).toBe("<p>A &amp; B</p><p>C</p>");
  });

  it("treats a body with only empty paragraphs as empty", () => {
    expect(systemEmailCopyProblem("sign_in", { ...SYSTEM_EMAILS.sign_in.defaults, body: "<p><br></p>" })).toBe("Body can't be empty.");
  });
});

describe("system email layout", () => {
  it("reads the From name and alignment", () => {
    expect(systemEmailFromName({})).toBe("PubCommand");
    expect(parseSystemEmailFromName("  ")).toBe("PubCommand");
    expect(parseSystemEmailFromName("PubCommand Support")).toBe("PubCommand Support");
    expect(parseSystemEmailFromName('Evil" <x@y.com>')).toBeNull();
    const overrides = parseSystemEmailOverrides({ layout: { logoWidth: 200, fromName: "PC Team", align: "center" } });
    expect(overrides.layout).toEqual({ logoWidth: 200, fromName: "PC Team", align: "center" });
    expect(systemEmailAlign(overrides)).toBe("center");
    expect(systemEmailAlign({})).toBe("left");
  });

  it("centres the content and renders a rich body", () => {
    const email = renderSystemEmail("invite_organization", {
      link: "https://app.pubcommand.com/x",
      origin: "https://app.pubcommand.com",
      values: { organization: "Oxford" },
      overrides: { invite_organization: { body: "<p>Welcome to <strong>{organization}</strong></p>" }, layout: { align: "center", fromName: "PC Team" } },
    });
    expect(email.html).toContain("Welcome to <strong>Oxford</strong>");
    expect(email.html).toContain('align="center" cellpadding');
    expect(email.html).toContain('alt="PC Team"');
    expect(email.text).toContain("Welcome to Oxford");
  });
});
