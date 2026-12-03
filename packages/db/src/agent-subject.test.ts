import { randomBytes, randomUUID } from "node:crypto";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { AGENT_NEVER_PERMISSIONS, can } from "@pubcommand/core";
import { moduleRegistry } from "@pubcommand/modules";
import { loadAccessSubject, loadAgentSubject } from "./access";
import { createAgentMember } from "./agents";
import { activateInvitedMemberships, provisionOrganization } from "./provision";

const databaseUrl = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
process.env.DATABASE_URL = databaseUrl;

const modules = moduleRegistry.permissionModules();
const allows = (subject: Awaited<ReturnType<typeof loadAgentSubject>>) =>
  new Set((subject?.grants ?? []).filter((grant) => grant.effect === "allow").map((grant) => grant.permission));

describe("loadAgentSubject (the one place an agent's access is built)", () => {
  const db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const suffix = randomBytes(4).toString("hex");
  const ownerEmail = `level-owner-${suffix}@example.com`;
  const actorEmail = `level-staff-${suffix}@example.com`;
  let organizationId = "";
  let ownerId = "";
  let actorId = "";
  let planId = "";
  const extraUsers: string[] = [];

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("..", import.meta.url).pathname, env: process.env, stdio: "inherit" });
    actorId = (await db.user.create({ data: { email: actorEmail, passwordHash: null } })).id;
    planId = (await db.plan.create({ data: { key: `levels-${suffix}`, name: "Levels", seatLimit: 3, monthlyPriceCents: 0 } })).id;
    for (const moduleId of ["websites", "miniblog", "knowledge"]) await db.planModule.create({ data: { planId, moduleId } });
    const created = await provisionOrganization({ name: "Level Desk", slug: `levels-${suffix}`, planId, adminEmail: ownerEmail, actorId, actorEmail, permissionKeys: Object.keys(modules) });
    organizationId = created.organizationId;
    ownerId = (await db.user.findUniqueOrThrow({ where: { email: ownerEmail } })).id;
    await activateInvitedMemberships(ownerId);
  });

  afterAll(async () => {
    const agentUsers = await db.aiAgent.findMany({ where: { organizationId }, select: { userId: true } });
    await db.organization.deleteMany({ where: { id: organizationId } });
    await db.user.deleteMany({ where: { OR: [{ email: { in: [ownerEmail, actorEmail] } }, { id: { in: [...agentUsers.map((row) => row.userId), ...extraUsers] } }] } });
    await db.plan.deleteMany({ where: { id: planId } });
    await db.$disconnect();
  });

  async function orgAgent(level?: "org_viewer" | "org_editor" | "org_admin" | "custom", customAccess?: Record<string, unknown>) {
    const created = await createAgentMember({ organizationId, ownerUserId: ownerId, name: `Agent ${level ?? "role"}`, platform: "claude", connection: "key", actorId: ownerId, ...(level ? { level, customAccess } : {}) });
    const row = await db.aiAgent.findUniqueOrThrow({ where: { id: created.agentId } });
    return row;
  }

  it("builds each org level from the level, never past it", async () => {
    const scope = { organizationId, brandId: null };
    const viewer = await loadAgentSubject(organizationId, await orgAgent("org_viewer"), modules);
    expect(can(viewer!, "websites.read", scope)).toBe(true);
    expect(can(viewer!, "websites.write", scope)).toBe(false);
    // Not in the plan: no level reaches it.
    expect(can(viewer!, "forms.read", scope)).toBe(false);

    const editor = await loadAgentSubject(organizationId, await orgAgent("org_editor"), modules);
    expect(can(editor!, "websites.write", scope)).toBe(true);
    expect(can(editor!, "websites.settings", scope)).toBe(false);
    expect(can(editor!, "miniblog.manage", scope)).toBe(false);
    expect(can(editor!, "settings.manage", scope)).toBe(false);

    const admin = await loadAgentSubject(organizationId, await orgAgent("org_admin"), modules);
    expect(can(admin!, "websites.settings", scope)).toBe(true);
    expect(can(admin!, "settings.manage", scope)).toBe(true);
    for (const key of AGENT_NEVER_PERMISSIONS) expect(allows(admin).has(key), key).toBe(false);
  });

  it("limits Custom to its apps and to Admin at most", async () => {
    const scope = { organizationId, brandId: null };
    const custom = await loadAgentSubject(organizationId, await orgAgent("custom", { apps: { websites: "EDIT" } }), modules);
    expect(can(custom!, "websites.write", scope)).toBe(true);
    expect(can(custom!, "miniblog.read", scope)).toBe(false);
    const all = await loadAgentSubject(organizationId, await orgAgent("custom", { apps: Object.fromEntries(Object.values(modules).map((id) => [id, "MANAGE"])) }), modules);
    const admin = allows(await loadAgentSubject(organizationId, await orgAgent("org_admin"), modules));
    expect([...allows(all)].every((key) => admin.has(key))).toBe(true);
  });

  it("keeps a migrated agent's role access, minus what no agent ever does", async () => {
    const agent = await orgAgent();
    expect(agent).toMatchObject({ level: "custom", accessFromRole: true });
    const fromRole = await loadAccessSubject(organizationId, agent.userId, modules);
    const never = new Set(AGENT_NEVER_PERMISSIONS);
    // The agent copied its owner's role (Owner here), which can manage people, roles and agents.
    expect(fromRole!.grants.some((grant) => never.has(grant.permission))).toBe(true);
    const subject = await loadAgentSubject(organizationId, agent, modules);
    expect(subject).toEqual({ ...fromRole, grants: fromRole!.grants.filter((grant) => !never.has(grant.permission)) });
    const scope = { organizationId, brandId: null };
    for (const key of AGENT_NEVER_PERMISSIONS) expect(can(subject!, key, scope), key).toBe(false);
    expect(can(subject!, "settings.manage", scope)).toBe(true);
  });

  it("gives a platform agent its level in an organization, not the super admin subject", async () => {
    const userId = (await db.user.create({ data: { email: `level-platform-${suffix}@agents.pubcommand.invalid`, passwordHash: null } })).id;
    extraUsers.push(userId);
    const scope = { organizationId, brandId: null };
    const admin = await loadAgentSubject(organizationId, { userId, scope: "platform", level: "platform_admin" }, modules);
    expect(admin?.roleId).toBe("agent-level:platform_admin");
    expect(can(admin!, "websites.settings", scope)).toBe(true);
    for (const key of AGENT_NEVER_PERMISSIONS) expect(allows(admin).has(key), key).toBe(false);
    const viewer = await loadAgentSubject(organizationId, { userId, scope: "platform", level: "platform_viewer" }, modules);
    expect(can(viewer!, "websites.read", scope)).toBe(true);
    expect(can(viewer!, "websites.write", scope)).toBe(false);
    const editor = await loadAgentSubject(organizationId, { userId, scope: "platform", level: "platform_editor" }, modules);
    expect(can(editor!, "websites.write", scope)).toBe(true);
    expect(can(editor!, "websites.settings", scope)).toBe(false);
    // Levels never cross audiences.
    expect(await loadAgentSubject(organizationId, { userId, scope: "platform", level: "org_admin" }, modules)).toBeNull();
    expect(await loadAgentSubject(organizationId, { userId: ownerId, scope: "organization", level: "platform_admin" }, modules)).toBeNull();
    // An organization agent without a membership there gets nothing.
    expect(await loadAgentSubject(organizationId, { userId, scope: "organization", level: "org_admin" }, modules)).toBeNull();
  });

  it("backfills existing agents: org agents keep their role, platform agents map from their switch", async () => {
    const consoleUser = async (name: string) => {
      const id = (await db.user.create({ data: { email: `bf-${name}-${suffix}@agents.pubcommand.invalid`, passwordHash: null } })).id;
      extraUsers.push(id);
      return id;
    };
    const rows = [
      { scope: "organization", allowAdminActions: false },
      { scope: "platform", allowAdminActions: true },
      { scope: "platform", allowAdminActions: false },
    ];
    const ids: string[] = [];
    for (const [index, row] of rows.entries()) {
      const id = randomUUID();
      ids.push(id);
      await db.aiAgent.create({ data: { id, organizationId, userId: await consoleUser(String(index)), ownerUserId: ownerId, name: `Backfill ${index}`, platform: "claude", scope: row.scope, allowAdminActions: row.allowAdminActions, level: "org_viewer", accessFromRole: false } });
    }
    const sql = readFileSync(new URL("../prisma/schema/migrations/20261203150000_agent_levels/migration.sql", import.meta.url), "utf8");
    const updates = sql.split("\n").filter((line) => line.startsWith('UPDATE "ai_agents"'));
    expect(updates).toHaveLength(2);
    const only = `WHERE "id" IN (${ids.map((id) => `'${id}'`).join(", ")}) AND `;
    for (const statement of updates) await db.$executeRawUnsafe(statement.replace("WHERE ", only));
    const after = await db.aiAgent.findMany({ where: { id: { in: ids } }, select: { id: true, level: true, accessFromRole: true } });
    const byId = new Map(after.map((row) => [row.id, row]));
    expect(byId.get(ids[0]!)).toMatchObject({ level: "custom", accessFromRole: true });
    expect(byId.get(ids[1]!)).toMatchObject({ level: "platform_admin", accessFromRole: false });
    expect(byId.get(ids[2]!)).toMatchObject({ level: "platform_viewer", accessFromRole: false });
  });
});
