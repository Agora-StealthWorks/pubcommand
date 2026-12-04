import { describe, expect, it } from "vitest";
import type { AccessSubject } from "@pubcommand/core";
import { canCalendarSettings } from "./calendar-access";

/** The Calendar settings rule shared by Settings → Calendar, the planner's links and set_publishing_schedule. */
const ORG = "22222222-2222-4222-8222-222222222222";
const BRAND = "11111111-1111-4111-8111-111111111111";

function subject(grants: string[], over: Partial<AccessSubject> = {}): AccessSubject {
  return {
    userId: "u",
    organizationId: ORG,
    roleId: "r",
    membershipBrandId: null,
    membershipWorkspaceId: null,
    grants: grants.map((permission) => ({ permission, effect: "allow" as const, brandId: null, workspaceId: null, roleId: "r" })),
    exclusions: [],
    entitledModuleIds: ["editorial", "settings"],
    permissionModules: { "editorial.settings": "editorial", "editorial.read": "editorial", "settings.manage": "settings" },
    ...over,
  };
}

describe("canCalendarSettings", () => {
  it("is true for Settings managers and Calendar settings", () => {
    expect(canCalendarSettings(subject(["settings.manage"]), ORG)).toBe(true);
    expect(canCalendarSettings(subject(["editorial.settings"]), ORG)).toBe(true);
    expect(canCalendarSettings(subject(["editorial.read"]), ORG)).toBe(false);
  });

  it("is false when the Calendar app is off", () => {
    expect(canCalendarSettings(subject(["settings.manage", "editorial.settings"], { entitledModuleIds: ["settings"] }), ORG)).toBe(false);
  });

  it("is false for a member limited to one brand", () => {
    expect(canCalendarSettings(subject(["settings.manage", "editorial.settings"], { membershipBrandId: BRAND }), ORG)).toBe(false);
  });
});
