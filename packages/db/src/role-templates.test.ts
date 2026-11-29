import { randomBytes } from "node:crypto";
import { execSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { can } from "@pubcommand/core";
import { moduleRegistry } from "@pubcommand/modules";
import { PrismaClient } from "@prisma/client";
import { loadAccessSubject } from "./access";
import { provisionOrganization } from "./provision";
import { deletePlatformRoleTemplate, ensurePlatformRoleTemplates, loadRoleTemplates, resetRoleToTemplate, syncRoleTemplatesForAll } from "./role-templates";
import { createTenantClient, tenantDb } from "./tenant";

const databaseUrl = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
process.env.DATABASE_URL = databaseUrl;

const permissionModules = moduleRegistry.permissionModules();
const ALL = Object.keys(permissionModules);

describe("platform role templates and groups", () => {
  const db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const suffix = randomBytes(4).toString("hex");
  const emails = [`rt-creator-${suffix}@example.com`, `rt-admin-${suffix}@example.com`, `rt-member-${suffix}@example.com`];
  const orgIds: string[] = [];
  let planId = "";
  let templateId = "";
  let platformGroupId = "";
  let memberId = "";

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", {
      cwd: new URL("..", import.meta.url).pathname,
      env: process.env,
      stdio: "inherit",
    });
    const plan = await db.plan.create({ data: { key: `rt-${suffix}`, name: "RT", seatLimit: 5, monthlyPriceCents: 0 } });
    planId = plan.id;
    await db.planModule.createMany({ data: ["forms", "websites"].map((moduleId) => ({ planId, moduleId })) });
    const creator = await db.user.create({ data: { email: emails[0]!, passwordHash: null } });
    for (const n of [1, 2]) {
      const org = await provisionOrganization({
        name: `Role Templates ${n}`,
        slug: `rt${n}-${suffix}`,
        planId,
        adminEmail: emails[1]!,
        actorId: creator.id,
        actorEmail: creator.email,
        permissionKeys: ALL,
      });
      orgIds.push(org.organizationId);
    }
  });

  afterAll(async () => {
    for (const id of orgIds) {
      await db.membership.deleteMany({ where: { organizationId: id } });
      await db.organization.deleteMany({ where: { id } });
      for (const table of ["role_app_overrides", "user_group_apps", "user_group_members", "user_groups"]) {
        await db.$executeRawUnsafe(`DELETE FROM "${table}" WHERE organization_id = $1::uuid`, id);
      }
    }
    if (platformGroupId) await db.platformUserGroup.deleteMany({ where: { id: platformGroupId } });
    if (templateId) await db.platformRoleTemplate.deleteMany({ where: { id: templateId } });
    await db.user.deleteMany({ where: { email: { in: emails } } });
    if (planId) await db.plan.deleteMany({ where: { id: planId } });
    await db.$disconnect();
  });

  it("a new organization's built-in roles follow the built-in templates, with nothing customized", async () => {
    const templates = await loadRoleTemplates();
    expect(templates.map((template) => template.slug)).toEqual(expect.arrayContaining(["owner", "admin", "editor", "user"]));
    const roles = await db.role.findMany({ where: { organizationId: orgIds[0] }, include: { appOverrides: true } });
    for (const slug of ["owner", "admin", "editor", "user"]) {
      const role = roles.find((row) => row.slug === slug);
      expect(role?.templateId).toBe(templates.find((template) => template.slug === slug)?.id);
      expect(role?.appOverrides).toEqual([]);
    }
  });

  it("linking an existing role that differs marks those apps customized and changes no grant", async () => {
    const user = await db.role.findFirstOrThrow({ where: { organizationId: orgIds[1], slug: "user" }, include: { grants: true } });
    // One transaction: another suite's sync running in parallel must not see the role half-changed.
    await db.$transaction([
      db.role.update({ where: { id: user.id }, data: { templateId: null } }),
      db.rolePermission.create({ data: { organizationId: orgIds[1]!, roleId: user.id, permission: "forms.write", effect: "ALLOW" } }),
    ]);
    const before = (await db.rolePermission.findMany({ where: { roleId: user.id } })).map((row) => row.permission).sort();
    await syncRoleTemplatesForAll();
    const after = await db.role.findFirstOrThrow({ where: { id: user.id }, include: { grants: true, appOverrides: true } });
    expect(after.templateId).not.toBeNull();
    expect(after.appOverrides.map((row) => row.moduleId)).toEqual(["forms"]);
    expect(after.grants.map((row) => row.permission).sort()).toEqual(before);
  });

  it("an organization's own role that shares a platform role's slug is never linked or renamed", async () => {
    const own = await db.role.create({
      data: { organizationId: orgIds[0]!, slug: `team-${suffix}`, name: "Content team", isSystem: false },
    });
    const template = await db.platformRoleTemplate.create({ data: { slug: `team-${suffix}`, name: "Team", isSystem: false } });
    try {
      await syncRoleTemplatesForAll();
      const after = await db.role.findUniqueOrThrow({ where: { id: own.id } });
      expect(after.templateId).toBeNull();
      expect(after.name).toBe("Content team");
      // The other organization had no such role, so it gets one that follows the template.
      const created = await db.role.findFirst({ where: { organizationId: orgIds[1], slug: `team-${suffix}` } });
      expect(created?.templateId).toBe(template.id);
    } finally {
      await db.role.deleteMany({ where: { slug: `team-${suffix}` } });
      await db.platformRoleTemplate.delete({ where: { id: template.id } });
    }
  });

  it("a new platform role reaches every organization, and changes follow except customized apps", async () => {
    const template = await db.platformRoleTemplate.create({
      data: { slug: `copywriter-${suffix}`, name: "Copywriter", grants: { create: [{ permission: "forms.read" }, { permission: "forms.write" }] } },
    });
    templateId = template.id;
    const first = await syncRoleTemplatesForAll({ templateIds: [template.id] });
    expect(first.rolesCreated).toBeGreaterThanOrEqual(2);
    const roleIn = (organizationId: string) =>
      db.role.findFirstOrThrow({ where: { organizationId, slug: template.slug }, include: { grants: true, appOverrides: true } });
    expect((await roleIn(orgIds[0]!)).grants.map((row) => row.permission).sort()).toEqual(["forms.read", "forms.write"]);

    // Org 2 customizes Forms (View only).
    const custom = await roleIn(orgIds[1]!);
    await db.$transaction([
      db.roleAppOverride.create({ data: { organizationId: orgIds[1]!, roleId: custom.id, moduleId: "forms" } }),
      db.rolePermission.deleteMany({ where: { roleId: custom.id, permission: "forms.write" } }),
    ]);

    await db.platformRoleTemplateGrant.create({ data: { templateId: template.id, permission: "websites.read" } });
    await db.platformRoleTemplateGrant.deleteMany({ where: { templateId: template.id, permission: "forms.read" } });
    await syncRoleTemplatesForAll({ templateIds: [template.id] });
    expect((await roleIn(orgIds[0]!)).grants.map((row) => row.permission).sort()).toEqual(["forms.write", "websites.read"]);
    expect((await roleIn(orgIds[1]!)).grants.map((row) => row.permission).sort()).toEqual(["forms.read", "websites.read"]);
    // Idempotent.
    const again = await syncRoleTemplatesForAll({ templateIds: [template.id] });
    expect(again.grantsAdded + again.grantsRemoved + again.rolesCreated + again.rolesLinked).toBe(0);
  });

  it("reset to platform default copies the template back and forgets the customization", async () => {
    const role = await db.role.findFirstOrThrow({ where: { organizationId: orgIds[1], slug: `copywriter-${suffix}` } });
    const result = await resetRoleToTemplate({ organizationId: orgIds[1]!, roleId: role.id, moduleIds: null, actorRoleId: "someone-else" });
    expect(result).toMatchObject({ ok: true, add: ["forms.write"], remove: ["forms.read"] });
    const after = await db.role.findFirstOrThrow({ where: { id: role.id }, include: { grants: true, appOverrides: true } });
    expect(after.appOverrides).toEqual([]);
    expect(after.grants.map((row) => row.permission).sort()).toEqual(["forms.write", "websites.read"]);
  });

  it("groups add app access on top of the role; member exclusions and entitlement still win", async () => {
    const member = await db.user.create({ data: { email: emails[2]!, passwordHash: null } });
    memberId = member.id;
    const orgId = orgIds[0]!;
    const userRole = await db.role.findFirstOrThrow({ where: { organizationId: orgId, slug: "user" } });
    await db.membership.create({ data: { organizationId: orgId, userId: member.id, roleId: userRole.id, status: "ACTIVE" } });
    const scope = { organizationId: orgId };
    let subject = await loadAccessSubject(orgId, member.id, permissionModules);
    expect(can(subject!, "forms.write", scope)).toBe(false);

    const tenant = tenantDb(orgId);
    const group = await tenant.userGroup.create({ data: { organizationId: orgId, slug: "copy", name: "Copy" } });
    await tenant.userGroupMember.create({ data: { organizationId: orgId, groupId: group.id, userId: member.id } });
    await tenant.userGroupApp.create({ data: { organizationId: orgId, groupId: group.id, moduleId: "forms", level: "EDIT" } });
    const platform = await db.platformUserGroup.create({
      data: {
        slug: `editors-${suffix}`,
        name: "Editors",
        members: { create: [{ userId: member.id }] },
        apps: { create: [{ moduleId: "websites", level: "EDIT" }, { moduleId: "charts", level: "EDIT" }] },
      },
    });
    platformGroupId = platform.id;

    subject = await loadAccessSubject(orgId, member.id, permissionModules);
    expect(can(subject!, "forms.write", scope)).toBe(true);
    expect(can(subject!, "websites.write", scope)).toBe(true);
    // Charts is not in the plan: the platform group cannot reach it.
    expect(can(subject!, "charts.write", scope)).toBe(false);

    // The member's own "No access" for Websites beats the group.
    await tenant.memberAppAccess.create({ data: { organizationId: orgId, userId: member.id, moduleId: "websites", level: "NONE" } });
    subject = await loadAccessSubject(orgId, member.id, permissionModules);
    expect(can(subject!, "websites.read", scope)).toBe(false);
    expect(can(subject!, "forms.write", scope)).toBe(true);

    // The organization group does not apply in the other organization.
    const otherUser = await db.role.findFirstOrThrow({ where: { organizationId: orgIds[1], slug: "user" } });
    await db.membership.create({ data: { organizationId: orgIds[1]!, userId: member.id, roleId: otherUser.id, status: "ACTIVE" } });
    const other = await loadAccessSubject(orgIds[1]!, member.id, permissionModules);
    expect(can(other!, "forms.write", { organizationId: orgIds[1]! })).toBe(true); // org 2's User role has forms.write (customized above)
    expect(can(other!, "websites.write", { organizationId: orgIds[1]! })).toBe(true); // platform group applies everywhere
    await db.rolePermission.deleteMany({ where: { roleId: otherUser.id, permission: "forms.write" } });
    const other2 = await loadAccessSubject(orgIds[1]!, member.id, permissionModules);
    expect(can(other2!, "forms.write", { organizationId: orgIds[1]! })).toBe(false);
  });

  it("organization groups and role overrides are isolated; platform tables need bypass_rls", async () => {
    const password = randomBytes(18).toString("hex");
    await db.$executeRawUnsafe(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pubcommand_app') THEN
          CREATE ROLE pubcommand_app LOGIN PASSWORD '${password}' NOSUPERUSER NOBYPASSRLS;
        ELSE
          ALTER ROLE pubcommand_app WITH LOGIN PASSWORD '${password}' NOSUPERUSER NOBYPASSRLS;
        END IF;
      END $$;
    `);
    await db.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO pubcommand_app`);
    await db.$executeRawUnsafe(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO pubcommand_app`);
    await db.$executeRawUnsafe(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO pubcommand_app`);
    const url = new URL(databaseUrl);
    url.username = "pubcommand_app";
    url.password = password;
    const app = new PrismaClient({ datasources: { db: { url: url.toString() } } });
    try {
      const [orgA, orgB] = orgIds as [string, string];
      const asB = createTenantClient(app, orgB);
      expect(await asB.userGroup.findMany({ where: { organizationId: orgA } })).toEqual([]);
      expect(await asB.userGroupMember.findMany({})).toEqual([]);
      const seenOverrides = await app.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_org_id', ${orgB}, true)`;
        return tx.roleAppOverride.findMany({});
      });
      expect(seenOverrides.every((row) => row.organizationId === orgB)).toBe(true);
      await expect(asB.userGroup.create({ data: { organizationId: orgA, slug: "x", name: "X" } })).rejects.toThrow();
      // Without bypass_rls the platform tables read as empty, even inside an organization.
      const plain = await app.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_org_id', ${orgB}, true)`;
        return [await tx.platformRoleTemplate.count(), await tx.platformUserGroupMember.count()];
      });
      expect(plain).toEqual([0, 0]);
      const bypassed = await app.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
        return tx.platformRoleTemplate.count();
      });
      expect(bypassed).toBeGreaterThanOrEqual(4);
    } finally {
      await app.$disconnect();
    }
  });

  it("a built-in role picks up a new app's defaults once and never re-adds what staff removed from a known app", async () => {
    const user = await db.platformRoleTemplate.findUniqueOrThrow({ where: { slug: "user" } });
    const formsRead = ALL.filter((key) => permissionModules[key] === "forms" && key.endsWith(".read"));
    expect(formsRead.length).toBeGreaterThan(0);
    // Pretend Forms is a brand-new app the template has never seen.
    await db.platformRoleTemplateGrant.deleteMany({ where: { templateId: user.id, permission: { in: formsRead } } });
    await db.platformRoleTemplate.update({ where: { id: user.id }, data: { knownModules: user.knownModules.filter((id) => id !== "forms") } });
    await db.$transaction((tx) => ensurePlatformRoleTemplates(tx));
    const after = await db.platformRoleTemplateGrant.findMany({ where: { templateId: user.id, permission: { in: formsRead } } });
    expect(after.length).toBe(formsRead.length);
    // Now known: removing it again (a staff edit) sticks across boots.
    await db.platformRoleTemplateGrant.deleteMany({ where: { templateId: user.id, permission: { in: formsRead } } });
    await db.$transaction((tx) => ensurePlatformRoleTemplates(tx));
    expect(await db.platformRoleTemplateGrant.count({ where: { templateId: user.id, permission: { in: formsRead } } })).toBe(0);
    await db.platformRoleTemplateGrant.createMany({ data: formsRead.map((permission) => ({ templateId: user.id, permission })), skipDuplicates: true });
  });

  it("deleting a platform role deletes unused org roles and keeps used ones as the org's own", async () => {
    const used = await db.role.findFirstOrThrow({ where: { organizationId: orgIds[0], slug: `copywriter-${suffix}` } });
    await db.membership.updateMany({ where: { organizationId: orgIds[0], userId: memberId }, data: { roleId: used.id } });
    const result = await deletePlatformRoleTemplate(templateId);
    // Other suites running in parallel may have organizations with this role too: count at least ours.
    expect(result?.rolesKept).toBeGreaterThanOrEqual(1);
    expect(result?.rolesDeleted).toBeGreaterThanOrEqual(1);
    templateId = "";
    const kept = await db.role.findFirstOrThrow({ where: { id: used.id } });
    expect(kept.templateId).toBeNull();
    expect(await db.role.count({ where: { organizationId: orgIds[1], slug: `copywriter-${suffix}` } })).toBe(0);
    const builtIn = (await loadRoleTemplates()).find((template) => template.slug === "user")!;
    expect(await deletePlatformRoleTemplate(builtIn.id)).toBeNull();
  });
});
