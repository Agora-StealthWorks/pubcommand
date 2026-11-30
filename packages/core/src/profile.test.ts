import { describe, expect, it } from "vitest";
import { avatarProblem, cleanPosition, cleanProfileSocials, cleanSocialValue, primaryOrganizationFor, profileInitials, readProfileSocials, sniffAvatar } from "./profile";

describe("profile rules", () => {
  it("cleans the position", () => {
    expect(cleanPosition("  Senior   Copywriter ")).toEqual({ position: "Senior Copywriter", error: null });
    expect(cleanPosition("   ").position).toBeNull();
    expect(cleanPosition("x".repeat(81)).error).toMatch(/shorter/);
  });

  it("turns handles into links and checks the site", () => {
    expect(cleanSocialValue("x", "@stephen_p").value).toBe("https://x.com/stephen_p");
    expect(cleanSocialValue("x", "https://twitter.com/abc").value).toBe("https://twitter.com/abc");
    expect(cleanSocialValue("x", "https://evil.example.com/abc").error).toMatch(/x\.com/);
    expect(cleanSocialValue("linkedin", "linkedin.com/in/someone").value).toBe("https://linkedin.com/in/someone");
    expect(cleanSocialValue("youtube", "@channel").value).toBe("https://www.youtube.com/@channel");
    expect(cleanSocialValue("website", "example.com").value).toBe("https://example.com/");
    expect(cleanSocialValue("website", "javascript:alert(1)").error).toBeTruthy();
    expect(cleanSocialValue("website", "handle").error).toBeTruthy();
    expect(cleanSocialValue("website", "https://user:pw@example.com").error).toBeTruthy();
    expect(cleanSocialValue("instagram", "").value).toBeNull();
  });

  it("cleans a whole form and reads stored JSON safely", () => {
    expect(cleanProfileSocials({ x: "@a", website: "", linkedin: "  " })).toEqual({ socials: { x: "https://x.com/a" }, error: null });
    expect(cleanProfileSocials({ facebook: "https://x.com/a" }).error).toMatch(/Facebook/);
    expect(readProfileSocials({ x: "https://x.com/a", website: "javascript:alert(1)", other: "https://e.com" })).toEqual({ x: "https://x.com/a" });
    expect(readProfileSocials(null)).toEqual({});
    expect(readProfileSocials(["x"])).toEqual({});
  });

  it("sniffs avatar types and sizes", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(sniffAvatar(png)).toBe("image/png");
    expect(sniffAvatar(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffAvatar(new TextEncoder().encode("RIFF1234WEBPVP8 "))).toBe("image/webp");
    expect(sniffAvatar(new TextEncoder().encode("<svg></svg>"))).toBeNull();
    expect(avatarProblem(new Uint8Array())).toMatch(/Choose/);
    expect(avatarProblem(new TextEncoder().encode("GIF89a......"))).toMatch(/PNG/);
    expect(avatarProblem(new Uint8Array(600 * 1024).fill(0xff))).toMatch(/512 KB/);
    expect(avatarProblem(png)).toBeNull();
  });

  it("initials and primary organization", () => {
    expect(profileInitials("Stephen Prior")).toBe("SP");
    expect(profileInitials("Ana María de la Cruz")).toBe("AC");
    expect(profileInitials("cher")).toBe("C");
    expect(profileInitials(null, "jo@example.com")).toBe("J");
    expect(profileInitials(null, null)).toBe("?");
    expect(primaryOrganizationFor("a", ["a", "b"])).toBe("a");
    expect(primaryOrganizationFor("c", ["a", "b"])).toBeNull();
    expect(primaryOrganizationFor(null, ["a"])).toBeNull();
  });
});
