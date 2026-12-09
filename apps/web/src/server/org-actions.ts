"use server";

import { assertAgentMay } from "@/lib/auth";
import {
  adjustableModule,
  buildSiteUrl,
  can,
  classifyPermissions,
  isAgentEmail,
  isAlwaysOnModule,
  matchInviteRole,
  isNiche,
  memberAccessChangeBlocked,
  moduleAllowed,
  LOCKED_ROLE_SLUGS,
  newPasswordProblem,
  overridesAfterSave,
  parseMemberAppChoice,
  permissionModuleMap,
  roleGrantChangeBlocked,
  roleGrantChanges,
  slugifyName,
} from "@pubcommand/core";
import { hashPassword } from "@pubcommand/auth";
import { moduleRegistry } from "@pubcommand/modules";
import {
  changeOrganizationSlug,
  loadEntitlementState,
  loadRoleTemplates,
  organizationHasOpenSeat,
  platformTx,
  rawPrisma,
  seedContentRestrictions,
  setMemberPassword,
  tenantDb,
  withOrgContext,
} from "@pubcommand/db";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { bulkInviteQuery, bulkInviteText, runBulkInvites } from "@/features/invites/bulk";
import { getOrgContext } from "@/lib/org";
import { onOrgBrandCreated, onOrgBrandDeleted, onOrgBrandRenamed, orgBrandRecordIds } from "@/features/publications/org-brand";
import { currentRequest } from "@/lib/request";
import { roleAccessSections } from "@/lib/role-access";
import { orgAudit, orgMutation } from "./org-mutation";
import { chatroomRoleLabel, isChatroomRole, cleanChatroomLabel } from "@/features/live-rooms-sso/roles";
import { saveOrgBranding } from "@/features/org-branding/server";
import { regenerateOrgAppsArticle } from "@/features/platform-support/org-apps";
import { moveOrgRoomAddresses } from "@/features/rooms/org-address";

const audit = orgAudit;

export async function setBrand(formData: FormData) {
  const request = await currentRequest();
  if (request.site.kind !== "org") redirect("/");
  const org = await getOrgContext(request.site.slug);
  if (org.kind !== "ok") redirect("/");
  const brandId = String(formData.get("brandId") ?? "");
  if (!org.brands.some((brand) => brand.id === brandId)) redirect(`${request.pathname}?error=Unknown brand`);
  (await cookies()).set("pc_brand", brandId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
  });
  redirect(request.pathname || "/");
}

export async function updateSettings(formData: FormData) {
  const ctx = await orgMutation("settings.manage");
  const displayName = String(formData.get("displayName") ?? "").trim();
  const timezone = String(formData.get("timezone") ?? "").trim();
  const supportEmail = String(formData.get("supportEmail") ?? "").trim();
  if (!displayName) redirect("/settings?error=Display name is required.");
  await tenantDb(ctx.resolved.id).orgSettings.updateMany({
    where: {},
    data: { displayName, timezone: timezone || "America/New_York", supportEmail: supportEmail || null },
  });
  // The display name IS the organization's name: menus, the switcher, the console and the home cards
  // read organizations.name, so renaming here must change it there too.
  if (displayName.slice(0, 120) !== ctx.resolved.name) {
    await platformTx((tx) => tx.organization.update({ where: { id: ctx.resolved.id }, data: { name: displayName.slice(0, 120) } }));
  }
  await audit(ctx, "settings.updated", "organization", ctx.resolved.id, { renamed: String(displayName !== ctx.resolved.name) });
  redirect("/settings?notice=Settings saved.");
}

/** Settings → General → Organization logo: the organization's own logo and main color. */
export async function saveOrganizationBranding(formData: FormData) {
  const ctx = await orgMutation("settings.manage");
  const result = await saveOrgBranding(ctx.resolved.id, formData, "/settings", ctx.auth.user.id);
  await audit(ctx, "settings.branding.updated", "organization_branding", ctx.resolved.id, { logos: String(result.logos), color: String(result.color) });
  redirect(`/settings?notice=${encodeURIComponent(`Organization logo saved.${result.note ? ` ${result.note}` : ""}`)}#branding`);
}

export async function updateSlug(formData: FormData) {
  const ctx = await orgMutation("settings.manage");
  let updatedSlug = ctx.resolved.slug;
  try {
    const updated = await changeOrganizationSlug(ctx.resolved.id, String(formData.get("slug") ?? ""));
    updatedSlug = updated.slug;
    await audit(ctx, "settings.slug.changed", "organization", ctx.resolved.id, { slug: updated.slug });
    // Brands whose Live Rooms are on the old organization address move to the new one.
    await moveOrgRoomAddresses({ organizationId: ctx.resolved.id, oldSlug: ctx.resolved.slug, newSlug: updated.slug, actorId: ctx.auth.user.id, rootDomain: process.env.ROOT_DOMAIN ?? "localhost" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not change the slug.";
    redirect(`/settings?error=${encodeURIComponent(message)}`);
  }
  const request = await currentRequest();
  redirect(
    buildSiteUrl({
      rootDomain: process.env.ROOT_DOMAIN ?? "localhost",
      requestHost: request.host,
      site: { kind: "org", slug: updatedSlug },
      pathname: "/settings",
      search: "?notice=Slug updated. The previous address redirects here.",
    }),
  );
}

/**
 * Invites one or many people (Settings → Users). The pasted list may give a role per line
 * ("pat@example.com, Editor"); other lines get the role picked in the form.
 */
export async function inviteUser(formData: FormData) {
  const ctx = await orgMutation("settings.users.manage");
  const defaultRoleId = String(formData.get("roleId") ?? "");
  const roles = await tenantDb(ctx.resolved.id).role.findMany({ select: { id: true, name: true, slug: true } });
  const defaultRole = roles.find((role) => role.id === defaultRoleId);
  if (!defaultRole) redirect("/settings/users?error=Choose a role.");
  const result = await runBulkInvites({
    text: bulkInviteText(formData),
    organizationName: ctx.resolved.name,
    organizationId: ctx.resolved.id,
    addOne: async (entry) => {
      if (isAgentEmail(entry.email)) return { kind: "skipped", email: entry.email, reason: "AI agents are added from AI Agents MCP" };
      const role = entry.role ? matchInviteRole(entry.role, roles) : defaultRole;
      if (!role) return { kind: "skipped", email: entry.email, reason: `No role called "${entry.role}"` };
      const existing = await rawPrisma().user.findFirst({ where: { email: { equals: entry.email, mode: "insensitive" } } });
      if (existing?.disabledAt) return { kind: "skipped", email: entry.email, reason: "Account disabled" };
      const existingMember = existing ? await tenantDb(ctx.resolved.id).membership.findFirst({ where: { userId: existing.id } }) : null;
      if (existingMember?.status === "ACTIVE") {
        return { kind: "skipped", email: entry.email, reason: "Already a member (change their role from their profile)" };
      }
      // Same seat rule as the console and the registration page: a new or re-invited person needs a free seat.
      if ((!existingMember || existingMember.status === "DISABLED") && !(await organizationHasOpenSeat(ctx.resolved.id))) {
        return { kind: "skipped", email: entry.email, reason: "No open seats on your plan" };
      }
      const user = existing ?? (await rawPrisma().user.create({ data: { email: entry.email, passwordHash: null } }));
      if (existingMember) {
        await tenantDb(ctx.resolved.id).membership.updateMany({ where: { id: existingMember.id }, data: { roleId: role.id, status: "INVITED" } });
      } else {
        await tenantDb(ctx.resolved.id).membership.create({ data: { organizationId: ctx.resolved.id, userId: user.id, roleId: role.id, status: "INVITED" } });
      }
      await audit(ctx, "user.invited", "user", user.id, { role: role.slug });
      return { kind: "invite", userId: user.id, email: user.email };
    },
  });
  redirect(`/settings/users?${bulkInviteQuery(result)}`);
}

export async function addExclusion(formData: FormData) {
  const ctx = await orgMutation("settings.roles.manage");
  const userId = String(formData.get("userId") ?? "");
  const permission = String(formData.get("permission") ?? "");
  if (!ctx.subject.permissionModules[permission]) redirect("/settings/users?error=Unknown permission.");
  await tenantDb(ctx.resolved.id).exclusion.create({
    data: { organizationId: ctx.resolved.id, userId, permission, reason: "Added from the users screen." },
  });
  await audit(ctx, "permission.excluded", "user", userId, { permission });
  redirect("/settings/users?notice=Exclusion added.");
}

export async function createRole(formData: FormData) {
  const ctx = await orgMutation("settings.roles.manage");
  const name = String(formData.get("name") ?? "").trim();
  const slug = slugifyName(name);
  if (!name || slug.length < 2) redirect("/settings/roles?error=Enter a role name.");
  const brandId = String(formData.get("brandId") ?? "") || null;
  if (brandId && !ctx.brands.some((brand) => brand.id === brandId)) redirect("/settings/roles?error=Unknown brand.");
  const roleSlug = brandId ? `${slug}-${brandId.slice(0, 8)}` : slug;
  if (await tenantDb(ctx.resolved.id).role.findFirst({ where: { slug: roleSlug } })) {
    redirect(`/settings/roles?error=${encodeURIComponent("A role with that name already exists.")}`);
  }
  const created = await tenantDb(ctx.resolved.id).role.create({
    data: {
      organizationId: ctx.resolved.id,
      name,
      slug: roleSlug,
      brandId,
      isSystem: false,
    },
  });
  await audit(ctx, "role.created", "role", created.id, { name });
  redirect(`/settings/roles?notice=${encodeURIComponent(`${name} added. It has no access yet: set it in the tables below.`)}`);
}

export async function toggleModule(formData: FormData) {
  const ctx = await orgMutation("settings.modules.manage");
  const moduleId = String(formData.get("moduleId") ?? "");
  const enabled = String(formData.get("enabled") ?? "") === "1";
  if (isAlwaysOnModule(moduleId)) redirect("/settings/modules?error=Settings is always on.");
  // Only apps PubCommand allows (plan or staff override) can be switched; data is never deleted.
  const state = await loadEntitlementState(ctx.resolved.id);
  if (!state || !moduleAllowed(moduleId, state)) redirect("/settings/modules?error=That app is not included. Ask PubCommand to add it.");
  const db = tenantDb(ctx.resolved.id);
  const updated = await db.organizationModule.updateMany({ where: { moduleId }, data: { enabled } });
  if (updated.count === 0) await db.organizationModule.create({ data: { organizationId: ctx.resolved.id, moduleId, enabled } });
  await audit(ctx, "module.entitlement.changed", "module", moduleId, { enabled: String(enabled) });
  // Keep the support agents' "Which apps each organization has" article current (best-effort).
  await regenerateOrgAppsArticle().catch(() => null);
  redirect(`/settings/modules?notice=${encodeURIComponent(enabled ? "App turned on." : "App turned off. Its data is kept; turning it back on restores it.")}`);
}

function brandFields(formData: FormData) {
  const niche = String(formData.get("niche") ?? "general");
  return {
    niche: isNiche(niche) ? niche : "general",
    audience: String(formData.get("audience") ?? "").trim().slice(0, 1000) || null,
    complianceNotes: String(formData.get("complianceNotes") ?? "").trim().slice(0, 2000) || null,
  };
}

export async function createBrand(formData: FormData) {
  const ctx = await orgMutation("settings.manage");
  const name = String(formData.get("name") ?? "").trim();
  if (!name || name.length > 80) redirect("/settings/brands?error=Enter a brand name (up to 80 characters).");
  const base = slugifyName(name) || "brand";
  const db = tenantDb(ctx.resolved.id);
  const taken = new Set((await db.brand.findMany({ select: { slug: true } })).map((row) => row.slug));
  let slug = base;
  for (let n = 2; taken.has(slug); n += 1) slug = `${base.slice(0, 36)}-${n}`;
  const brand = await db.brand.create({ data: { organizationId: ctx.resolved.id, name, slug, ...brandFields(formData) } });
  await db.workspace.create({ data: { organizationId: ctx.resolved.id, brandId: brand.id, name: "General", slug: "general" } });
  // Calendar → its content restriction list starts with Unlimited and Pro.
  await withOrgContext(rawPrisma(), ctx.resolved.id, (tx) => seedContentRestrictions(tx, ctx.resolved.id, brand.id));
  await audit(ctx, "brand.created", "brand", brand.id, { name });
  // Under the organization's publisher it is a brand in console → Publications too.
  await onOrgBrandCreated(ctx.resolved.id, brand.id, ctx.auth.user.id);
  redirect(`/settings/brands?notice=${encodeURIComponent(`${name} added.`)}`);
}

export async function updateBrand(formData: FormData) {
  const ctx = await orgMutation("settings.manage");
  const brandId = String(formData.get("brandId") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  if (!name || name.length > 80) redirect("/settings/brands?error=Enter a brand name (up to 80 characters).");
  const fields = brandFields(formData);
  const previous = await tenantDb(ctx.resolved.id).brand.findFirst({ where: { id: brandId }, select: { name: true } });
  const result = await tenantDb(ctx.resolved.id).brand.updateMany({ where: { id: brandId }, data: { name, ...fields } });
  if (result.count === 0) redirect("/settings/brands?error=Unknown brand.");
  await audit(ctx, "brand.updated", "brand", brandId, { name, niche: fields.niche });
  if (previous && previous.name !== name) await onOrgBrandRenamed(brandId, name, ctx.auth.user.id);
  redirect(`/settings/brands?notice=${encodeURIComponent(`${name} saved.`)}`);
}

/**
 * Settings → Brands → Remove brand. Permanently deletes the brand and all of its app data
 * (the database cascades from brands). Refused for the last brand, without the typed name,
 * and while members or roles are limited to the brand (they would be left pointing at nothing).
 */
export async function deleteBrand(formData: FormData) {
  await assertAgentMay("delete", "settings");
  const ctx = await orgMutation("settings.manage");
  const brandId = String(formData.get("brandId") ?? "");
  const confirm = String(formData.get("confirmName") ?? "").trim();
  const db = tenantDb(ctx.resolved.id);
  const brands = await db.brand.findMany({ select: { id: true, name: true } });
  const brand = brands.find((row) => row.id === brandId);
  if (!brand) redirect("/settings/brands?error=Unknown brand.");
  if (brands.length <= 1) redirect("/settings/brands?error=An organization needs at least one brand. Add another brand before removing this one.");
  if (confirm.toLowerCase() !== brand.name.trim().toLowerCase()) {
    redirect(`/settings/brands?error=${encodeURIComponent(`Type the brand name (${brand.name}) to confirm removing it.`)}`);
  }
  const [members, roles] = await Promise.all([db.membership.count({ where: { brandId } }), db.role.count({ where: { brandId } })]);
  if (members > 0 || roles > 0) {
    const what = [members ? `${members} member${members === 1 ? "" : "s"}` : "", roles ? `${roles} role${roles === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ");
    redirect(`/settings/brands?error=${encodeURIComponent(`${what} limited to ${brand.name}. Change them in Settings → Users and Roles first.`)}`);
  }
  await db.exclusion.deleteMany({ where: { brandId } });
  // Console → Publications: links to this brand and its Publication Setup records go with it (after the delete).
  const recordIds = await orgBrandRecordIds(brandId);
  const removed = await db.brand.deleteMany({ where: { id: brandId } });
  if (removed.count === 0) redirect("/settings/brands?error=Could not remove the brand.");
  await onOrgBrandDeleted(brandId, recordIds, ctx.auth.user.id);
  await audit(ctx, "brand.deleted", "brand", brandId, { name: brand.name });
  redirect(`/settings/brands?notice=${encodeURIComponent(`${brand.name} removed, with all of its app data.`)}`);
}

/** Settings → Users → Registration page: open or close <org>.<root>/register. */
export async function setRegistration(formData: FormData) {
  const ctx = await orgMutation("settings.users.manage");
  const enabled = String(formData.get("enabled") ?? "") === "1";
  const updated = await tenantDb(ctx.resolved.id).orgSettings.updateMany({ data: { registrationEnabled: enabled } });
  if (updated.count === 0) {
    await tenantDb(ctx.resolved.id).orgSettings.create({ data: { organizationId: ctx.resolved.id, displayName: ctx.resolved.name, registrationEnabled: enabled } });
  }
  await audit(ctx, "org.registration.changed", "organization", ctx.resolved.id, { enabled: String(enabled) });
  redirect(`/settings/users?notice=${encodeURIComponent(enabled ? "Registration page is open. New people join as User (read-only)." : "Registration page is closed.")}`);
}

// ── Member profile: role and per-app access (Settings → Users → member) ─────────

function memberHref(userId: string): string {
  return /^[0-9a-f-]{36}$/i.test(userId) ? `/settings/users/${userId}` : "/settings/users";
}

/** AI agents' access is their level, managed in one place (AI Agents MCP), never through role or app access. */
const AGENT_ACCESS_ELSEWHERE = "An AI agent's access is its level. Change it in AI Agents MCP.";

export async function setMemberAppAccess(formData: FormData) {
  const ctx = await orgMutation("settings.users.manage");
  const userId = String(formData.get("userId") ?? "");
  const moduleId = String(formData.get("moduleId") ?? "");
  const choice = parseMemberAppChoice(String(formData.get("level") ?? ""));
  const href = memberHref(userId);
  if (!choice) redirect(`${href}?error=Choose an access level.`);
  const db = tenantDb(ctx.resolved.id);
  const member = await db.membership.findFirst({ where: { userId, status: { in: ["ACTIVE", "INVITED"] } } });
  if (!member) redirect("/settings/users?error=Unknown member.");
  if (await db.aiAgent.count({ where: { userId } })) redirect(`${href}?error=${encodeURIComponent(AGENT_ACCESS_ELSEWHERE)}`);
  const classified = classifyPermissions(moduleRegistry.all());
  const blocked = memberAccessChangeBlocked({
    actorUserId: ctx.effectiveUserId,
    targetUserId: userId,
    moduleEntitled: ctx.subject.entitledModuleIds.includes(moduleId),
    moduleAdjustable: adjustableModule(moduleId, classified),
  });
  if (blocked) redirect(`${href}?error=${encodeURIComponent(blocked)}`);
  const before = await db.memberAppAccess.findFirst({ where: { userId, moduleId } });
  if (choice === "ROLE") {
    await db.memberAppAccess.deleteMany({ where: { userId, moduleId } });
  } else if (before) {
    await db.memberAppAccess.updateMany({ where: { userId, moduleId }, data: { level: choice, updatedById: ctx.auth.user.id } });
  } else {
    await db.memberAppAccess.create({ data: { organizationId: ctx.resolved.id, userId, moduleId, level: choice, updatedById: ctx.auth.user.id } });
  }
  await audit(ctx, "member.app_access.changed", "user", userId, { moduleId, from: before?.level ?? "ROLE", to: choice });
  redirect(`${href}?notice=${encodeURIComponent("App access saved.")}`);
}

export async function changeMemberRole(formData: FormData) {
  const ctx = await orgMutation("settings.users.manage");
  const userId = String(formData.get("userId") ?? "");
  const roleId = String(formData.get("roleId") ?? "");
  const href = memberHref(userId);
  if (userId === ctx.effectiveUserId) redirect(`${href}?error=${encodeURIComponent("You cannot change your own role.")}`);
  const db = tenantDb(ctx.resolved.id);
  const [member, role] = await Promise.all([
    db.membership.findFirst({ where: { userId, status: { in: ["ACTIVE", "INVITED"] } }, include: { role: true } }),
    db.role.findFirst({ where: { id: roleId } }),
  ]);
  if (!member || !role) redirect(`${href}?error=Unknown member or role.`);
  if (await db.aiAgent.count({ where: { userId } })) redirect(`${href}?error=${encodeURIComponent(AGENT_ACCESS_ELSEWHERE)}`);
  if (member.roleId === role.id) redirect(href);
  const adminSlugs = ["owner", "admin"];
  if (adminSlugs.includes(member.role.slug) && !adminSlugs.includes(role.slug)) {
    const others = await db.membership.count({ where: { userId: { not: userId }, status: "ACTIVE", role: { slug: { in: adminSlugs } } } });
    if (others === 0) redirect(`${href}?error=${encodeURIComponent("This is the last admin. Make someone else an admin first.")}`);
  }
  if (role.slug === "owner" && !can(ctx.subject, "settings.roles.manage", ctx.scope)) {
    redirect(`${href}?error=${encodeURIComponent("Only someone who manages roles can make an owner.")}`);
  }
  await db.membership.updateMany({ where: { id: member.id }, data: { roleId: role.id } });
  await audit(ctx, "member.role.changed", "user", userId, { from: member.role.slug, to: role.slug });
  redirect(`${href}?notice=${encodeURIComponent(`Role changed to ${role.name}.`)}`);
}

/** A member's Live Rooms chat role in this organization (staff sign-in to Live Rooms). */
export async function changeMemberChatroomRole(formData: FormData) {
  const ctx = await orgMutation("settings.users.manage");
  const userId = String(formData.get("userId") ?? "");
  const value = String(formData.get("chatroomRole") ?? "");
  const href = memberHref(userId);
  if (!isChatroomRole(value)) redirect(`${href}?error=${encodeURIComponent("Choose a chat role.")}`);
  if (userId === ctx.effectiveUserId) redirect(`${href}?error=${encodeURIComponent("You cannot change your own chat role.")}`);
  const db = tenantDb(ctx.resolved.id);
  const member = await db.membership.findFirst({ where: { userId, status: { in: ["ACTIVE", "INVITED"] } } });
  if (!member) redirect(`${href}?error=Unknown member.`);
  if (await db.aiAgent.count({ where: { userId } })) redirect(`${href}?error=${encodeURIComponent("AI agents cannot have a Live Rooms chat role.")}`);
  const label = cleanChatroomLabel(formData.get("chatroomLabel") ?? member.chatroomLabel);
  if (label === null) redirect(`${href}?error=${encodeURIComponent("Use a chat label of 24 characters or fewer.")}`);
  if (member.chatroomRole === value && member.chatroomLabel === label) redirect(href);
  await db.membership.updateMany({ where: { id: member.id }, data: { chatroomRole: value, chatroomLabel: label } });
  await audit(ctx, "member.chatroom_role.changed", "membership", member.id, { userId, from: member.chatroomRole, to: value, label });
  redirect(`${href}?notice=${encodeURIComponent(`Live Rooms chat role set to ${chatroomRoleLabel(value)}.`)}`);
}

export async function setMemberPasswordAction(formData: FormData) {
  const ctx = await orgMutation("settings.users.manage");
  const userId = String(formData.get("userId") ?? "");
  const href = memberHref(userId);
  const password = String(formData.get("newPassword") ?? "");
  const problem = newPasswordProblem(password, String(formData.get("confirmPassword") ?? ""));
  if (problem) redirect(`${href}?error=${encodeURIComponent(problem)}`);
  const target = await rawPrisma().user.findUnique({ where: { id: userId }, select: { email: true } });
  if (isAgentEmail(target?.email)) redirect(`${href}?error=${encodeURIComponent("AI agents sign in with their own tokens, not a password.")}`);
  let notice = "";
  try {
    const result = await setMemberPassword({
      organizationId: ctx.resolved.id,
      actorId: ctx.auth.user.id,
      actorCanManageUsers: can(ctx.subject, "settings.users.manage", ctx.scope),
      impersonating: Boolean(ctx.impersonatingHere),
      targetUserId: userId,
      passwordHash: await hashPassword(password),
    });
    notice = `Password set. They were signed out everywhere${result.sessionsSignedOut ? ` (${result.sessionsSignedOut} session${result.sessionsSignedOut === 1 ? "" : "s"})` : ""}. Tell them the new password privately.`;
  } catch (error) {
    redirect(`${href}?error=${encodeURIComponent(error instanceof Error ? error.message : "Could not set the password.")}`);
  }
  redirect(`${href}?notice=${encodeURIComponent(notice)}`);
}

// ── Roles & access: one table per app ────────────────────────────────────────

function rolesHref(kind: "error" | "notice", message: string, section?: string): string {
  const anchor = section && /^[a-z0-9-]+$/.test(section) ? `&saved=${section}#access-${section}` : "";
  return `/settings/roles?${kind}=${encodeURIComponent(message)}${anchor}`;
}

/**
 * Saves one app's table: for every editable role in the form, the checked
 * permissions of that app become exactly its grants. Other apps are untouched.
 */
export async function saveRoleAccess(formData: FormData) {
  const ctx = await orgMutation("settings.roles.manage");
  const sectionId = String(formData.get("section") ?? "");
  const section = roleAccessSections(ctx.subject.entitledModuleIds).included.find((item) => item.id === sectionId);
  if (!section) redirect(rolesHref("error", "That app is not part of this organization."));
  const sectionKeys = section.permissions.map((permission) => permission.key);
  const db = tenantDb(ctx.resolved.id);
  const roleIds = [...new Set(formData.getAll("roleId").map(String))];
  const roles = await db.role.findMany({ where: { id: { in: roleIds } }, include: { grants: true } });
  const checked = new Set(formData.getAll("grant").map(String));
  const plans = [];
  for (const role of roles) {
    if (LOCKED_ROLE_SLUGS.includes(role.slug)) continue;
    const current = role.grants.filter((grant) => grant.effect === "ALLOW").map((grant) => grant.permission);
    const desired = sectionKeys.filter((key) => checked.has(`${role.id}|${key}`));
    const change = roleGrantChanges({ current, desired, sectionKeys });
    if (change.add.length === 0 && change.remove.length === 0) continue;
    const blocked = roleGrantChangeBlocked({ roleSlug: role.slug, isActorsRole: role.id === ctx.subject.roleId, remove: change.remove });
    if (blocked) redirect(rolesHref("error", blocked, section.id));
    plans.push({ role, ...change });
  }
  for (const plan of plans) {
    if (plan.remove.length > 0) await db.rolePermission.deleteMany({ where: { roleId: plan.role.id, permission: { in: plan.remove } } });
    for (const permission of plan.add) {
      await db.rolePermission
        .create({ data: { organizationId: ctx.resolved.id, roleId: plan.role.id, permission, effect: "ALLOW" } })
        .catch(async () => {
          await db.rolePermission.updateMany({ where: { roleId: plan.role.id, permission }, data: { effect: "ALLOW" } });
        });
    }
    const customized = await recordRoleOverrides(ctx, plan.role, plan.add, plan.remove, sectionKeys);
    await audit(ctx, "role.permissions.updated", "role", plan.role.id, {
      role: plan.role.name,
      app: section.name,
      added: plan.add.join(","),
      removed: plan.remove.join(","),
      ...(customized === null ? {} : { platformDefault: customized ? "customized" : "matches" }),
    });
  }
  const message = plans.length === 0 ? `${section.name}: nothing changed.` : `${section.name} access saved for ${plans.map((plan) => plan.role.name).join(", ")}.`;
  redirect(rolesHref("notice", message, section.id));
}

/**
 * For a role that follows a platform role: the apps just saved are marked "Customized for this
 * organization" while they differ from the platform default, and go back to following it when
 * they match again. Returns null for an organization-only role, else whether anything differs.
 */
async function recordRoleOverrides(
  ctx: Awaited<ReturnType<typeof orgMutation>>,
  role: { id: string; templateId: string | null; grants: { permission: string; effect: string }[] },
  add: readonly string[],
  remove: readonly string[],
  sectionKeys: readonly string[],
): Promise<boolean | null> {
  if (!role.templateId) return null;
  const template = (await loadRoleTemplates()).find((row) => row.id === role.templateId);
  if (!template) return null;
  const moduleOf = permissionModuleMap(classifyPermissions(moduleRegistry.all()));
  const removed = new Set(remove);
  const saved = [...role.grants.filter((grant) => grant.effect === "ALLOW" && !removed.has(grant.permission)).map((grant) => grant.permission), ...add];
  const touched = [...new Set(sectionKeys.map((key) => moduleOf[key]).filter((id): id is string => Boolean(id)))];
  const { mark, clear } = overridesAfterSave({ saved, template: template.permissions, touchedModules: touched, moduleOf });
  const db = tenantDb(ctx.resolved.id);
  if (clear.length > 0) await db.roleAppOverride.deleteMany({ where: { roleId: role.id, moduleId: { in: clear } } });
  for (const moduleId of mark) {
    const updated = await db.roleAppOverride.updateMany({ where: { roleId: role.id, moduleId }, data: { updatedById: ctx.auth.user.id } });
    if (updated.count === 0) await db.roleAppOverride.create({ data: { organizationId: ctx.resolved.id, roleId: role.id, moduleId, updatedById: ctx.auth.user.id } });
  }
  return mark.length > 0;
}

export async function renameRole(formData: FormData) {
  const ctx = await orgMutation("settings.roles.manage");
  const roleId = String(formData.get("roleId") ?? "");
  const name = String(formData.get("name") ?? "").trim().replace(/\s+/g, " ");
  if (!name || name.length > 60) redirect(rolesHref("error", "Enter a role name (up to 60 characters)."));
  const db = tenantDb(ctx.resolved.id);
  const role = await db.role.findFirst({ where: { id: roleId } });
  if (!role) redirect(rolesHref("error", "Unknown role."));
  if (role.isSystem) redirect(rolesHref("error", "Built-in roles keep their names."));
  if (role.templateId) redirect(rolesHref("error", "Platform roles keep the name PubCommand gives them."));
  await db.role.updateMany({ where: { id: role.id }, data: { name } });
  await audit(ctx, "role.renamed", "role", role.id, { from: role.name, to: name });
  redirect(rolesHref("notice", `Role renamed to ${name}.`));
}

export async function deleteRole(formData: FormData) {
  const ctx = await orgMutation("settings.roles.manage");
  const roleId = String(formData.get("roleId") ?? "");
  const db = tenantDb(ctx.resolved.id);
  const role = await db.role.findFirst({ where: { id: roleId } });
  if (!role) redirect(rolesHref("error", "Unknown role."));
  if (role.isSystem) redirect(rolesHref("error", "Built-in roles cannot be deleted."));
  if (role.templateId) redirect(rolesHref("error", "Platform roles cannot be deleted here. Set an app to No access instead."));
  const people = await db.membership.count({ where: { roleId: role.id } });
  if (people > 0) {
    redirect(rolesHref("error", `${people} ${people === 1 ? "person has" : "people have"} the ${role.name} role. Give them another role first (Settings → Users).`));
  }
  await db.exclusion.deleteMany({ where: { roleId: role.id } });
  await db.rolePermission.deleteMany({ where: { roleId: role.id } });
  await db.role.deleteMany({ where: { id: role.id } });
  await audit(ctx, "role.deleted", "role", role.id, { name: role.name });
  redirect(rolesHref("notice", `${role.name} role deleted.`));
}
