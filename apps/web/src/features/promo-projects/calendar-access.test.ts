import { describe, expect, it } from "vitest";
import type { AccessSubject } from "@pubcommand/core";
import { canCalendarSetup, canCalendarSettings } from "./calendar-access";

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

describe("canCalendarSetup (the old Calendar Setup tab's access, now in Settings → Calendar)", () => {
  const perms = { "editorial.settings": "editorial", "editorial.read": "editorial", "editorial.write": "editorial", "settings.manage": "settings" };
  const scope = { organizationId: ORG, brandId: BRAND };
  it("is open to Calendar readers, and to writers for changes, brand-scoped members included", () => {
    expect(canCalendarSetup(subject(["editorial.read"], { permissionModules: perms }), scope)).toBe(true);
    expect(canCalendarSetup(subject(["editorial.read"], { permissionModules: perms }), scope, true)).toBe(false);
    expect(canCalendarSetup(subject(["editorial.read", "editorial.write"], { permissionModules: perms, membershipBrandId: BRAND }), scope, true)).toBe(true);
    expect(canCalendarSetup(subject(["settings.manage"], { permissionModules: perms }), scope)).toBe(false);
  });

  it("is false when the Calendar app is off", () => {
    expect(canCalendarSetup(subject(["editorial.read", "editorial.write"], { permissionModules: perms, entitledModuleIds: ["settings"] }), scope)).toBe(false);
  });
});
