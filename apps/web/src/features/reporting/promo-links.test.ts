import { describe, expect, it } from "vitest";
import { linkKeys, promoHref } from "./promo-links";

/** Reporting's ◆: every launched promo the viewer can open, across PubCommand (promoHref is pure; drafts are left out in SQL). */
const row = { promoId: "p1", organizationId: "owner", ownership: "internal", visibility: null as string | null, shares: true };

describe("promoHref", () => {
  it("opens the promo record for the console and for the owner", () => {
    expect(promoHref({ ...row, visibility: "platform" }, null, true)).toBe("/promo-studio/p1");
    expect(promoHref({ ...row, visibility: "organization" }, "owner", true)).toBe("/promo-studio/p1");
  });

  it("shows another organization's promo on its shared page, a staff capture on the market page", () => {
    expect(promoHref(row, "viewer", true)).toBe("/promo-studio/shared/p1");
    expect(promoHref({ ...row, visibility: "all" }, "viewer", true)).toBe("/promo-studio/shared/p1");
    expect(promoHref({ ...row, ownership: "external" }, "viewer", false)).toBe("/promo-studio/market/p1");
  });

  it("hides promos the viewer cannot open", () => {
    expect(promoHref({ ...row, visibility: "platform" }, "owner", true)).toBeNull();
    expect(promoHref({ ...row, visibility: "organization" }, "viewer", true)).toBeNull();
    expect(promoHref({ ...row, shares: false }, "viewer", true)).toBeNull();
    expect(promoHref(row, "viewer", false)).toBeNull();
  });

  it("matches codes the way Reporting does", () => {
    expect(linkKeys(["IMCBLACK26 - 1", "imcblack26-1", "0", ""])).toEqual(["IMCBLACK261"]);
  });
});
