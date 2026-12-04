import { describe, expect, it } from "vitest";
import { classifyPermissions, memberAppAccessRules } from "./member-access";
import type { ModuleManifest } from "./modules";
import { can, type AccessSubject } from "./permissions";
import {
  GROUP_ACCESS_ROLE_ID,
  groupAccessGrants,
  groupAppChangeBlocked,
  groupAppChanges,
  groupLevelOptions,
  mergeGroupLevels,
  modulesDifferingFromTemplate,
  overridesAfterSave,
  permissionModuleMap,
  roleOverrideBlocked,
  systemTemplatePermissions,
  templateDeleteBlocked,
  templateGrantChangeBlocked,
  templateRoleChanges,
  validateNamedDraft,
} from "./role-templates";

function manifest(id: string, permissions: ModuleManifest["permissions"]): ModuleManifest {
  return { id, slug: id, name: id, description: "", nav: [], routes: [], permissions, events: [], jobs: [], settingsSchema: {}, planEntitlement: id };
}

const manifests = [
  manifest("websites", [
    { key: "websites.read", description: "" },
    { key: "websites.write", description: "" },
    { key: "websites.publish", description: "" },
    { key: "websites.settings", description: "", access: "admin" },
  ]),
  manifest("forms", [
    { key: "forms.read", description: "" },
    { key: "forms.write", description: "" },
  ]),
  manifest("miniblog", [
    { key: "miniblog.read", description: "" },
    { key: "miniblog.write", description: "" },
    { key: "miniblog.publish", description: "" },
  ]),
  manifest("settings", [
    { key: "settings.manage", description: "", access: "admin" },
    { key: "settings.users.manage", description: "", access: "admin" },
    { key: "settings.roles.manage", description: "", access: "admin" },
  ]),
];
const classified = classifyPermissions(manifests);
const moduleOf = permissionModuleMap(classified);

describe("system templates", () => {
  it("start with the same permissions organizations had before templates", () => {
    expect(systemTemplatePermissions("user", manifests)).toEqual(["forms.read", "miniblog.read", "websites.read"]);
    expect(systemTemplatePermissions("editor", manifests)).toEqual([
      "forms.read",
      "miniblog.publish",
      "miniblog.read",
      "miniblog.write",
      "websites.publish",
      "websites.read",
      "websites.write",
    ]);
    expect(systemTemplatePermissions("admin", manifests)).toHaveLength(12);
    expect(systemTemplatePermissions("owner", manifests)).toEqual(systemTemplatePermissions("admin", manifests));
  });
});

describe("following a template", () => {
  const template = ["forms.read", "forms.write", "websites.read"];

  it("finds the apps where a role differs from its template", () => {
    expect(modulesDifferingFromTemplate({ current: template, template, moduleOf })).toEqual([]);
    expect(modulesDifferingFromTemplate({ current: ["forms.read", "websites.read", "websites.write", "old.key"], template, moduleOf })).toEqual([
      "forms",
      "websites",
    ]);
  });

  it("copies the template into apps that are not customized and leaves customized apps and retired keys alone", () => {
    const change = templateRoleChanges({
      current: ["forms.read", "websites.read", "websites.write", "miniblog.read", "old.key"],
      template,
      overridden: ["websites"],
      moduleOf,
    });
    expect(change).toEqual({ add: ["forms.write"], remove: ["miniblog.read"] });
  });

  it("is idempotent", () => {
    const first = templateRoleChanges({ current: [], template, overridden: [], moduleOf });
    expect(first.add).toEqual(template);
    expect(templateRoleChanges({ current: first.add, template, overridden: [], moduleOf })).toEqual({ add: [], remove: [] });
  });

  it("marks saved apps customized only while they differ, so saving the default again resets them", () => {
    expect(overridesAfterSave({ saved: ["forms.read", "websites.read"], template, touchedModules: ["forms"], moduleOf })).toEqual({ mark: ["forms"], clear: [] });
    expect(overridesAfterSave({ saved: template, template, touchedModules: ["forms", "websites"], moduleOf })).toEqual({ mark: [], clear: ["forms", "websites"] });
  });
});

describe("guards", () => {
  it("org admins cannot change apps the organization does not have, the Owner, or lock themselves out", () => {
    expect(roleOverrideBlocked({ roleSlug: "editor", isActorsRole: false, remove: [], moduleEntitled: false })).toMatch(/does not have/);
    expect(roleOverrideBlocked({ roleSlug: "owner", isActorsRole: false, remove: [], moduleEntitled: true })).toMatch(/Owner/);
    expect(roleOverrideBlocked({ roleSlug: "admin", isActorsRole: true, remove: ["settings.roles.manage"], moduleEntitled: true })).toMatch(/own role/);
    expect(roleOverrideBlocked({ roleSlug: "admin", isActorsRole: false, remove: ["settings.roles.manage"], moduleEntitled: true })).toBeNull();
  });

  it("staff cannot edit the Owner template or take user/role management from Admin", () => {
    expect(templateGrantChangeBlocked({ slug: "owner", remove: [] })).toMatch(/Owner/);
    expect(templateGrantChangeBlocked({ slug: "admin", remove: ["settings.users.manage"] })).toMatch(/Admin/);
    expect(templateGrantChangeBlocked({ slug: "admin", remove: ["forms.write"] })).toBeNull();
    expect(templateGrantChangeBlocked({ slug: "copy-chief", remove: ["settings.users.manage"] })).toBeNull();
  });

  it("built-in templates cannot be deleted", () => {
    expect(templateDeleteBlocked({ slug: "user", isSystem: true })).toMatch(/Built-in/);
    expect(templateDeleteBlocked({ slug: "editor", isSystem: false })).toMatch(/Built-in/);
    expect(templateDeleteBlocked({ slug: "copywriter", isSystem: false })).toMatch(/Built-in/);
    expect(templateDeleteBlocked({ slug: "copy-chief", isSystem: false })).toBeNull();
  });

  it("validates names", () => {
    expect(validateNamedDraft({ name: "  Copy   Writer " }, "role")).toEqual({ ok: true, name: "Copy Writer", slug: "copy-writer", description: "" });
    expect(validateNamedDraft({ name: "x" }, "group").ok).toBe(false);
    expect(validateNamedDraft({ name: "!!!" }, "group").ok).toBe(false);
  });
});

describe("groups", () => {
  it("offers only levels the app has, and never admin-only apps", () => {
    expect(groupLevelOptions("forms", classified)).toEqual(["VIEW", "EDIT"]);
    expect(groupLevelOptions("websites", classified)).toEqual(["VIEW", "EDIT", "MANAGE"]);
    expect(groupAppChangeBlocked({ moduleId: "settings", level: "MANAGE", moduleEntitled: true, classified })).toMatch(/role only/);
    expect(groupAppChangeBlocked({ moduleId: "forms", level: "MANAGE", moduleEntitled: true, classified })).toMatch(/level/);
    expect(groupAppChangeBlocked({ moduleId: "forms", level: "EDIT", moduleEntitled: false, classified })).toMatch(/does not have/);
    expect(groupAppChangeBlocked({ moduleId: "forms", level: "NONE", moduleEntitled: true, classified })).toBeNull();
  });

  it("writes only the apps whose level changed", () => {
    expect(groupAppChanges({ current: { forms: "VIEW", websites: "EDIT" }, desired: { forms: "EDIT", websites: "NONE", miniblog: "NONE" } })).toEqual({
      set: [{ moduleId: "forms", level: "EDIT" }],
      remove: ["websites"],
    });
  });

  it("merges several groups, highest level wins", () => {
    expect(
      mergeGroupLevels([
        { moduleId: "forms", level: "VIEW" },
        { moduleId: "forms", level: "EDIT" },
        { moduleId: "websites", level: "MANAGE" },
        { moduleId: "websites", level: "VIEW" },
      ]),
    ).toEqual({ forms: "EDIT", websites: "MANAGE" });
  });

  it("adds access on top of the role; member exclusions and entitlement still win", () => {
    const groups = groupAccessGrants({ levels: { forms: "EDIT", websites: "VIEW" }, classified });
    expect(groups.every((grant) => grant.roleId === GROUP_ACCESS_ROLE_ID && grant.effect === "allow")).toBe(true);
    const member = memberAppAccessRules({ userId: "u1", levels: { websites: "NONE" }, classified });
    const subject: AccessSubject = {
      userId: "u1",
      organizationId: "org",
      roleId: "role-user",
      membershipBrandId: null,
      membershipWorkspaceId: null,
      grants: [{ permission: "forms.read", effect: "allow", brandId: null, workspaceId: null, roleId: "role-user" }, ...groups, ...member.grants],
      exclusions: member.exclusions,
      entitledModuleIds: ["forms", "websites", "settings"],
      permissionModules: moduleOf,
    };
    const scope = { organizationId: "org" };
    expect(can(subject, "forms.write", scope)).toBe(true);
    expect(can(subject, "websites.read", scope)).toBe(false);
    expect(can({ ...subject, entitledModuleIds: ["settings"] }, "forms.write", scope)).toBe(false);
  });
});
