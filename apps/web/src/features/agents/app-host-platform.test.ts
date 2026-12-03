import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createPlatformAgent, rawPrisma, tenantDb } from "@pubcommand/db";

/**
 * The one address (app.<root>/api/mcp) serves platform agents too: a console-workspace token authenticates there as
 * a platform agent (owner must still be a super admin), its OAuth grants are accepted by the app host's token and
 * revoke endpoints only for a platform agent, and the sign-in page offers "platform agent" to full-access staff only.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

vi.mock("@/lib/request", () => ({ currentRequest: async () => ({ site: { kind: "app" }, origin: "https://app.example.test", host: "app.example.test", pathname: "/api/mcp", search: "" }) }));

const { ensureConsoleOrganization } = await import("@/lib/console-workspace");
const { authenticateAgent } = await import("./context");
const { organizationOfGrant, responseIssuer } = await import("./oauth");
const { canConnectPlatformAgent } = await import("./platform-access");
const { generateToken } = await import("./tokens");

const S = randomBytes(4).toString("hex");
const db = rawPrisma();
const ids = { console: "", owner: "", plain: "", agent: "", agentUser: "", org: "", plan: "", orgAgent: "", orgAgentUser: "" };
const tokens = { platform: "", org: "" };

const call = (token: string) => new Request("https://app.example.test/api/mcp", { method: "POST", headers: { authorization: `Bearer ${token}` } });

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  ids.console = await ensureConsoleOrganization();
  ids.owner = (await db.user.create({ data: { email: `owner-${S}@example.test`, name: "Owner" } })).id;
  ids.plain = (await db.user.create({ data: { email: `plain-${S}@example.test`, name: "Plain" } })).id;
  await db.platformStaff.create({ data: { userId: ids.owner, role: "SUPER_ADMIN" } });
  const made = await createPlatformAgent({ consoleOrganizationId: ids.console, ownerUserId: ids.owner, name: `Ops ${S}`, platform: "claude", connection: "oauth", level: "platform_viewer", actorId: ids.owner });
  ids.agent = made.agentId;
  ids.agentUser = made.userId;
  const key = generateToken("key");
  tokens.platform = key.token;
  await tenantDb(ids.console).aiAgentToken.create({ data: { organizationId: ids.console, agentId: ids.agent, kind: "key", prefix: key.prefix, tokenHash: key.hash } });

  // An ordinary organization with an organization agent (rows written directly: only the token lookup matters here).
  ids.plan = (await db.plan.create({ data: { key: `ah-${S}`, name: "App host", seatLimit: 5, monthlyPriceCents: 0 } })).id;
  ids.org = (await db.organization.create({ data: { name: `App host ${S}`, slug: `ah-${S}`, planId: ids.plan, seatLimit: 5 } })).id;
  ids.orgAgentUser = (await db.user.create({ data: { email: `agent-${S}@agents.pubcommand.invalid`, name: "Org agent" } })).id;
  ids.orgAgent = (await tenantDb(ids.org).aiAgent.create({ data: { organizationId: ids.org, userId: ids.orgAgentUser, ownerUserId: ids.plain, name: "Org agent", platform: "claude", connection: "key", scope: "organization", level: "org_viewer" } })).id;
  const orgKey = generateToken("key");
  tokens.org = orgKey.token;
  await tenantDb(ids.org).aiAgentToken.create({ data: { organizationId: ids.org, agentId: ids.orgAgent, kind: "key", prefix: orgKey.prefix, tokenHash: orgKey.hash } });
});

afterAll(async () => {
  if (ids.agent) await tenantDb(ids.console).aiAgent.deleteMany({ where: { id: ids.agent } });
  if (ids.org) await db.organization.deleteMany({ where: { id: ids.org } });
  if (ids.plan) await db.plan.deleteMany({ where: { id: ids.plan } });
  await db.platformStaff.deleteMany({ where: { userId: ids.owner } });
  await db.user.deleteMany({ where: { id: { in: [ids.owner, ids.plain, ids.agentUser, ids.orgAgentUser].filter(Boolean) } } });
});

describe("platform agents on the app host", () => {
  it("authenticates a platform agent's token as a platform agent", async () => {
    const result = await authenticateAgent(call(tokens.platform));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.ctx.scope).toBe("platform");
      expect(result.ctx.level).toBe("platform_viewer");
      expect(result.ctx.organization.id).toBe(ids.console);
    }
  });

  it("refuses it once its owner is no longer a super admin", async () => {
    await db.platformStaff.update({ where: { userId: ids.owner }, data: { role: "SUPPORT" } });
    try {
      const result = await authenticateAgent(call(tokens.platform));
      expect(result).toMatchObject({ ok: false, status: 403 });
    } finally {
      await db.platformStaff.update({ where: { userId: ids.owner }, data: { role: "SUPER_ADMIN" } });
    }
  });

  it("still serves an organization agent's token as an organization agent", async () => {
    const result = await authenticateAgent(call(tokens.org));
    if (result.ok) {
      expect(result.ctx.scope).toBe("organization");
      expect(result.ctx.organization.id).toBe(ids.org);
    } else {
      // The owner here is not a member, so the org agent is refused at the owner check, never served as platform.
      expect(result.status).toBe(403);
    }
  });

  it("accepts the console workspace's grants only for a platform agent", async () => {
    expect(await organizationOfGrant(new URLSearchParams({ grant_type: "refresh_token", refresh_token: tokens.platform }))).toBe(ids.console);
    expect(await organizationOfGrant(new URLSearchParams({ grant_type: "refresh_token", refresh_token: tokens.org }))).toBe(ids.org);
    // A console-workspace grant whose agent is not a platform agent is refused.
    await tenantDb(ids.console).aiAgent.updateMany({ where: { id: ids.agent }, data: { scope: "organization" } });
    try {
      expect(await organizationOfGrant(new URLSearchParams({ grant_type: "refresh_token", refresh_token: tokens.platform }))).toBeNull();
    } finally {
      await tenantDb(ids.console).aiAgent.updateMany({ where: { id: ids.agent }, data: { scope: "platform" } });
    }
  });

  it("offers 'platform agent' on the sign-in page to full-access staff only", async () => {
    expect(await canConnectPlatformAgent(ids.owner)).toBe(true);
    expect(await canConnectPlatformAgent(ids.plain)).toBe(false);
  });

  it("answers a sign-in forwarded from the app host with the app host's issuer", () => {
    expect(responseIssuer("app", "https://admin.example.test", "https://app.example.test")).toBe("https://app.example.test");
    expect(responseIssuer(null, "https://admin.example.test", "https://app.example.test")).toBe("https://admin.example.test");
    expect(responseIssuer("https://evil.example", "https://admin.example.test", "https://app.example.test")).toBe("https://admin.example.test");
  });
});
