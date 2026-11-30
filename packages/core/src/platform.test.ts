import { describe, expect, it } from "vitest";
import {
  canAccessPlatformConsole,
  decideAdminAccess,
  hasFullPlatformAccess,
  isAssignablePlatformRole,
  platformCan,
  STAFF_TWO_FACTOR_PAUSED,
  staffTwoFactorRequiredBy,
  PLATFORM_PERMISSIONS,
} from "./platform";

describe("platform staff", () => {
  it("gives super admins every platform permission and scopes the other roles", () => {
    expect(platformCan("SUPER_ADMIN", PLATFORM_PERMISSIONS.manageStaff)).toBe(true);
    expect(platformCan("SUPPORT", PLATFORM_PERMISSIONS.impersonate)).toBe(true);
    expect(platformCan("SUPPORT", PLATFORM_PERMISSIONS.manageOrgs)).toBe(true);
    expect(platformCan("SUPPORT", PLATFORM_PERMISSIONS.managePlans)).toBe(false);
    // Billing is retired: view only, no plans.
    expect(platformCan("BILLING", PLATFORM_PERMISSIONS.managePlans)).toBe(false);
    expect(platformCan("BILLING", PLATFORM_PERMISSIONS.viewOrgs)).toBe(true);
    expect(isAssignablePlatformRole("BILLING")).toBe(false);
    expect(isAssignablePlatformRole("SUPPORT")).toBe(true);
    expect(platformCan("BILLING", PLATFORM_PERMISSIONS.manageOrgs)).toBe(false);
    expect(platformCan("BILLING", PLATFORM_PERMISSIONS.suspendOrgs)).toBe(false);
    expect(platformCan("OPS", PLATFORM_PERMISSIONS.manageOrgs)).toBe(true);
    expect(platformCan("OPS", PLATFORM_PERMISSIONS.suspendOrgs)).toBe(true);
    expect(platformCan("OPS", PLATFORM_PERMISSIONS.manageDomains)).toBe(true);
    expect(platformCan("OPS", PLATFORM_PERMISSIONS.manageStaff)).toBe(false);
    expect(platformCan(null, PLATFORM_PERMISSIONS.viewOrgs)).toBe(false);
    for (const permission of Object.values(PLATFORM_PERMISSIONS)) expect(platformCan("ADMIN", permission)).toBe(true);
    expect(hasFullPlatformAccess("ADMIN")).toBe(true);
    expect(hasFullPlatformAccess("SUPER_ADMIN")).toBe(true);
    expect(hasFullPlatformAccess("SUPPORT")).toBe(false);
    expect(hasFullPlatformAccess(null)).toBe(false);
  });

  it("pauses staff two-factor regardless of REQUIRE_STAFF_2FA while the pause is on", () => {
    expect(staffTwoFactorRequiredBy({ REQUIRE_STAFF_2FA: "true" })).toBe(!STAFF_TWO_FACTOR_PAUSED);
    expect(staffTwoFactorRequiredBy({})).toBe(false);
  });

  it("refuses the console without staff, without enrollment, or without a verified session", () => {
    expect(
      canAccessPlatformConsole({
        role: null,
        disabled: false,
        totpConfirmed: true,
        mfaVerified: true,
      }),
    ).toBe(false);
    expect(
      canAccessPlatformConsole({
        role: "SUPER_ADMIN",
        disabled: true,
        totpConfirmed: true,
        mfaVerified: true,
      }),
    ).toBe(false);
    expect(
      canAccessPlatformConsole({
        role: "SUPER_ADMIN",
        disabled: false,
        totpConfirmed: false,
        mfaVerified: false,
      }),
    ).toBe(false);
    expect(
      canAccessPlatformConsole({
        role: "SUPER_ADMIN",
        disabled: false,
        totpConfirmed: true,
        mfaVerified: false,
      }),
    ).toBe(false);
    expect(
      canAccessPlatformConsole({
        role: "SUPPORT",
        disabled: false,
        totpConfirmed: true,
        mfaVerified: true,
      }),
    ).toBe(true);
  });

  it("lets platform AI agents reach only the MCP server and its OAuth endpoints without a session", () => {
    for (const pathname of ["/api/mcp", "/api/oauth/token", "/api/oauth/register", "/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/api/mcp", "/.well-known/oauth-authorization-server"]) {
      expect(decideAdminAccess({ pathname, hasSession: false, staffRole: null, mfaVerified: false })).toEqual({ type: "allow" });
    }
    // The consent screen and every other page still need a staff session.
    for (const pathname of ["/agents/connect", "/agents", "/api/mcpx", "/api/oauthx", "/.well-known/other"]) {
      expect(decideAdminAccess({ pathname, hasSession: false, staffRole: null, mfaVerified: false })).toEqual({ type: "login" });
    }
  });

  it("lets iSpy's signed image proxy through without a session (the email frame sends no cookies)", () => {
    expect(decideAdminAccess({ pathname: "/api/ispy/img", hasSession: false, staffRole: null, mfaVerified: false })).toEqual({ type: "allow" });
    expect(decideAdminAccess({ pathname: "/api/extension/vidripper/capture", hasSession: false, staffRole: null, mfaVerified: false })).toEqual({ type: "allow" });
    expect(decideAdminAccess({ pathname: "/api/ispy/inbound", hasSession: false, staffRole: null, mfaVerified: false })).toEqual({ type: "login" });
  });

  it("rejects a non-staff session on the admin host and holds staff at 2FA", () => {
    expect(
      decideAdminAccess({ pathname: "/orgs", hasSession: true, staffRole: null, mfaVerified: false }),
    ).toEqual({ type: "refresh" });
    expect(
      decideAdminAccess({ pathname: "/orgs", hasSession: true, staffRole: null, mfaVerified: false, gateRetried: true }),
    ).toEqual({ type: "reject" });
    expect(
      decideAdminAccess({ pathname: "/api/orgs", hasSession: true, staffRole: null, mfaVerified: false }),
    ).toEqual({ type: "reject" });
    expect(
      decideAdminAccess({ pathname: "/orgs", hasSession: false, staffRole: null, mfaVerified: false }),
    ).toEqual({ type: "login" });
    expect(
      decideAdminAccess({ pathname: "/login", hasSession: false, staffRole: null, mfaVerified: false }),
    ).toEqual({ type: "allow" });
    expect(
      decideAdminAccess({ pathname: "/reset-password", hasSession: false, staffRole: null, mfaVerified: false }),
    ).toEqual({ type: "allow" });
    expect(
      decideAdminAccess({ pathname: "/api/auth/password-reset", hasSession: false, staffRole: null, mfaVerified: false }),
    ).toEqual({ type: "allow" });
    expect(
      decideAdminAccess({
        pathname: "/orgs",
        hasSession: true,
        staffRole: "SUPER_ADMIN",
        mfaVerified: false,
      }),
    ).toEqual({ type: "mfa" });
    expect(
      decideAdminAccess({
        pathname: "/2fa",
        hasSession: true,
        staffRole: "SUPER_ADMIN",
        mfaVerified: false,
      }),
    ).toEqual({ type: "allow" });
    expect(
      decideAdminAccess({
        pathname: "/",
        hasSession: true,
        staffRole: "OPS",
        mfaVerified: true,
      }),
    ).toEqual({ type: "allow" });
  });
});

describe("main Brain permission", () => {
  it("is held by SUPER_ADMIN and OPS only", () => {
    expect(platformCan("SUPER_ADMIN", "platform.brain.manage")).toBe(true);
    expect(platformCan("OPS", "platform.brain.manage")).toBe(true);
    expect(platformCan("SUPPORT", "platform.brain.manage")).toBe(false);
    expect(platformCan("BILLING", "platform.brain.manage")).toBe(false);
    expect(platformCan(null, "platform.brain.manage")).toBe(false);
  });
});
