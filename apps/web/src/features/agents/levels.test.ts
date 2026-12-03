import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isPlatformLevel, ORG_LEVELS, type AgentLevel } from "@pubcommand/core";
import { activateInvitedMemberships, createAgentMember, createPlatformAgent, platformTx, provisionOrganization, rawPrisma } from "@pubcommand/db";
import { agentLabels } from "./data";
import { displayActor, displayActors, PLATFORM_TEAM_NAME } from "./display-actor";
import { decideAgentLevelRequest, levelOptions, LevelError, nextRequestableLevel, pickedStartingLevel, requestAgentLevel, setOrgAgentLevel, STARTING_ORG_LEVELS } from "./levels";

/**
 * AI Agents MCP: org levels, level requests (create → request → approve or deny), who may do what,
 * the audit trail, and displayActor hiding platform agents from organizations.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

describe("level pickers", () => {
  it("only ever offers organization levels to organizations", () => {
    for (const option of levelOptions(ORG_LEVELS)) expect(isPlatformLevel(option.id as AgentLevel)).toBe(false);
    expect(STARTING_ORG_LEVELS).toEqual(["org_viewer", "org_editor", "org_admin"]);
    expect(levelOptions(STARTING_ORG_LEVELS).every((option) => option.description.length > 20)).toBe(true);
  });

  it("starts new agents as Org Viewer unless an org admin picked another org level", () => {
    expect(pickedStartingLevel("org_admin", false)).toBe("org_viewer");
    expect(pickedStartingLevel("", true)).toBe("org_viewer");
    expect(pickedStartingLevel("org_editor", true)).toBe("org_editor");
    expect(pickedStartingLevel("org_admin", true)).toBe("org_admin");
    // Never a platform level, and Custom is set on the Access page.
    expect(pickedStartingLevel("platform_admin", true)).toBe("org_viewer");
    expect(pickedStartingLevel("custom", true)).toBe("org_viewer");
  });

  it("asks for the next org level up", () => {
    expect(nextRequestableLevel({ level: "org_viewer" })).toBe("org_editor");
    expect(nextRequestableLevel({ level: "org_editor" })).toBe("org_admin");
    expect(nextRequestableLevel({ level: "org_admin" })).toBeNull();
    expect(nextRequestableLevel({ level: "custom", accessFromRole: true })).toBe("org_editor");
  });
});

describe("level requests and level changes on the database", () => {
  const suffix = randomBytes(4).toString("hex");
  const db = rawPrisma();
  const adminEmail = `levels-admin-${suffix}@example.com`;
  const memberEmail = `levels-member-${suffix}@example.com`;
  const staffEmail = `levels-staff-${suffix}@example.com`;
  let organizationId = "";
  let adminId = "";
  let memberId = "";
  let staffId = "";
  let planId = "";

  const audits = (action: string) => platformTx((tx) => tx.auditLog.findMany({ where: { organizationId, action } }));
  const agentRow = (agentId: string) => platformTx((tx) => tx.aiAgent.findUniqueOrThrow({ where: { id: agentId } }));
  const memberAgent = async (name: string) =>
    (await createAgentMember({ organizationId, ownerUserId: memberId, name, platform: "claude", connection: "oauth", level: "org_viewer", actorId: memberId })).agentId;

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    staffId = (await db.user.create({ data: { email: staffEmail } })).id;
    await db.platformStaff.create({ data: { userId: staffId, role: "SUPER_ADMIN" } });
    planId = (await db.plan.create({ data: { key: `levels-web-${suffix}`, name: "Levels test", seatLimit: 5, monthlyPriceCents: 0 } })).id;
    for (const moduleId of ["websites", "miniblog", "knowledge"]) await db.planModule.create({ data: { planId, moduleId } });
    const created = await provisionOrganization({ name: `Levels Org ${suffix}`, slug: `levels-web-${suffix}`, planId, adminEmail, actorId: staffId, actorEmail: staffEmail, permissionKeys: ["settings.manage"] });
    organizationId = created.organizationId;
    adminId = (await db.user.findUniqueOrThrow({ where: { email: adminEmail } })).id;
    await activateInvitedMemberships(adminId);
    memberId = (await db.user.create({ data: { email: memberEmail, name: "Mia Member" } })).id;
    const role = await platformTx((tx) => tx.role.findFirstOrThrow({ where: { organizationId }, orderBy: { name: "asc" } }));
    await platformTx((tx) => tx.membership.create({ data: { organizationId, userId: memberId, roleId: role.id, status: "ACTIVE" } }));
  });

  afterAll(async () => {
    const agentUsers = await platformTx((tx) => tx.aiAgent.findMany({ where: { organizationId }, select: { userId: true } }));
    await db.organization.deleteMany({ where: { id: organizationId } });
    await db.user.deleteMany({ where: { OR: [{ email: { in: [adminEmail, memberEmail, staffEmail] } }, { id: { in: agentUsers.map((row) => row.userId) } }] } });
    await db.platformAuditLog.deleteMany({ where: { actorId: staffId } }).catch(() => undefined);
    await db.plan.deleteMany({ where: { id: planId } });
  });

  it("create → request Org Editor → an admin approves: the agent gets the level, both steps audited", async () => {
    const agentId = await memberAgent("Mia's Claude");
    expect((await agentRow(agentId)).level).toBe("org_viewer");

    const request = await requestAgentLevel({ organizationId, agentId, requestedLevel: "org_editor", note: "Drafts our Mini-Blog posts", actorId: memberId });
    expect(request).toMatchObject({ status: "pending", requestedLevel: "org_editor", note: "Drafts our Mini-Blog posts" });
    expect((await audits("agents.level.requested")).some((row) => row.targetId === request.id && row.targetType === "ai_agent_level_request")).toBe(true);

    const result = await decideAgentLevelRequest({ organizationId, requestId: request.id, decision: "approve", actorId: adminId, canManage: true });
    expect(result).toMatchObject({ status: "approved", level: "org_editor" });
    const agent = await agentRow(agentId);
    expect(agent).toMatchObject({ level: "org_editor", accessFromRole: false, allowAdminActions: false });
    const decided = await platformTx((tx) => tx.aiAgentLevelRequest.findUniqueOrThrow({ where: { id: request.id } }));
    expect(decided).toMatchObject({ status: "approved", decidedById: adminId });
    expect(decided.decidedAt).toBeInstanceOf(Date);
    expect((await audits("agents.level.request_approved")).some((row) => row.targetId === request.id && row.actorId === adminId)).toBe(true);
    const changed = (await audits("agents.level.changed")).find((row) => row.targetId === agentId);
    expect(changed).toMatchObject({ targetType: "ai_agent", actorId: adminId, metadata: { from: "org_viewer", to: "org_editor" } });
  });

  it("allows one pending request per agent (also enforced by the database)", async () => {
    const agentId = await memberAgent("Mia's GrokBot");
    await requestAgentLevel({ organizationId, agentId, requestedLevel: "org_editor", actorId: memberId });
    await expect(requestAgentLevel({ organizationId, agentId, requestedLevel: "org_admin", actorId: memberId })).rejects.toThrow(LevelError);
    await expect(platformTx((tx) => tx.aiAgentLevelRequest.create({ data: { organizationId, agentId, requestedLevel: "org_admin", requestedById: memberId } }))).rejects.toThrow();
    expect(await platformTx((tx) => tx.aiAgentLevelRequest.count({ where: { agentId, status: "pending" } }))).toBe(1);
  });

  it("refuses requests from someone other than the owner, and levels that cannot be asked for", async () => {
    const agentId = await memberAgent("Mia's ChatGPT");
    await expect(requestAgentLevel({ organizationId, agentId, requestedLevel: "org_editor", actorId: adminId })).rejects.toThrow("owner");
    for (const level of ["platform_admin", "custom", "org_viewer"]) {
      await expect(requestAgentLevel({ organizationId, agentId, requestedLevel: level, actorId: memberId })).rejects.toThrow(LevelError);
    }
  });

  it("lets only admins decide; a denial keeps the level", async () => {
    const agentId = await memberAgent("Mia's Grok");
    const request = await requestAgentLevel({ organizationId, agentId, requestedLevel: "org_editor", actorId: memberId });
    // The owner (no agents.manage) cannot approve their own request.
    await expect(decideAgentLevelRequest({ organizationId, requestId: request.id, decision: "approve", actorId: memberId, canManage: false })).rejects.toThrow(LevelError);
    expect((await agentRow(agentId)).level).toBe("org_viewer");

    const denied = await decideAgentLevelRequest({ organizationId, requestId: request.id, decision: "deny", actorId: adminId, canManage: true });
    expect(denied.status).toBe("denied");
    expect((await agentRow(agentId)).level).toBe("org_viewer");
    expect((await audits("agents.level.request_denied")).some((row) => row.targetId === request.id)).toBe(true);
    // Decided once only.
    await expect(decideAgentLevelRequest({ organizationId, requestId: request.id, decision: "approve", actorId: adminId, canManage: true })).rejects.toThrow("already decided");
    // A new request is allowed after the decision.
    await expect(requestAgentLevel({ organizationId, agentId, requestedLevel: "org_editor", actorId: memberId })).resolves.toMatchObject({ status: "pending" });
  });

  it("sets org levels only, closes a pending request, and audits console changes on both logs", async () => {
    const agentId = await memberAgent("Mia's Other");
    await expect(setOrgAgentLevel({ organizationId, agentId, level: "org_editor", actorId: memberId, canManage: false })).rejects.toThrow(LevelError);
    await expect(setOrgAgentLevel({ organizationId, agentId, level: "platform_admin", actorId: adminId, canManage: true })).rejects.toThrow(LevelError);

    const request = await requestAgentLevel({ organizationId, agentId, requestedLevel: "org_editor", actorId: memberId });
    await setOrgAgentLevel({ organizationId, agentId, level: "org_admin", actorId: staffId, canManage: true, by: "console" });
    expect((await agentRow(agentId)).level).toBe("org_admin");
    // Set to another level than asked: the request is closed as denied.
    expect((await platformTx((tx) => tx.aiAgentLevelRequest.findUniqueOrThrow({ where: { id: request.id } }))).status).toBe("denied");
    expect((await audits("agents.level.changed")).some((row) => row.targetId === agentId && row.actorId === staffId)).toBe(true);
    const platformRows = await db.platformAuditLog.findMany({ where: { actorId: staffId, action: "agents.level.changed", targetId: agentId } });
    expect(platformRows).toHaveLength(1);
    expect(platformRows[0]!.metadata).toMatchObject({ organizationId, to: "org_admin" });

    // Custom keeps only org apps (never a platform part).
    await setOrgAgentLevel({ organizationId, agentId, level: "custom", customAccess: { apps: { websites: "EDIT" }, platform: ["admin"] }, actorId: adminId, canManage: true });
    expect(await agentRow(agentId)).toMatchObject({ level: "custom", accessFromRole: false, customAccess: { apps: { websites: "EDIT" } } });
  });

  it("displayActor: platform agents show as PubCommand team, the org's own agents keep their label", async () => {
    const orgAgentId = await memberAgent("Mia's Labelled");
    const orgAgentUser = (await agentRow(orgAgentId)).userId;
    // A platform agent (stored under this organization here, as under the console organization in production).
    const platform = await createPlatformAgent({ consoleOrganizationId: organizationId, ownerUserId: staffId, name: "Ops Claude (Platform)", platform: "claude", connection: "key", level: "platform_admin", actorId: staffId });

    const actors = await displayActors(organizationId, [platform.userId, orgAgentUser, memberId, null]);
    expect(actors.get(platform.userId)).toEqual({ userId: platform.userId, name: PLATFORM_TEAM_NAME, agent: null, platformTeam: true });
    expect(actors.get(orgAgentUser)).toMatchObject({ name: "Mia's Labelled", platformTeam: false, agent: { agentId: orgAgentId, ownerName: "Mia Member", level: "org_viewer" } });
    expect(actors.get(memberId)).toMatchObject({ name: "Mia Member", agent: null, platformTeam: false });
    expect(actors.size).toBe(3);
    expect(await displayActor(organizationId, null)).toBeNull();
    expect((await displayActor(organizationId, platform.userId))?.name).toBe(PLATFORM_TEAM_NAME);
    // agentLabels never labels a platform agent, even one stored under this organization.
    expect((await agentLabels(organizationId)).has(platform.userId)).toBe(false);
  });
});
