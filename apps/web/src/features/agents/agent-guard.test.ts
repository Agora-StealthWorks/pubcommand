import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { activateInvitedMemberships, createAgentMember, createPlatformAgent, platformTx, provisionOrganization, rawPrisma } from "@pubcommand/db";
import type { AgentContext } from "./context";

/**
 * The server-action guard for AI agents (assertAgentMay, lib/auth.ts): an Editor's delete is refused
 * and sent back to its page with ?error= (so the page bridge reports it), a person is never affected,
 * and a Custom agent's deletes stay in the apps it manages (also for MCP tools). Settings → Users'
 * role and app-access actions refuse agent users. Against the local database.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
process.env.AUTH_SECRET ??= "test-secret-for-agent-guard-passes";

const requestHeaders = { current: new Headers() };
vi.mock("next/headers", () => ({ headers: async () => requestHeaders.current, cookies: async () => ({ get: () => undefined }) }));

const orgCtx = { current: null as null | Record<string, unknown> };
vi.mock("../../server/org-mutation", () => ({ orgMutation: async () => orgCtx.current, orgAudit: async () => undefined }));

const { AGENT_HEADER, makeAgentPass } = await import("./assertion");
const { assertAgentMay, readAgentFromRequest } = await import("@/lib/auth");
const { AGENT_REFUSED_MESSAGE, agentRefusal, refusalLocation } = await import("./agent-guard");
const { allTools, toolOffered } = await import("./tools");
const { changeMemberRole, setMemberAppAccess } = await import("../../server/org-actions");

/** The URL a server action redirected to (Next's redirect() throws with it in the digest), or null. */
async function redirectOf(run: Promise<unknown>): Promise<string | null> {
  try {
    await run;
    return null;
  } catch (error) {
    const digest = (error as { digest?: string }).digest ?? "";
    if (!digest.startsWith("NEXT_REDIRECT")) throw error;
    return digest.split(";")[2] ?? null;
  }
}

describe("agentRefusal and refusalLocation", () => {
  it("refuses below Admin, never for people", () => {
    expect(agentRefusal(null, "delete", "forms")).toBeNull();
    expect(agentRefusal({ scope: "organization", level: "org_editor", customAccess: null, accessFromRole: false }, "delete", "forms")).toBe(AGENT_REFUSED_MESSAGE);
    expect(agentRefusal({ scope: "organization", level: "org_admin", customAccess: null, accessFromRole: false }, "delete", "forms")).toBeNull();
    const custom = { scope: "organization" as const, level: "custom", customAccess: { apps: { charts: "MANAGE", editorial: "EDIT" } }, accessFromRole: false };
    expect(agentRefusal(custom, "delete", "charts")).toBeNull();
    expect(agentRefusal(custom, "delete", "editorial")).toBe(AGENT_REFUSED_MESSAGE);
  });

  it("sends the refusal back to the page as ?error=", () => {
    expect(refusalLocation("/promos/p1", "?notice=Saved.&tab=files", "No.")).toBe("/promos/p1?tab=files&error=No.");
    expect(refusalLocation(null, null, "No.")).toBeNull();
    expect(refusalLocation("//evil.example.com", null, "No.")).toBeNull();
  });
});

describe("a Custom agent's delete tools need Manage on the tool's own app", () => {
  const modules = { "charts.read": "charts", "charts.write": "charts", "editorial.read": "editorial", "editorial.write": "editorial" };
  const ctx = (apps: Record<string, "VIEW" | "EDIT" | "MANAGE">): AgentContext => ({
    scope: "organization",
    level: "custom",
    effects: ["read", "write", "delete", "admin"],
    customAccess: { apps },
    accessFromRole: false,
    organization: { id: "00000000-0000-4000-8000-000000000001", slug: "acme", name: "Acme" },
    origin: "http://localhost",
    host: "localhost",
    agent: { id: "a", name: "Agent", platform: "claude", userId: "u", ownerUserId: "u" },
    tokenId: "t",
    brands: [{ id: "00000000-0000-4000-8000-000000000002", name: "Brand", slug: "brand" }],
    subject: {
      userId: "u",
      organizationId: "00000000-0000-4000-8000-000000000001",
      roleId: "r",
      membershipBrandId: null,
      membershipWorkspaceId: null,
      grants: Object.keys(modules).map((permission) => ({ permission, effect: "allow" as const, brandId: null, workspaceId: null, roleId: "r" })),
      exclusions: [],
      entitledModuleIds: ["charts", "editorial"],
      permissionModules: modules,
    },
  });
  const calendarDelete = allTools().find((tool) => tool.name === "calendar_delete")!;

  it("Custom {charts: MANAGE, editorial: EDIT} cannot calendar_delete; {editorial: MANAGE} can", () => {
    expect(toolOffered(ctx({ charts: "MANAGE", editorial: "EDIT" }), calendarDelete)).toBe(false);
    expect(toolOffered(ctx({ editorial: "MANAGE" }), calendarDelete)).toBe(true);
    // A level agent is unchanged.
    expect(toolOffered({ ...ctx({}), level: "org_admin", customAccess: null }, calendarDelete)).toBe(true);
  });
});

describe("assertAgentMay and the people actions, on the database", () => {
  const suffix = randomBytes(4).toString("hex");
  const db = rawPrisma();
  const ownerEmail = `guard-owner-${suffix}@example.com`;
  const staffEmail = `guard-staff-${suffix}@example.com`;
  const ids = { org: "", owner: "", staff: "", plan: "", editorAgent: "", editorUser: "", editorToken: "", adminAgent: "", adminUser: "", adminToken: "", platformAgent: "", platformUser: "", platformToken: "" };

  const pass = (agent: "editor" | "admin", extra: Record<string, unknown> = {}) =>
    makeAgentPass({
      u: agent === "editor" ? ids.editorUser : ids.adminUser,
      o: ids.org,
      h: ids.org,
      a: agent === "editor" ? ids.editorAgent : ids.adminAgent,
      t: agent === "editor" ? ids.editorToken : ids.adminToken,
      b: null,
      l: agent === "editor" ? "org_editor" : "org_admin",
      ...extra,
    });

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    ids.staff = (await db.user.create({ data: { email: staffEmail } })).id;
    ids.plan = (await db.plan.create({ data: { key: `guard-${suffix}`, name: "Guard test", seatLimit: 5, monthlyPriceCents: 0 } })).id;
    for (const moduleId of ["forms", "promo-studio"]) await db.planModule.create({ data: { planId: ids.plan, moduleId } });
    const created = await provisionOrganization({ name: `Guard ${suffix}`, slug: `guard-${suffix}`, planId: ids.plan, adminEmail: ownerEmail, actorId: ids.staff, actorEmail: staffEmail, permissionKeys: ["settings.manage"] });
    ids.org = created.organizationId;
    ids.owner = (await db.user.findUniqueOrThrow({ where: { email: ownerEmail } })).id;
    await activateInvitedMemberships(ids.owner);
    for (const level of ["org_editor", "org_admin"] as const) {
      const agent = await createAgentMember({ organizationId: ids.org, ownerUserId: ids.owner, name: `Guard ${level}`, platform: "claude", connection: "key", level, actorId: ids.owner });
      const token = await platformTx((tx) => tx.aiAgentToken.create({ data: { organizationId: ids.org, agentId: agent.agentId, kind: "key", prefix: "pc_", tokenHash: `guard-${level}-${suffix}` } }));
      if (level === "org_editor") Object.assign(ids, { editorAgent: agent.agentId, editorUser: agent.userId, editorToken: token.id });
      else Object.assign(ids, { adminAgent: agent.agentId, adminUser: agent.userId, adminToken: token.id });
    }
    // A platform agent (this test organization stands in for the console workspace).
    await db.platformStaff.create({ data: { userId: ids.staff, role: "SUPER_ADMIN" } });
    const platform = await createPlatformAgent({ consoleOrganizationId: ids.org, ownerUserId: ids.staff, name: "Guard platform", platform: "claude", connection: "key", level: "platform_viewer", actorId: ids.staff });
    const token = await platformTx((tx) => tx.aiAgentToken.create({ data: { organizationId: ids.org, agentId: platform.agentId, kind: "key", prefix: "pc_", tokenHash: `guard-platform-${suffix}` } }));
    Object.assign(ids, { platformAgent: platform.agentId, platformUser: platform.userId, platformToken: token.id });
  });

  afterAll(async () => {
    await db.organization.deleteMany({ where: { id: ids.org } });
    await db.platformStaff.deleteMany({ where: { userId: ids.staff } });
    await db.user.deleteMany({ where: { id: { in: [ids.owner, ids.staff, ids.editorUser, ids.adminUser, ids.platformUser].filter(Boolean) } } });
    await db.platformAuditLog.deleteMany({ where: { actorId: ids.staff } }).catch(() => undefined);
    await db.plan.deleteMany({ where: { id: ids.plan } });
  });

  beforeEach(() => {
    requestHeaders.current = new Headers();
  });

  it("does nothing for people", async () => {
    requestHeaders.current = new Headers({ "x-pc-pathname": "/promos/p1" });
    await expect(assertAgentMay("delete", "promo-studio")).resolves.toBeUndefined();
  });

  it("refuses an Editor's delete and sends it back to its page with the message", async () => {
    requestHeaders.current = new Headers({ [AGENT_HEADER]: pass("editor"), "x-pc-pathname": "/promos/p1", "x-pc-search": "?tab=files" });
    const location = await redirectOf(assertAgentMay("delete", "promo-studio"));
    expect(location).toBe(`/promos/p1?${new URLSearchParams({ tab: "files", error: AGENT_REFUSED_MESSAGE }).toString()}`);
    // Without a page to go back to it throws the typed refusal.
    requestHeaders.current = new Headers({ [AGENT_HEADER]: pass("editor") });
    await expect(assertAgentMay("delete", "promo-studio")).rejects.toThrow(AGENT_REFUSED_MESSAGE);
  });

  it("takes a platform agent's read-only pass on GET and HEAD only", async () => {
    const viewPass = makeAgentPass({ u: ids.platformUser, o: ids.org, h: ids.org, a: ids.platformAgent, t: ids.platformToken, b: null, l: "platform_viewer", v: true });
    for (const method of ["GET", "HEAD"]) {
      requestHeaders.current = new Headers({ [AGENT_HEADER]: viewPass, "x-pc-method": method });
      expect((await readAgentFromRequest())?.agent.level, method).toBe("platform_viewer");
    }
    for (const method of ["POST", "PUT", "DELETE"]) {
      requestHeaders.current = new Headers({ [AGENT_HEADER]: viewPass, "x-pc-method": method });
      expect(await readAgentFromRequest(), method).toBeNull();
    }
    // Still refused with a body, whatever the method header says.
    requestHeaders.current = new Headers({ [AGENT_HEADER]: viewPass, "x-pc-method": "GET", "content-type": "multipart/form-data" });
    expect(await readAgentFromRequest()).toBeNull();
    // An organization agent never gets a read-only pass.
    requestHeaders.current = new Headers({ [AGENT_HEADER]: pass("admin", { v: true }), "x-pc-method": "GET" });
    expect(await readAgentFromRequest()).toBeNull();
  });

  it("lets an Org Admin delete", async () => {
    requestHeaders.current = new Headers({ [AGENT_HEADER]: pass("admin"), "x-pc-pathname": "/promos/p1" });
    await expect(assertAgentMay("delete", "promo-studio")).resolves.toBeUndefined();
  });

  it("refuses an agent's role and app-access changes for agent users (Settings → Users)", async () => {
    const roles = await platformTx((tx) => tx.role.findMany({ where: { organizationId: ids.org }, select: { id: true, slug: true } }));
    orgCtx.current = {
      resolved: { id: ids.org },
      effectiveUserId: ids.owner,
      auth: { user: { id: ids.owner } },
      subject: { entitledModuleIds: ["forms", "promo-studio"] },
      scope: { organizationId: ids.org, brandId: null },
    };
    const form = (fields: Record<string, string>) => {
      const data = new FormData();
      for (const [key, value] of Object.entries(fields)) data.set(key, value);
      return data;
    };
    const before = await platformTx((tx) => tx.membership.findFirstOrThrow({ where: { organizationId: ids.org, userId: ids.editorUser } }));
    const other = roles.find((role) => role.id !== before.roleId)!;
    const roleChange = await redirectOf(changeMemberRole(form({ userId: ids.editorUser, roleId: other.id })));
    expect(decodeURIComponent(roleChange ?? "")).toContain("An AI agent's access is its level");
    const appAccess = await redirectOf(setMemberAppAccess(form({ userId: ids.editorUser, moduleId: "forms", level: "EDIT" })));
    expect(decodeURIComponent(appAccess ?? "")).toContain("An AI agent's access is its level");
    const membership = await platformTx((tx) => tx.membership.findFirstOrThrow({ where: { organizationId: ids.org, userId: ids.editorUser } }));
    expect(membership.roleId).toBe(before.roleId);
    expect(await platformTx((tx) => tx.memberAppAccess.count({ where: { organizationId: ids.org, userId: ids.editorUser } }))).toBe(0);
  });
});
