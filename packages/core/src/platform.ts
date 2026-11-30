export const PLATFORM_ROLES = ["SUPER_ADMIN", "ADMIN", "SUPPORT", "BILLING", "OPS"] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

/**
 * The staff roles that can be given today. BILLING is retired (there are no billing staff): it
 * stays in the database type so an old row still reads, but it cannot be chosen and only views.
 */
export const ASSIGNABLE_PLATFORM_ROLES = ["SUPER_ADMIN", "ADMIN", "SUPPORT", "OPS"] as const satisfies readonly PlatformRole[];

export function isAssignablePlatformRole(value: string): value is (typeof ASSIGNABLE_PLATFORM_ROLES)[number] {
  return (ASSIGNABLE_PLATFORM_ROLES as readonly string[]).includes(value);
}

export const PLATFORM_PERMISSIONS = {
  viewOrgs: "platform.orgs.view",
  viewUsers: "platform.users.view",
  manageUsers: "platform.users.manage",
  impersonate: "platform.orgs.impersonate",
  manageOrgs: "platform.orgs.manage",
  managePlans: "platform.plans.manage",
  suspendOrgs: "platform.orgs.suspend",
  manageDomains: "platform.domains.manage",
  manageModules: "platform.modules.manage",
  manageStaff: "platform.staff.manage",
  viewAudit: "platform.audit.view",
  manageJobs: "platform.jobs.manage",
  /** The main Brain: platform-level knowledge, learning provenance and push-down to brands. */
  manageBrain: "platform.brain.manage",
  /** Edit the copy of PubCommand's own system emails (invites, sign-in links, password resets). Super admin only. */
  manageSystemEmails: "platform.emails.manage",
  /** ISpy: the shared publisher registry, inboxes, routing rules, list approvals, reports, access and import. */
  manageIspy: "platform.ispy.manage",
  /** Reporting: Agora sales captured from Google Sheets (read the reports). */
  viewReporting: "platform.reporting.view",
  /** Reporting → Sources: which sheets feed Reporting, column mapping, the history import. Super admin only. */
  manageReporting: "platform.reporting.manage",
  /** Delete, restore and purge organizations, delete accounts, remove domains. Super admin only. */
  deleteData: "platform.data.delete",
} as const;

export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[keyof typeof PLATFORM_PERMISSIONS];

const ALL_PLATFORM_PERMISSIONS: readonly PlatformPermission[] = Object.values(PLATFORM_PERMISSIONS);

const PLATFORM_ROLE_PERMISSIONS: Record<PlatformRole, readonly PlatformPermission[]> = {
  SUPER_ADMIN: ALL_PLATFORM_PERMISSIONS,
  /**
   * Every permission a super admin has. What sets it apart is enforced where staff and accounts
   * change (core/staff.ts): an admin cannot grant super admin, and cannot demote, remove,
   * disable, delete or take over a super admin's account.
   */
  ADMIN: ALL_PLATFORM_PERMISSIONS,
  SUPPORT: [
    PLATFORM_PERMISSIONS.viewOrgs,
    PLATFORM_PERMISSIONS.viewUsers,
    PLATFORM_PERMISSIONS.impersonate,
    PLATFORM_PERMISSIONS.manageOrgs,
    PLATFORM_PERMISSIONS.viewAudit,
  ],
  // Retired: view only. Plans are changed by super admins on an organization's console page.
  BILLING: [PLATFORM_PERMISSIONS.viewOrgs],
  OPS: [
    PLATFORM_PERMISSIONS.viewOrgs,
    PLATFORM_PERMISSIONS.manageOrgs,
    PLATFORM_PERMISSIONS.suspendOrgs,
    PLATFORM_PERMISSIONS.manageDomains,
    PLATFORM_PERMISSIONS.manageModules,
    PLATFORM_PERMISSIONS.viewAudit,
    PLATFORM_PERMISSIONS.manageJobs,
    PLATFORM_PERMISSIONS.manageBrain,
    PLATFORM_PERMISSIONS.manageIspy,
    PLATFORM_PERMISSIONS.viewReporting,
  ],
};

/**
 * Staff two-factor is paused: while true, the console never asks for an authenticator code,
 * even when REQUIRE_STAFF_2FA=true. Set it back to false to let REQUIRE_STAFF_2FA decide again.
 */
export const STAFF_TWO_FACTOR_PAUSED = true;

/** True when staff must pass an authenticator check before the console opens. */
export function staffTwoFactorRequiredBy(env: Readonly<Record<string, string | undefined>>): boolean {
  if (STAFF_TWO_FACTOR_PAUSED) return false;
  return env.REQUIRE_STAFF_2FA === "true";
}

export function isPlatformRole(value: string): value is PlatformRole {
  return (PLATFORM_ROLES as readonly string[]).includes(value);
}

/** Platform staff permissions. Org roles never grant these. */
export function platformCan(role: PlatformRole | null, permission: string): boolean {
  if (!role) return false;
  return PLATFORM_ROLE_PERMISSIONS[role].some((candidate) => candidate === permission);
}

/**
 * Super admins and admins: open every organization without a membership, own platform AI
 * agents, and see the console's super-admin-only pages.
 */
export function hasFullPlatformAccess(role: PlatformRole | null | undefined): boolean {
  return role === "SUPER_ADMIN" || role === "ADMIN";
}

export function platformPermissionsFor(role: PlatformRole): readonly PlatformPermission[] {
  return PLATFORM_ROLE_PERMISSIONS[role];
}

/**
 * Console access requires a platform staff role, an active staff row, confirmed
 * TOTP enrollment, and a session that passed the authenticator challenge.
 * A matching email without a staff row is not enough.
 */
export function canAccessPlatformConsole(input: {
  role: PlatformRole | null;
  disabled: boolean;
  totpConfirmed: boolean;
  mfaVerified: boolean;
}): boolean {
  if (!input.role || input.disabled) return false;
  if (!input.totpConfirmed || !input.mfaVerified) return false;
  return true;
}

export type AdminAccessDecision =
  | { type: "allow" }
  | { type: "login" }
  | { type: "mfa" }
  /** Signed in but the staff pass cookie is missing or expired: re-check staff and reissue it. */
  | { type: "refresh" }
  | { type: "reject" };

function pathIs(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * Middleware decision for admin.{root}. Sessions that are not platform staff
 * are rejected. Staff who have not completed 2FA only reach the enrollment gate.
 */
export function decideAdminAccess(input: {
  pathname: string;
  hasSession: boolean;
  staffRole: PlatformRole | null;
  mfaVerified: boolean;
  /** True when a pass refresh was just attempted, so a failed refresh cannot loop. */
  gateRetried?: boolean;
}): AdminAccessDecision {
  if (pathIs(input.pathname, "/api/auth") || input.pathname === "/api/health") {
    return { type: "allow" };
  }
  // iSpy's email image proxy checks its own signed URLs. The email reader's sandboxed frame
  // sends no cookies, so the images would otherwise be sent to the login page.
  if (input.pathname === "/api/ispy/img") return { type: "allow" };
  // The PubCommand Extension calls its API with its own key (no session cookie).
  if (pathIs(input.pathname, "/api/extension")) return { type: "allow" };
  // Platform AI agents: the MCP server and its OAuth endpoints check their own tokens (no session).
  if (
    pathIs(input.pathname, "/api/mcp") ||
    pathIs(input.pathname, "/api/oauth") ||
    pathIs(input.pathname, "/.well-known/oauth-protected-resource") ||
    pathIs(input.pathname, "/.well-known/oauth-authorization-server") ||
    input.pathname === "/.well-known/openid-configuration"
  ) {
    return { type: "allow" };
  }
  if (!input.staffRole) {
    // Signing in and "Forgot your password?" work on every host, including this one.
    if (input.pathname === "/login" || input.pathname === "/reset-password") return { type: "allow" };
    if (!input.hasSession) return { type: "login" };
    // The staff pass expires after 12 h but the session lasts 30 days. A signed-in
    // visitor without a pass gets one reissued after a database staff check, rather
    // than a flat refusal. API calls cannot follow that redirect, so they are refused.
    if (!input.gateRetried && !pathIs(input.pathname, "/api")) return { type: "refresh" };
    return { type: "reject" };
  }
  if (!input.mfaVerified) {
    if (pathIs(input.pathname, "/2fa")) return { type: "allow" };
    return { type: "mfa" };
  }
  return { type: "allow" };
}
