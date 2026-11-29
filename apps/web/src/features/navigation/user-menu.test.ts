import { describe, expect, it } from "vitest";
import { buildUserMenu } from "./user-menu";

const user = { id: "11111111-1111-4111-8111-111111111111", name: "Pat Writer", email: "pat@example.com", avatarVersion: null };

describe("user menu", () => {
  it("links Your settings, Downloads and Support on the app host, and home with ?home=1", () => {
    const model = buildUserMenu({ user, rootDomain: "pubcommand.com", requestHost: "example-gazette.pubcommand.com" });
    expect(model.links.map((link) => [link.label, link.href])).toEqual([
      ["Your settings", "https://app.pubcommand.com/account"],
      ["Downloads", "https://app.pubcommand.com/downloads"],
      ["Support", "https://app.pubcommand.com/support"],
    ]);
    expect(model.homeHref).toBe("https://app.pubcommand.com/?home=1");
    expect(model.avatarSrc).toBeNull();
  });

  it("uses local links in development and versions the picture URL", () => {
    const model = buildUserMenu({ user: { ...user, avatarVersion: 1700 }, rootDomain: "localhost", requestHost: "localhost:3000" });
    expect(model.links[0]!.href).toBe("http://localhost:3000/account?site=app");
    expect(model.homeHref).toBe("http://localhost:3000/?home=1&site=app");
    expect(model.avatarSrc).toBe(`/api/avatar/${user.id}?v=1700`);
  });
});
