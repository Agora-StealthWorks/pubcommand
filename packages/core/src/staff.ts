import { ASSIGNABLE_PLATFORM_ROLES, type PlatformRole } from "./platform";

/** The one super admin allowed to add, remove, or change platform staff (admins can too, below super admin). */
export const PLATFORM_STAFF_MANAGER_EMAIL = "stephen@onenationfinancial.com";

/** Who may manage platform staff: the staff manager super admin, and any ADMIN. */
export function canManagePlatformStaff(input: { email: string; role: PlatformRole | null }): boolean {
  if (input.role === "ADMIN") return true;
  if (input.role !== "SUPER_ADMIN") return false;
  return input.email.trim().toLowerCase() === PLATFORM_STAFF_MANAGER_EMAIL;
}

/** Roles this staff member may hand out. Admins cannot create super admins. */
export function assignablePlatformRoles(actorRole: PlatformRole | null | undefined): readonly PlatformRole[] {
  if (actorRole === "ADMIN") return ASSIGNABLE_PLATFORM_ROLES.filter((role) => role !== "SUPER_ADMIN");
  return ASSIGNABLE_PLATFORM_ROLES;
}

/**
 * An admin can do everything a super admin can, except remove one: no granting super admin,
 * and no demoting, removing, disabling, deleting, or changing the email, password or 2FA of a
 * super admin (each of those would take the account away). Null when allowed.
 */
export function adminSuperAdminBlock(input: {
  actorRole: PlatformRole | null;
  targetRole: PlatformRole | null;
  newRole?: PlatformRole | null;
}): string | null {
  if (input.actorRole !== "ADMIN") return null;
  if (input.targetRole === "SUPER_ADMIN") return "Admins cannot change or remove a super admin.";
  if (input.newRole === "SUPER_ADMIN") return "Only a super admin can make someone a super admin.";
  return null;
}

export function selfLockoutMessage(input: {
  actorUserId: string;
  targetUserId: string;
  action: "disable" | "demote";
}): string | null {
  if (input.actorUserId !== input.targetUserId) return null;
  if (input.action === "disable") return "You cannot disable your own account.";
  return "You cannot change your own super admin access.";
}
