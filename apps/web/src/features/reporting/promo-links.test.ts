import { describe, expect, it } from "vitest";
import { linkKeys, promoHref } from "./promo-links";

/** Reporting's ◆: every launched promo across PubCommand (promoHref is pure; drafts are left out in SQL). */
const row = { promoId: "p1", organizationId: "owner", ownership: "internal" };

describe("promoHref", () => {
  it("opens the promo record for the console and for the owner", () => {
    expect(promoHref(row, null)).toBe("/promo-studio/p1");
    expect(promoHref(row, "owner")).toBe("/promo-studio/p1");
  });

  it("opens another organization's promo on its shared page, a staff capture on the market page", () => {
    expect(promoHref(row, "viewer")).toBe("/promo-studio/shared/p1");
    expect(promoHref({ ...row, ownership: "external" }, "viewer")).toBe("/promo-studio/market/p1");
  });

  it("matches codes the way Reporting does", () => {
    expect(linkKeys(["IMCBLACK26 - 1", "imcblack26-1", "0", ""])).toEqual(["IMCBLACK261"]);
  });
});
