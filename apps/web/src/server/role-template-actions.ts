"use server";

import {
  LOCKED_ROLE_SLUGS,
  PLATFORM_PERMISSIONS,
  groupAppChanges,
  isSystemRoleTemplateSlug,
  platformCan,
  roleGrantChanges,
  templateDeleteBlocked,
  templateGrantChangeBlocked,
  validateNamedDraft,
  type GroupAppLevel,
} from "@pubcommand/core";
import { appendPlatformAudit, deletePlatformRoleTemplate, platformTx, rawPrisma, syncRoleTemplatesForAll } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { readSession, readStaff, staffReady } from "@/lib/auth";
import { allModuleIds, groupAppSections, readGroupAppForm } from "@/features/roles/group-access";
import { roleAccessSections } from "@/lib/role-access";

/**
 * Admin console → Roles: platform roles (templates every organization's roles follow) and
 * platform groups. Gated by platform.staff.manage. Every change is audited and, for roles,
 * synced into every organization right away (also re-run on every boot).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function rolesMutation() {
  const auth = await readSession();
  if (!auth.user || !auth.session?.mfaVerified) redirect("/2fa");
  const staff = await readStaff(auth.user.id);
  if (!staff || !staffReady(staff, auth.session) || !platformCan(staff.role, PLATFORM_PERMISSIONS.manageStaff)) {
    redirect("/roles?error=You do not have permission.");
  }
  return { actorId: auth.user.id };
}

function rolesHref(kind: "error" | "notice", message: string, extra = ""): string {
  return `/roles?${kind}=${encodeURIComponent(message)}${extra}`;
}

const GROUPS = "/roles?tab=groups";
const groupHref = (groupId: string, kind: "error" | "notice", message: string) =>
  UUID.test(groupId) ? `/roles/groups/${groupId}?${kind}=${encodeURIComponent(message)}` : `${GROUPS}&${kind}=${encodeURIComponent(message)}`;

function syncSummary(result: { organizations: number; failed: number; rolesCreated: number; grantsAdded: number; grantsRemoved: number }): string {
  const failed = result.failed > 0 ? ` ${result.failed} could not be updated now and will be retried on the next deploy.` : "";
  return `Updated ${result.organizations - result.failed} organization${result.organizations - result.failed === 1 ? "" : "s"} (${result.rolesCreated} roles added, ${result.grantsAdded} permissions added, ${result.grantsRemoved} removed).${failed}`;
}

// Roles ----------------------------------------------------------------------

export async function createRoleTemplate(formData: FormData) {
  const { actorId } = await rolesMutation();
  const draft = validateNamedDraft({ name: String(formData.get("name") ?? ""), description: String(formData.get("description") ?? "") }, "role");
  if (!draft.ok) redirect(rolesHref("error", draft.message));
  if (isSystemRoleTemplateSlug(draft.slug)) redirect(rolesHref("error", "That name is a built-in role."));
  const template = await platformTx(async (tx) => {
    if (await tx.platformRoleTemplate.findUnique({ where: { slug: draft.slug } })) return null;
    return tx.platformRoleTemplate.create({ data: { slug: draft.slug, name: draft.name, description: draft.description, createdById: actorId } });
  });
  if (!template) redirect(rolesHref("error", "A role with that name already exists."));
  const result = await syncRoleTemplatesForAll({ templateIds: [template.id] });
  await appendPlatformAudit({
    actorId,
    action: "role_template.created",
    targetType: "platform_role_template",
    targetId: template.id,
    metadata: { name: template.name, slug: template.slug, organizations: result.organizations, rolesLinked: result.rolesLinked },
  });
  redirect(rolesHref("notice", `${template.name} added to every organization with no access yet. Set its apps below. ${syncSummary(result)}`));
}

export async function updateRoleTemplate(formData: FormData) {
  const { actorId } = await rolesMutation();
  const templateId = String(formData.get("templateId") ?? "");
  if (!UUID.test(templateId)) redirect(rolesHref("error", "Unknown role."));
  const draft = validateNamedDraft({ name: String(formData.get("name") ?? ""), description: String(formData.get("description") ?? "") }, "role");
  if (!draft.ok) redirect(rolesHref("error", draft.message));
  const before = await platformTx((tx) => tx.platformRoleTemplate.findUnique({ where: { id: templateId } }));
  if (!before) redirect(rolesHref("error", "Unknown role."));
  // Built-in roles keep their names (organizations and the docs refer to them); the description can change.
  const name = before.isSystem ? before.name : draft.name;
  await platformTx((tx) => tx.platformRoleTemplate.update({ where: { id: templateId }, data: { name, description: draft.description } }));
  const result = await syncRoleTemplatesForAll({ templateIds: [templateId] });
  await appendPlatformAudit({
    actorId,
    action: "role_template.updated",
    targetType: "platform_role_template",
    targetId: templateId,
    metadata: { from: before.name, to: name },
  });
  redirect(rolesHref("notice", `${name} saved. ${syncSummary(result)}`));
}

export async function deleteRoleTemplate(formData: FormData) {
  const { actorId } = await rolesMutation();
  const templateId = String(formData.get("templateId") ?? "");
  if (!UUID.test(templateId)) redirect(rolesHref("error", "Unknown role."));
  const template = await platformTx((tx) => tx.platformRoleTemplate.findUnique({ where: { id: templateId } }));
  if (!template) redirect(rolesHref("error", "Unknown role."));
  const blocked = templateDeleteBlocked(template);
  if (blocked) redirect(rolesHref("error", blocked));
  const result = await deletePlatformRoleTemplate(templateId);
  if (!result) redirect(rolesHref("error", "That role cannot be deleted."));
  await appendPlatformAudit({
    actorId,
    action: "role_template.deleted",
    targetType: "platform_role_template",
    targetId: templateId,
    metadata: { name: template.name, rolesDeleted: result.rolesDeleted, rolesKept: result.rolesKept },
  });
  redirect(
    rolesHref(
      "notice",
      `${template.name} deleted. ${result.rolesDeleted} unused organization roles removed; ${result.rolesKept} still in use were kept as those organizations' own roles.`,
    ),
  );
}

/** Saves one app's table for every editable platform role (same form as Settings → Roles & access). */
export async function saveTemplateAccess(formData: FormData) {
  const { actorId } = await rolesMutation();
  const sectionId = String(formData.get("section") ?? "");
  const section = roleAccessSections(allModuleIds()).included.find((item) => item.id === sectionId);
  if (!section) redirect(rolesHref("error", "Unknown app."));
  const anchor = /^[a-z0-9-]+$/.test(section.id) ? `&saved=${section.id}#access-${section.id}` : "";
  const sectionKeys = section.permissions.map((permission) => permission.key);
  const templateIds = [...new Set(formData.getAll("roleId").map(String))].filter((id) => UUID.test(id));
  const checked = new Set(formData.getAll("grant").map(String));
  const templates = await platformTx((tx) => tx.platformRoleTemplate.findMany({ where: { id: { in: templateIds } }, include: { grants: true } }));
  const plans = [];
  for (const template of templates) {
    if (LOCKED_ROLE_SLUGS.includes(template.slug)) continue;
    const current = template.grants.map((grant) => grant.permission);
    const desired = sectionKeys.filter((key) => checked.has(`${template.id}|${key}`));
    const change = roleGrantChanges({ current, desired, sectionKeys });
    if (change.add.length === 0 && change.remove.length === 0) continue;
    const blocked = templateGrantChangeBlocked({ slug: template.slug, remove: change.remove });
    if (blocked) redirect(rolesHref("error", blocked, anchor));
    plans.push({ template, ...change });
  }
  for (const plan of plans) {
    await platformTx(async (tx) => {
      if (plan.remove.length > 0) await tx.platformRoleTemplateGrant.deleteMany({ where: { templateId: plan.template.id, permission: { in: plan.remove } } });
      if (plan.add.length > 0) {
        await tx.platformRoleTemplateGrant.createMany({ data: plan.add.map((permission) => ({ templateId: plan.template.id, permission })), skipDuplicates: true });
      }
    });
    await appendPlatformAudit({
      actorId,
      action: "role_template.permissions.updated",
      targetType: "platform_role_template",
      targetId: plan.template.id,
      metadata: { role: plan.template.name, app: section.name, added: plan.add.join(","), removed: plan.remove.join(",") },
    });
  }
  if (plans.length === 0) redirect(rolesHref("notice", `${section.name}: nothing changed.`, anchor));
  const result = await syncRoleTemplatesForAll({ templateIds: plans.map((plan) => plan.template.id) });
  redirect(
    rolesHref(
      "notice",
      `${section.name} saved for ${plans.map((plan) => plan.template.name).join(", ")}. ${syncSummary(result)} Organizations that customized this app keep their own setting.`,
      anchor,
    ),
  );
}

// Groups ---------------------------------------------------------------------

async function loadPlatformGroup(groupId: string) {
  if (!UUID.test(groupId)) redirect(`${GROUPS}&error=${encodeURIComponent("Unknown group.")}`);
  const group = await platformTx((tx) => tx.platformUserGroup.findUnique({ where: { id: groupId } }));
  if (!group) redirect(`${GROUPS}&error=${encodeURIComponent("Unknown group.")}`);
  return group;
}

export async function createPlatformGroup(formData: FormData) {
  const { actorId } = await rolesMutation();
  const draft = validateNamedDraft({ name: String(formData.get("name") ?? ""), description: String(formData.get("description") ?? "") }, "group");
  if (!draft.ok) redirect(`${GROUPS}&error=${encodeURIComponent(draft.message)}`);
  const group = await platformTx(async (tx) => {
    if (await tx.platformUserGroup.findUnique({ where: { slug: draft.slug } })) return null;
    return tx.platformUserGroup.create({ data: { slug: draft.slug, name: draft.name, description: draft.description, createdById: actorId } });
  });
  if (!group) redirect(`${GROUPS}&error=${encodeURIComponent("A group with that name already exists.")}`);
  await appendPlatformAudit({ actorId, action: "user_group.created", targetType: "platform_user_group", targetId: group.id, metadata: { name: group.name } });
  redirect(groupHref(group.id, "notice", `${group.name} created. Add people and choose its apps.`));
}

export async function updatePlatformGroup(formData: FormData) {
  const { actorId } = await rolesMutation();
  const group = await loadPlatformGroup(String(formData.get("groupId") ?? ""));
  const draft = validateNamedDraft({ name: String(formData.get("name") ?? ""), description: String(formData.get("description") ?? "") }, "group");
  if (!draft.ok) redirect(groupHref(group.id, "error", draft.message));
  await platformTx((tx) => tx.platformUserGroup.update({ where: { id: group.id }, data: { name: draft.name, description: draft.description } }));
  await appendPlatformAudit({ actorId, action: "user_group.updated", targetType: "platform_user_group", targetId: group.id, metadata: { from: group.name, to: draft.name } });
  redirect(groupHref(group.id, "notice", "Group saved."));
}

export async function deletePlatformGroup(formData: FormData) {
  const { actorId } = await rolesMutation();
  const group = await loadPlatformGroup(String(formData.get("groupId") ?? ""));
  await platformTx((tx) => tx.platformUserGroup.delete({ where: { id: group.id } }));
  await appendPlatformAudit({ actorId, action: "user_group.deleted", targetType: "platform_user_group", targetId: group.id, metadata: { name: group.name } });
  redirect(`${GROUPS}&notice=${encodeURIComponent(`${group.name} deleted. Its members keep their roles.`)}`);
}

export async function addPlatformGroupMember(formData: FormData) {
  const { actorId } = await rolesMutation();
  const group = await loadPlatformGroup(String(formData.get("groupId") ?? ""));
  const userId = String(formData.get("userId") ?? "");
  const user = UUID.test(userId) ? await rawPrisma().user.findFirst({ where: { id: userId, deletedAt: null } }) : null;
  if (!user) redirect(groupHref(group.id, "error", "Unknown person."));
  const added = await platformTx(async (tx) => {
    if (await tx.platformUserGroupMember.findUnique({ where: { groupId_userId: { groupId: group.id, userId } } })) return false;
    await tx.platformUserGroupMember.create({ data: { groupId: group.id, userId, addedById: actorId } });
    return true;
  });
  if (added) await appendPlatformAudit({ actorId, action: "user_group.member_added", targetType: "platform_user_group", targetId: group.id, metadata: { group: group.name, userId } });
  redirect(groupHref(group.id, "notice", "Added to the group. It applies in every organization they belong to."));
}

export async function removePlatformGroupMember(formData: FormData) {
  const { actorId } = await rolesMutation();
  const group = await loadPlatformGroup(String(formData.get("groupId") ?? ""));
  const userId = String(formData.get("userId") ?? "");
  const removed = await platformTx((tx) => tx.platformUserGroupMember.deleteMany({ where: { groupId: group.id, userId } }));
  if (removed.count > 0) {
    await appendPlatformAudit({ actorId, action: "user_group.member_removed", targetType: "platform_user_group", targetId: group.id, metadata: { group: group.name, userId } });
  }
  redirect(groupHref(group.id, "notice", "Removed from the group."));
}

export async function savePlatformGroupApps(formData: FormData) {
  const { actorId } = await rolesMutation();
  const group = await loadPlatformGroup(String(formData.get("groupId") ?? ""));
  const form = readGroupAppForm(formData, groupAppSections(allModuleIds()));
  if ("error" in form) redirect(groupHref(group.id, "error", form.error));
  const change = await platformTx(async (tx) => {
    const rows = await tx.platformUserGroupApp.findMany({ where: { groupId: group.id } });
    const current: Record<string, GroupAppLevel> = Object.fromEntries(rows.map((row) => [row.moduleId, row.level]));
    const next = groupAppChanges({ current, desired: form.desired });
    if (next.remove.length > 0) await tx.platformUserGroupApp.deleteMany({ where: { groupId: group.id, moduleId: { in: next.remove } } });
    for (const row of next.set) {
      await tx.platformUserGroupApp.upsert({
        where: { groupId_moduleId: { groupId: group.id, moduleId: row.moduleId } },
        create: { groupId: group.id, moduleId: row.moduleId, level: row.level },
        update: { level: row.level },
      });
    }
    return next;
  });
  if (change.set.length + change.remove.length > 0) {
    await appendPlatformAudit({
      actorId,
      action: "user_group.access_updated",
      targetType: "platform_user_group",
      targetId: group.id,
      metadata: { group: group.name, set: change.set.map((row) => `${row.moduleId}:${row.level}`).join(","), removed: change.remove.join(",") },
    });
  }
  redirect(groupHref(group.id, "notice", change.set.length + change.remove.length > 0 ? "Group access saved." : "Nothing changed."));
}
