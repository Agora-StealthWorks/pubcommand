export { Prisma, PrismaClient } from "@prisma/client";
export { MembershipStatus, PermissionEffect, PlatformRole } from "@prisma/client";
export type { AppPrisma } from "./client";
export { PlatformAuditImmutableError, createPrismaClient, getPrisma, rawPrisma } from "./client";
export { appendOrgAudit, loadAccessSubject, loadAgentSubject, loadRoleSubject, loadSuperAdminSubject, type AgentAccessInput } from "./access";
export { DEFAULT_SUPERADMIN_EMAIL, normalizeEmail } from "./email";
export { appendPlatformAudit, changeOrganizationSlug, resolveOrgBySlug, slugAvailability } from "./platform";
export {
  activateInvitedMemberships,
  addOrganizationMember,
  organizationHasOpenSeat,
  addStaffAsOrganizationAdmin,
  assignOrganizationPlan,
  changeOrganizationMemberRole,
  provisionOrganization,
  registerOrganizationMember,
  type SelfRegistration,
  removeOrganizationMember,
  setOrganizationSuspended,
} from "./provision";
export {
  resetUserTwoFactor,
  revokeUserSessions,
  setUserIdleTimeout,
  setPlatformStaffAccess,
  setUserDisabled,
  setUserPasswordHash,
  updateUserProfile,
} from "./accounts";
export { createCatalogPlan, ensureDefaultPlans, insertPlanIfAbsent, setPlanArchived, updateCatalogPlan } from "./plans";
export { readDefaultAppIds, readDefaultAppsByNiche, readDefaultAppsSetting, readDisabledApps, saveDefaultAppIds, setAppDisabledGlobally } from "./platform-settings";
export { ensureSuperadmin } from "./superadmin";
export { TenantIsolationError, createTenantClient, tenantDb, tenantModelNames, withOrgContext, type OrgContextOptions } from "./tenant";
export {
  activeOrganizationIds,
  entitledFromState,
  loadEntitlementState,
  loadEntitlementStates,
  organizationHasModule,
  organizationsWithModule,
  platformTx,
  type OrganizationEntitlementState,
} from "./entitlements";
export {
  deleteUserAccount,
  lastAdminOrganizations,
  organizationsDueForPurge,
  purgeOrganization,
  restoreOrganization,
  setOrganizationAppAccess,
  softDeleteOrganization,
  superAdminEmails,
  tablesWithOrganizationId,
  userDeleteCheck,
  type DomainDetachResult,
  type PurgeDomain,
} from "./lifecycle";
export { ensureBuiltInMemberRoles, ensureBuiltInMemberRolesForAll, ensureBuiltInRolesForAll, ensureOwnerPermissions } from "./roles";
export {
  deletePlatformRoleTemplate,
  ensurePlatformRoleTemplates,
  loadMemberGroups,
  loadRoleTemplates,
  memberGroupGrants,
  resetRoleToTemplate,
  syncOrganizationRoleTemplates,
  syncRoleTemplatesForAll,
  type MemberGroupAccess,
  type RoleSyncResult,
  type RoleTemplateRecord,
} from "./role-templates";
export { changeOwnPassword, memberPasswordFacts, resetForgottenPassword, setMemberPassword, updateOwnName } from "./passwords";
export { loadOwnProfile, loadUserBadge, readAvatar, removeOwnAvatar, setOwnAvatar, setOwnTheme, updateOwnProfile, type OwnProfile } from "./profile";
export { agentLevelColumns, createAgentMember, createPlatformAgent, removeAgentMember, type CreatedAgent } from "./agents";
export { loadBrandLook, syncAllBrandLooks, syncBrandLook, type BrandLookValues } from "./brand-look";
export { DRAFT_LIFECYCLE, NOT_DRAFT_PROMO, isDraftPromo } from "./promo-lifecycle";
export { dropCalendarAccess, type CalendarGrant } from "./calendar-access";
export { DEFAULT_CONTENT_RESTRICTIONS, seedContentRestrictions } from "./calendar-restrictions";
