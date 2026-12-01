import { describe, expect, it } from "vitest";
import { explainPromoAnalyzerBlock, type PromoAnalyzerState } from "./promo-analyzer-access";

const base = (over: Partial<PromoAnalyzerState["app"]> = {}, rest: Partial<PromoAnalyzerState> = {}): PromoAnalyzerState => ({
  organizationName: "Banyan Hill",
  app: { globallyDisabled: false, allowed: true, choice: "PLAN", orgSwitchedOff: false, ...over },
  canWrite: true,
  links: { consoleApps: null, consoleOrg: null, settingsApps: null, settingsUsers: null },
  ...rest,
});

describe("why Promo Analyzer is closed", () => {
  it("is open with the app and promo.write", () => {
    expect(explainPromoAnalyzerBlock(base())).toBeNull();
  });

  it("names a staff block and where staff turn it on, linking only for staff who can", () => {
    const blocked = explainPromoAnalyzerBlock(base({ allowed: false, choice: "BLOCKED" }));
    expect(blocked?.message).toContain("PubCommand staff have blocked Promo Analyzer for Banyan Hill");
    expect(blocked?.message).toContain("Console → Organizations → Banyan Hill → Apps");
    expect(blocked?.fix).toBeNull();
    const staff = explainPromoAnalyzerBlock(base({ allowed: false, choice: "BLOCKED" }, { links: { consoleApps: null, consoleOrg: "https://admin.x/orgs/1#apps", settingsApps: "/settings/modules", settingsUsers: null } }));
    expect(staff?.fix).toEqual({ href: "https://admin.x/orgs/1#apps", label: "Turn Promo Analyzer on for Banyan Hill" });
  });

  it("says when the app is not on the plan", () => {
    expect(explainPromoAnalyzerBlock(base({ allowed: false }))?.message).toContain("not on Banyan Hill's plan");
  });

  it("points org admins to Settings → Apps when the organization switched it off", () => {
    const off = explainPromoAnalyzerBlock(base({ orgSwitchedOff: true }, { links: { consoleApps: null, consoleOrg: null, settingsApps: "/settings/modules", settingsUsers: null } }));
    expect(off?.message).toContain("Settings → Apps");
    expect(off?.fix?.href).toBe("/settings/modules");
  });

  it("names the permission when the app is on but the person cannot write", () => {
    expect(explainPromoAnalyzerBlock(base({}, { canWrite: false }))?.message).toContain("promo.write");
  });

  it("says when it is off for everyone first", () => {
    expect(explainPromoAnalyzerBlock(base({ globallyDisabled: true, allowed: false, choice: "BLOCKED" }))?.message).toContain("every organization");
  });
});
