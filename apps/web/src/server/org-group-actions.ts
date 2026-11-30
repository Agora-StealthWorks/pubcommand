"use server";

import { groupAppChanges, validateNamedDraft, type GroupAppLevel } from "@pubcommand/core";
import { resetRoleToTemplate, tenantDb } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { groupAppSections, readGroupAppForm } from "@/features/roles/group-access";
import { orgAudit, orgMutation } from "./org-mutation";

/**
 * Settings → Roles & access: "Reset to platform default" and the organization's own groups.
 * Everything needs settings.roles.manage and runs on the tenant client.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function href(path: string, kind: "error" | "notice", message: string): string {
  return `${path}?${kind}=${encodeURIComponent(message)}`;
}

const GROUPS = "/settings/roles/groups";
const groupHref = (groupId: string) => (UUID.test(groupId) ? `${GROUPS}/${groupId}` : GROUPS);

export async function resetRoleDefault(formData: FormData) {
  const ctx = await orgMutation("settings.roles.manage");
  const roleId = String(formData.get("roleId") ?? "");
  const moduleId = String(formData.get("moduleId") ?? "") || null;
  if (!UUID.test(roleId)) redirect(href("/settings/roles", "error", "Unknown role."));
  const result = await resetRoleToTemplate({
    organizationId: ctx.resolved.id,
    roleId,
    moduleIds: moduleId ? [moduleId] : null,
    actorRoleId: ctx.subject.roleId,
  });
  if (!result.ok) redirect(href("/settings/roles", "error", result.message));
  await orgAudit(ctx, "role.reset_to_platform", "role", roleId, {
    role: result.roleName,
    apps: moduleId ?? "all",
    added: result.add.join(","),
    removed: result.remove.join(","),
  });
  redirect(href("/settings/roles", "notice", `${result.roleName} follows the platform default again${moduleId ? " for that app" : ""}.`));
}

async function loadGroup(ctx: Awaited<ReturnType<typeof orgMutation>>, groupId: string) {
  if (!UUID.test(groupId)) redirect(href(GROUPS, "error", "Unknown group."));
  const group = await tenantDb(ctx.resolved.id).userGroup.findFirst({ where: { id: groupId } });
  if (!group) redirect(href(GROUPS, "error", "Unknown group."));
  return group;
}

export async function createOrgGroup(formData: FormData) {
  const ctx = await orgMutation("settings.roles.manage");
  const draft = validateNamedDraft({ name: String(formData.get("name") ?? ""), description: String(formData.get("description") ?? "") }, "group");
  if (!draft.ok) redirect(href(GROUPS, "error", draft.message));
  const db = tenantDb(ctx.resolved.id);
  if (await db.userGroup.findFirst({ where: { slug: draft.slug } })) redirect(href(GROUPS, "error", "A group with that name already exists."));
  const group = await db.userGroup.create({
    data: { organizationId: ctx.resolved.id, slug: draft.slug, name: draft.name, description: draft.description, createdById: ctx.auth.user.id },
  });
  await orgAudit(ctx, "user_group.created", "user_group", group.id, { name: group.name });
  redirect(href(groupHref(group.id), "notice", `${group.name} created. Add people and choose its apps.`));
}

export async function updateOrgGroup(formData: FormData) {
  const ctx = await orgMutation("settings.roles.manage");
  const group = await loadGroup(ctx, String(formData.get("groupId") ?? ""));
  const draft = validateNamedDraft({ name: String(formData.get("name") ?? ""), description: String(formData.get("description") ?? "") }, "group");
  if (!draft.ok) redirect(href(groupHref(group.id), "error", draft.message));
  await tenantDb(ctx.resolved.id).userGroup.updateMany({ where: { id: group.id }, data: { name: draft.name, description: draft.description } });
  await orgAudit(ctx, "user_group.updated", "user_group", group.id, { from: group.name, to: draft.name });
  redirect(href(groupHref(group.id), "notice", "Group saved."));
}

export async function deleteOrgGroup(formData: FormData) {
  const ctx = await orgMutation("settings.roles.manage");
  const group = await loadGroup(ctx, String(formData.get("groupId") ?? ""));
  const db = tenantDb(ctx.resolved.id);
  await db.userGroupMember.deleteMany({ where: { groupId: group.id } });
  await db.userGroupApp.deleteMany({ where: { groupId: group.id } });
  await db.userGroup.deleteMany({ where: { id: group.id } });
  await orgAudit(ctx, "user_group.deleted", "user_group", group.id, { name: group.name });
  redirect(href(GROUPS, "notice", `${group.name} deleted. Its members keep their roles.`));
}

export async function addOrgGroupMember(formData: FormData) {
  const ctx = await orgMutation("settings.roles.manage");
  const group = await loadGroup(ctx, String(formData.get("groupId") ?? ""));
  const userId = String(formData.get("userId") ?? "");
  const db = tenantDb(ctx.resolved.id);
  const member = UUID.test(userId) ? await db.membership.findFirst({ where: { userId, status: { in: ["ACTIVE", "INVITED"] } } }) : null;
  if (!member) redirect(href(groupHref(group.id), "error", "Choose someone in this organization."));
  if (!(await db.userGroupMember.findFirst({ where: { groupId: group.id, userId } }))) {
    await db.userGroupMember.create({ data: { organizationId: ctx.resolved.id, groupId: group.id, userId, addedById: ctx.auth.user.id } });
    await orgAudit(ctx, "user_group.member_added", "user_group", group.id, { group: group.name, userId });
  }
  redirect(href(groupHref(group.id), "notice", "Added to the group."));
}

export async function removeOrgGroupMember(formData: FormData) {
  const ctx = await orgMutation("settings.roles.manage");
  const group = await loadGroup(ctx, String(formData.get("groupId") ?? ""));
  const userId = String(formData.get("userId") ?? "");
  const removed = await tenantDb(ctx.resolved.id).userGroupMember.deleteMany({ where: { groupId: group.id, userId } });
  if (removed.count > 0) await orgAudit(ctx, "user_group.member_removed", "user_group", group.id, { group: group.name, userId });
  redirect(href(groupHref(group.id), "notice", "Removed from the group."));
}

export async function saveOrgGroupApps(formData: FormData) {
  const ctx = await orgMutation("settings.roles.manage");
  const group = await loadGroup(ctx, String(formData.get("groupId") ?? ""));
  // Only apps this organization has are offered and read: a group can never reach past the plan.
  const sections = groupAppSections(ctx.subject.entitledModuleIds);
  const form = readGroupAppForm(formData, sections);
  if ("error" in form) redirect(href(groupHref(group.id), "error", form.error));
  const db = tenantDb(ctx.resolved.id);
  const rows = await db.userGroupApp.findMany({ where: { groupId: group.id } });
  const current: Record<string, GroupAppLevel> = Object.fromEntries(rows.map((row) => [row.moduleId, row.level]));
  const change = groupAppChanges({ current, desired: form.desired });
  if (change.remove.length > 0) await db.userGroupApp.deleteMany({ where: { groupId: group.id, moduleId: { in: change.remove } } });
  for (const row of change.set) {
    const updated = await db.userGroupApp.updateMany({ where: { groupId: group.id, moduleId: row.moduleId }, data: { level: row.level } });
    if (updated.count === 0) await db.userGroupApp.create({ data: { organizationId: ctx.resolved.id, groupId: group.id, moduleId: row.moduleId, level: row.level } });
  }
  if (change.set.length + change.remove.length > 0) {
    await orgAudit(ctx, "user_group.access_updated", "user_group", group.id, {
      group: group.name,
      set: change.set.map((row) => `${row.moduleId}:${row.level}`).join(","),
      removed: change.remove.join(","),
    });
  }
  redirect(href(groupHref(group.id), "notice", change.set.length + change.remove.length > 0 ? "Group access saved." : "Nothing changed."));
}
