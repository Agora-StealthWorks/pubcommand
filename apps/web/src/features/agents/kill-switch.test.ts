import { execSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  activateInvitedMemberships,
  createAgentMember,
  createPlatformAgent,
  platformTx,
  provisionOrganization,
  rawPrisma,
  tenantDb,
  type Prisma,
} from "@pubcommand/db";

/**
 * The emergency off switch (kill-switch.ts): the platform switch stops every agent (organization and platform
 * agents) and the organization switch stops only that organization's; MCP calls get 503, agent passes and token
 * grants are refused, and switching back on restores everything with nothing deleted. Only super admins flip the
 * platform switch, only agents.manage admins their organization's, never an agent; both write audits.
 * Against the local database. The platform switch is global: it is only off inside a try/finally.
 */
process.env.DATABASE_URL ??=
  "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
process.env.AUTH_SECRET ??= "test-secret-for-kill-switch-passes";

const site = { current: { kind: "app" } as Record<string, string> };
vi.mock("@/lib/request", () => ({
  currentRequest: async () => ({
    site: site.current,
    origin: "https://app.example.test",
    host: "app.example.test",
    pathname: "/api/mcp",
    search: "",
  }),
}));
const requestHeaders = { current: new Headers() };
vi.mock("next/headers", () => ({
  headers: async () => requestHeaders.current,
  cookies: async () => ({ get: () => undefined }),
}));

const { ensureConsoleOrganization } = await import("@/lib/console-workspace");
const { authenticateAgent } = await import("./context");
const {
  exchangeToken,
  issueAuthorizationCode,
  organizationOfGrant,
  registerClient,
} = await import("./oauth");
const { POST: tokenRoute } = await import("@/app/api/oauth/token/route");
const { POST: mcpRoute } = await import("@/app/api/mcp/route");
const { runAgentTool } = await import("./mcp-call");
const { handleMessage } = await import("./mcp");
const { toolsFor } = await import("./tools");
const { issueAgentToken } = await import("./data");
const { canManageAgentsIn } = await import("./levels");
const { AGENT_HEADER, makeAgentPass } = await import("./assertion");
const { readAgentFromRequest } = await import("@/lib/auth");
const {
  MCP_EMERGENCY_OFF_SETTING,
  cleanReason,
  consentRefusal,
  keyCreationRefusal,
  mcpSwitchedOff,
  orgsSwitchedOff,
  parsePlatformSwitch,
  readOrgSwitch,
  readPlatformSwitch,
  setOrgSwitch,
  setPlatformSwitch,
  switchedOffConsent,
} = await import("./kill-switch");
const { buildAdvisorFacts } = await import("./advisor");

const S = randomBytes(4).toString("hex");
const db = rawPrisma();
const emails = {
  staff: `ks-staff-${S}@example.com`,
  adminA: `ks-admin-a-${S}@example.com`,
  adminB: `ks-admin-b-${S}@example.com`,
  member: `ks-member-${S}@example.com`,
};
const ids = {
  console: "",
  staff: "",
  plan: "",
  orgA: "",
  orgB: "",
  adminA: "",
  adminB: "",
  member: "",
  agentA: "",
  agentAUser: "",
  agentB: "",
  platformAgent: "",
  platformUser: "",
};
const tokens = { a: "", aId: "", b: "", platform: "" };
let previousSetting: Prisma.JsonValue | undefined;
const clientIds: string[] = [];
const SWITCHED_OFF_REFUSAL = {
  ok: false,
  status: 503,
  retryAfter: 300,
  error: {
    error: "temporarily_unavailable",
    error_description:
      "The PubCommand MCP is switched off by an administrator. Try again later.",
  },
};
const tokenRequest = (form: URLSearchParams) =>
  new Request("https://app.example.test/api/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });

const call = (token: string) =>
  new Request("https://app.example.test/api/mcp", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
const statusOf = async (token: string) => {
  const result = await authenticateAgent(call(token));
  return result.ok ? 200 : result.status;
};

/** Runs `fn` with the platform switch off, always switching it back on. */
async function withPlatformOff(fn: () => Promise<void>) {
  expect(
    await setPlatformSwitch({
      actorUserId: ids.staff,
      off: true,
      reason: "Test: an agent misbehaves",
      viaAgent: false,
    }),
  ).toEqual({ ok: true });
  try {
    await fn();
  } finally {
    await setPlatformSwitch({
      actorUserId: ids.staff,
      off: false,
      viaAgent: false,
    });
  }
}

async function withOrgAOff(fn: () => Promise<void>) {
  expect(
    await setOrgSwitch({
      organizationId: ids.orgA,
      actorUserId: ids.adminA,
      canManage: true,
      off: true,
      reason: "Test: pause everything",
      viaAgent: false,
    }),
  ).toEqual({ ok: true });
  try {
    await fn();
  } finally {
    await setOrgSwitch({
      organizationId: ids.orgA,
      actorUserId: ids.adminA,
      canManage: true,
      off: false,
      viaAgent: false,
    });
  }
}

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", {
    cwd: new URL("../../../../../packages/db", import.meta.url).pathname,
    env: process.env,
    stdio: "ignore",
  });
  previousSetting = (
    await db.platformSetting.findUnique({
      where: { key: MCP_EMERGENCY_OFF_SETTING },
    })
  )?.value;
  // CI's database starts empty: the console workspace needs a plan to exist first.
  ids.plan = (
    await db.plan.create({
      data: {
        key: `ks-${S}`,
        name: "Kill switch test",
        seatLimit: 5,
        monthlyPriceCents: 0,
      },
    })
  ).id;
  ids.console = await ensureConsoleOrganization();
  ids.staff = (
    await db.user.create({ data: { email: emails.staff, name: "Sam Staff" } })
  ).id;
  await db.platformStaff.create({
    data: { userId: ids.staff, role: "SUPER_ADMIN" },
  });
  for (const [key, email] of [
    ["orgA", emails.adminA],
    ["orgB", emails.adminB],
  ] as const) {
    const created = await provisionOrganization({
      name: `KS ${key} ${S}`,
      slug: `ks-${key.toLowerCase()}-${S}`,
      planId: ids.plan,
      adminEmail: email,
      actorId: ids.staff,
      actorEmail: emails.staff,
      permissionKeys: ["settings.manage"],
    });
    ids[key] = created.organizationId;
  }
  ids.adminA = (
    await db.user.findUniqueOrThrow({ where: { email: emails.adminA } })
  ).id;
  ids.adminB = (
    await db.user.findUniqueOrThrow({ where: { email: emails.adminB } })
  ).id;
  await activateInvitedMemberships(ids.adminA);
  await activateInvitedMemberships(ids.adminB);
  // A plain member of organization A, with the least-privileged role.
  ids.member = (
    await db.user.create({ data: { email: emails.member, name: "Mo Member" } })
  ).id;
  const roles = await platformTx((tx) =>
    tx.role.findMany({
      where: { organizationId: ids.orgA },
      select: { id: true, slug: true },
    }),
  );
  const viewer =
    roles.find((role) => role.slug === "viewer") ??
    roles.find((role) => role.slug !== "owner" && role.slug !== "admin")!;
  await platformTx((tx) =>
    tx.membership.create({
      data: {
        organizationId: ids.orgA,
        userId: ids.member,
        roleId: viewer.id,
        status: "ACTIVE",
      },
    }),
  );

  const a = await createAgentMember({
    organizationId: ids.orgA,
    ownerUserId: ids.adminA,
    name: `A ${S}`,
    platform: "claude",
    connection: "key",
    level: "org_viewer",
    actorId: ids.adminA,
  });
  ids.agentA = a.agentId;
  ids.agentAUser = a.userId;
  ids.agentB = (
    await createAgentMember({
      organizationId: ids.orgB,
      ownerUserId: ids.adminB,
      name: `B ${S}`,
      platform: "claude",
      connection: "key",
      level: "org_viewer",
      actorId: ids.adminB,
    })
  ).agentId;
  tokens.a = await issueAgentToken({
    organizationId: ids.orgA,
    agentId: ids.agentA,
    kind: "key",
  });
  tokens.aId = (await tenantDb(ids.orgA).aiAgentToken.findFirst({
    where: { agentId: ids.agentA },
  }))!.id;
  tokens.b = await issueAgentToken({
    organizationId: ids.orgB,
    agentId: ids.agentB,
    kind: "key",
  });
  const platform = await createPlatformAgent({
    consoleOrganizationId: ids.console,
    ownerUserId: ids.staff,
    name: `Ops ${S}`,
    platform: "claude",
    connection: "key",
    level: "platform_viewer",
    actorId: ids.staff,
  });
  ids.platformAgent = platform.agentId;
  ids.platformUser = platform.userId;
  tokens.platform = await issueAgentToken({
    organizationId: ids.console,
    agentId: ids.platformAgent,
    kind: "key",
  });
});

afterAll(async () => {
  await db.agentOauthClient.deleteMany({ where: { id: { in: clientIds } } });
  // Never leave the platform switch off for the next test file.
  if (previousSetting === undefined)
    await db.platformSetting.deleteMany({
      where: { key: MCP_EMERGENCY_OFF_SETTING },
    });
  else
    await db.platformSetting.update({
      where: { key: MCP_EMERGENCY_OFF_SETTING },
      data: { value: previousSetting as Prisma.InputJsonValue },
    });
  if (ids.platformAgent)
    await tenantDb(ids.console).aiAgent.deleteMany({
      where: { id: ids.platformAgent },
    });
  const agentUsers = await platformTx((tx) =>
    tx.aiAgent.findMany({
      where: { organizationId: { in: [ids.orgA, ids.orgB].filter(Boolean) } },
      select: { userId: true },
    }),
  );
  await db.organization.deleteMany({
    where: { id: { in: [ids.orgA, ids.orgB].filter(Boolean) } },
  });
  await db.platformAuditLog
    .deleteMany({ where: { actorId: ids.staff } })
    .catch(() => undefined);
  await db.platformStaff.deleteMany({ where: { userId: ids.staff } });
  await db.user.deleteMany({
    where: {
      OR: [
        { email: { in: Object.values(emails) } },
        {
          id: {
            in: [
              ...agentUsers.map((row) => row.userId),
              ids.platformUser,
            ].filter(Boolean),
          },
        },
      ],
    },
  });
  // On an empty database the console workspace was created on this plan and stays: keep the plan it uses.
  await db.plan.deleteMany({ where: { id: ids.plan, organizations: { none: {} } } });
});

describe("emergency off switch", () => {
  it("everything works while both switches are on", async () => {
    site.current = { kind: "app" };
    expect(await mcpSwitchedOff(ids.orgA)).toEqual({ off: false });
    expect(await statusOf(tokens.a)).toBe(200);
    expect(await statusOf(tokens.b)).toBe(200);
    expect(await statusOf(tokens.platform)).toBe(200);
  });

  it("the platform switch refuses organization and platform tokens with 503, and switching on restores them", async () => {
    site.current = { kind: "app" };
    await withPlatformOff(async () => {
      for (const token of [tokens.a, tokens.b, tokens.platform]) {
        const result = await authenticateAgent(call(token));
        expect(result).toMatchObject({
          ok: false,
          status: 503,
          switchedOff: true,
        });
        if (!result.ok)
          expect(result.error).toMatch(
            /switched off by an administrator \(platform-wide\)/,
          );
      }
      // The organization host too.
      site.current = { kind: "org", slug: `ks-orga-${S}` };
      expect(await statusOf(tokens.a)).toBe(503);
      site.current = { kind: "app" };
      expect((await mcpSwitchedOff(ids.console)).off).toBe(true);
    });
    expect(await statusOf(tokens.a)).toBe(200);
    expect(await statusOf(tokens.platform)).toBe(200);
  });

  it("an organization's switch refuses only that organization's agents", async () => {
    site.current = { kind: "app" };
    await withOrgAOff(async () => {
      const result = await authenticateAgent(call(tokens.a));
      expect(result).toMatchObject({
        ok: false,
        status: 503,
        switchedOff: true,
        organizationId: ids.orgA,
        agentId: ids.agentA,
      });
      if (!result.ok) expect(result.error).toMatch(/for this organization/);
      expect(await statusOf(tokens.b)).toBe(200);
      expect(await statusOf(tokens.platform)).toBe(200);
      expect((await readOrgSwitch(ids.orgA)).reason).toBe(
        "Test: pause everything",
      );
    });
    expect(await statusOf(tokens.a)).toBe(200);
    // Nothing was deleted: the agent and its key are untouched.
    const token = (await tenantDb(ids.orgA).aiAgentToken.findFirst({
      where: { id: tokens.aId },
    }))!;
    expect(token.revokedAt).toBeNull();
  });

  it("refuses an agent pass (page bridge, /agent-api) while off", async () => {
    const pass = () =>
      makeAgentPass({
        u: ids.agentAUser,
        o: ids.orgA,
        h: ids.orgA,
        a: ids.agentA,
        t: tokens.aId,
        b: null,
        l: "org_viewer",
      });
    requestHeaders.current = new Headers({ [AGENT_HEADER]: pass() });
    try {
      expect(await readAgentFromRequest()).not.toBeNull();
      await withOrgAOff(async () => {
        requestHeaders.current = new Headers({ [AGENT_HEADER]: pass() });
        expect(await readAgentFromRequest()).toBeNull();
      });
      await withPlatformOff(async () => {
        requestHeaders.current = new Headers({ [AGENT_HEADER]: pass() });
        expect(await readAgentFromRequest()).toBeNull();
      });
      requestHeaders.current = new Headers({ [AGENT_HEADER]: pass() });
      expect(await readAgentFromRequest()).not.toBeNull();
    } finally {
      requestHeaders.current = new Headers();
    }
  });

  it("the token endpoint answers 503 temporarily_unavailable for refresh grants while off, without using them up", async () => {
    site.current = { kind: "app" };
    const refresh = await issueAgentToken({
      organizationId: ids.orgA,
      agentId: ids.agentA,
      kind: "refresh",
    });
    const form = () =>
      new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refresh,
      });
    const viaAppHost = async () => {
      const organizationId = await organizationOfGrant(form());
      expect(organizationId).toBe(ids.orgA);
      return exchangeToken(organizationId!, form());
    };
    await withOrgAOff(async () => {
      expect(await viaAppHost()).toEqual(SWITCHED_OFF_REFUSAL);
      // Through the route: HTTP 503 with Retry-After, never invalid_grant (clients would discard their tokens).
      const response = await tokenRoute(tokenRequest(form()));
      expect(response.status).toBe(503);
      expect(response.headers.get("retry-after")).toBe("300");
      expect(await response.json()).toEqual(SWITCHED_OFF_REFUSAL.error);
    });
    await withPlatformOff(async () => {
      expect(await viaAppHost()).toEqual(SWITCHED_OFF_REFUSAL);
    });
    // Switched back on, the same refresh token still works.
    expect(await viaAppHost()).toMatchObject({ ok: true });
  });

  it("the token endpoint answers 503 for an authorization code while off, and the same code works once switched on", async () => {
    site.current = { kind: "app" };
    const registered = await registerClient({
      client_name: `KS client ${S}`,
      redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
    });
    expect(registered.ok).toBe(true);
    if (!registered.ok) return;
    const clientId = String(registered.client.client_id);
    clientIds.push(clientId);
    const verifier = randomBytes(32).toString("base64url");
    const code = await issueAuthorizationCode({
      organizationId: ids.orgA,
      agentId: ids.agentA,
      request: {
        clientId,
        clientName: "KS",
        clientLogoUri: null,
        clientUri: null,
        redirectUri: "https://claude.ai/api/mcp/auth_callback",
        state: null,
        codeChallenge: createHash("sha256")
          .update(verifier)
          .digest("base64url"),
      },
    });
    const form = () =>
      new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: clientId,
        redirect_uri: "https://claude.ai/api/mcp/auth_callback",
        code_verifier: verifier,
      });
    for (const off of [withOrgAOff, withPlatformOff]) {
      await off(async () => {
        const response = await tokenRoute(tokenRequest(form()));
        expect(response.status).toBe(503);
        expect(response.headers.get("retry-after")).toBe("300");
        expect(await response.json()).toEqual(SWITCHED_OFF_REFUSAL.error);
      });
    }
    const row = await tenantDb(ids.orgA).aiAgentOauthCode.findFirst({
      where: { clientId },
    });
    expect(row?.consumedAt).toBeNull();
    const response = await tokenRoute(tokenRequest(form()));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ token_type: "Bearer" });
  });

  it("new API keys are refused while off (the guard of every key action)", async () => {
    expect(await keyCreationRefusal(ids.orgA)).toBeNull();
    expect(await keyCreationRefusal(ids.console)).toBeNull();
    await withOrgAOff(async () => {
      expect(await keyCreationRefusal(ids.orgA)).toMatch(
        /switched off right now, so new keys cannot be made/,
      );
      expect(await keyCreationRefusal(ids.orgB)).toBeNull();
      expect(await keyCreationRefusal(ids.console)).toBeNull();
    });
    await withPlatformOff(async () => {
      for (const organizationId of [ids.orgA, ids.orgB, ids.console])
        expect(await keyCreationRefusal(organizationId)).toMatch(
          /switched off for everyone/,
        );
    });
    expect(await keyCreationRefusal(ids.orgA)).toBeNull();
  });

  it("consent approvals are sent back as temporarily_unavailable while off (the guard of every approval)", async () => {
    const request = {
      redirectUri: "https://claude.ai/api/mcp/auth_callback",
      state: "st",
    };
    expect(
      await consentRefusal(ids.orgA, request, "https://app.example.test"),
    ).toBeNull();
    expect(await consentRefusal(ids.console, request)).toBeNull();
    const refused = (url: string | null) => {
      expect(url).not.toBeNull();
      const parsed = new URL(url!);
      expect(parsed.searchParams.get("error")).toBe("temporarily_unavailable");
      expect(parsed.searchParams.get("state")).toBe("st");
      expect(parsed.searchParams.get("code")).toBeNull();
    };
    await withOrgAOff(async () => {
      refused(
        await consentRefusal(ids.orgA, request, "https://app.example.test"),
      );
      expect(await consentRefusal(ids.orgB, request)).toBeNull();
      expect(await consentRefusal(ids.console, request)).toBeNull();
      // The app host's consent page reads every listed organization's switch in one query.
      expect([...(await orgsSwitchedOff([ids.orgA, ids.orgB]))]).toEqual([
        ids.orgA,
      ]);
    });
    await withPlatformOff(async () => {
      refused(await consentRefusal(ids.orgB, request));
      refused(await consentRefusal(ids.console, request));
    });
    expect((await orgsSwitchedOff([ids.orgA, ids.orgB])).size).toBe(0);
  });

  it("the MCP route on the app host answers 503 for an organization token and a platform token while off, and logs the refusal", async () => {
    site.current = { kind: "app" };
    const initialize = (token: string) =>
      mcpRoute(
        new Request("https://app.example.test/api/mcp", {
          method: "POST",
          headers: {
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
        }),
      );
    await withPlatformOff(async () => {
      for (const token of [tokens.a, tokens.platform]) {
        const response = await initialize(token);
        expect(response.status).toBe(503);
        const body = (await response.json()) as { error: { message: string } };
        expect(body.error.message).toMatch(/switched off/);
      }
    });
    await withOrgAOff(async () => {
      expect((await initialize(tokens.a)).status).toBe(503);
      expect((await initialize(tokens.platform)).status).toBe(200);
    });
    expect((await initialize(tokens.a)).status).toBe(200);
    expect((await initialize(tokens.platform)).status).toBe(200);
    const logged = await tenantDb(ids.console).aiAgentCall.count({
      where: { agentId: ids.platformAgent, status: "switched_off" },
    });
    expect(logged).toBeGreaterThan(0);
  });

  it("a batch of tool calls stops at the next call once the MCP is switched off", async () => {
    site.current = { kind: "app" };
    const auth = await authenticateAgent(call(tokens.a));
    expect(auth.ok).toBe(true);
    if (!auth.ok) return;
    const ctx = auth.ctx;
    let first = true;
    const handlers = {
      listTools: () => toolsFor(ctx),
      callTool: async (name: string, args: Record<string, unknown>) => {
        const result = await runAgentTool(ctx, name, args);
        // Someone switches the organization's agents off while the batch runs.
        if (first) {
          first = false;
          await setOrgSwitch({
            organizationId: ids.orgA,
            actorUserId: ids.adminA,
            canManage: true,
            off: true,
            reason: "Test: stop mid-batch",
            viaAgent: false,
          });
        }
        return result;
      },
    };
    const results: { isError?: boolean; content: { text?: string }[] }[] = [];
    try {
      for (const id of [1, 2, 3]) {
        const reply = await handleMessage(
          {
            jsonrpc: "2.0",
            id,
            method: "tools/call",
            params: { name: "whoami", arguments: {} },
          },
          handlers,
        );
        results.push(reply!.result as (typeof results)[number]);
      }
    } finally {
      await setOrgSwitch({
        organizationId: ids.orgA,
        actorUserId: ids.adminA,
        canManage: true,
        off: false,
        viaAgent: false,
      });
    }
    expect(results[0].isError).toBeUndefined();
    for (const result of results.slice(1)) {
      expect(result.isError).toBe(true);
      expect(result.content[0].text).toMatch(
        /switched off by an administrator/,
      );
    }
    // Switched back on, the next call runs again.
    expect((await runAgentTool(ctx, "whoami", {}))?.isError).toBeUndefined();
  });

  it("a reason keeps no email addresses", () => {
    expect(
      cleanReason(
        "Agent of  jane.doe+x@acme.co.uk\nwent rogue (ask <bob@ex.io>)",
      ),
    ).toBe("Agent of [email] went rogue (ask <[email]>)");
  });

  it("only super admins flip the platform switch, never an agent; it is audited", async () => {
    expect(
      await setPlatformSwitch({
        actorUserId: ids.adminA,
        off: true,
        reason: "Not allowed",
        viaAgent: false,
      }),
    ).toMatchObject({ ok: false });
    expect(
      await setPlatformSwitch({
        actorUserId: ids.staff,
        off: true,
        reason: "Through an agent",
        viaAgent: true,
      }),
    ).toMatchObject({ ok: false });
    expect(
      await setPlatformSwitch({
        actorUserId: ids.staff,
        off: true,
        reason: "  ",
        viaAgent: false,
      }),
    ).toMatchObject({ ok: false });
    expect((await readPlatformSwitch()).off).toBe(false);
    await withPlatformOff(async () => {
      const state = await readPlatformSwitch();
      expect(state).toMatchObject({
        off: true,
        reason: "Test: an agent misbehaves",
        byUserId: ids.staff,
      });
    });
    const audits = await db.platformAuditLog.findMany({
      where: { actorId: ids.staff, targetId: MCP_EMERGENCY_OFF_SETTING },
      orderBy: { createdAt: "asc" },
    });
    const actions = audits.map((row) => row.action);
    expect(actions).toContain("agents.mcp.switched_off");
    expect(actions).toContain("agents.mcp.switched_on");
    const off = audits.find((row) => row.action === "agents.mcp.switched_off")!;
    expect(off.targetType).toBe("platform_setting");
    expect(off.metadata).toMatchObject({ reason: "Test: an agent misbehaves" });
    expect(JSON.stringify(off.metadata)).not.toContain("@");
  });

  it("only agents.manage admins flip their organization's switch, never an agent or the console workspace; it is audited", async () => {
    expect(await canManageAgentsIn(ids.orgA, ids.adminA)).toBe(true);
    const memberCan = await canManageAgentsIn(ids.orgA, ids.member);
    expect(memberCan).toBe(false);
    expect(
      await setOrgSwitch({
        organizationId: ids.orgA,
        actorUserId: ids.member,
        canManage: memberCan,
        off: true,
        reason: "No",
        viaAgent: false,
      }),
    ).toMatchObject({ ok: false });
    expect(
      await setOrgSwitch({
        organizationId: ids.orgA,
        actorUserId: ids.adminA,
        canManage: true,
        off: true,
        reason: "Agent",
        viaAgent: true,
      }),
    ).toMatchObject({ ok: false });
    expect(
      await setOrgSwitch({
        organizationId: ids.orgA,
        actorUserId: ids.adminA,
        canManage: true,
        off: true,
        reason: "",
        viaAgent: false,
      }),
    ).toMatchObject({ ok: false });
    expect(
      await setOrgSwitch({
        organizationId: ids.console,
        actorUserId: ids.staff,
        canManage: true,
        off: true,
        reason: "Console",
        viaAgent: false,
      }),
    ).toMatchObject({ ok: false });
    expect((await readOrgSwitch(ids.orgA)).off).toBe(false);
    expect((await readOrgSwitch(ids.console)).off).toBe(false);
    await withOrgAOff(async () => undefined);
    const audits = await platformTx((tx) =>
      tx.auditLog.findMany({
        where: {
          organizationId: ids.orgA,
          action: { in: ["agents.switched_off", "agents.switched_on"] },
        },
      }),
    );
    expect(audits.map((row) => row.action).sort()).toEqual(
      expect.arrayContaining(["agents.switched_off", "agents.switched_on"]),
    );
    for (const row of audits) {
      expect(row.targetType).toBe("ai_agent_settings");
      expect(row.targetId).toBe(ids.orgA);
      expect(row.actorId).toBe(ids.adminA);
    }
  });

  it("ignores a malformed platform setting and sends a refused approval back as temporarily_unavailable", () => {
    expect(parsePlatformSwitch(null).off).toBe(false);
    expect(parsePlatformSwitch({ off: "yes" }).off).toBe(false);
    expect(
      parsePlatformSwitch({ off: true, reason: "x", at: "nonsense" }),
    ).toMatchObject({ off: true, reason: "x", at: null });
    const url = new URL(
      switchedOffConsent(
        { redirectUri: "https://claude.ai/api/mcp/auth_callback", state: "s1" },
        "https://app.example.test",
      ),
    );
    expect(url.searchParams.get("error")).toBe("temporarily_unavailable");
    expect(url.searchParams.get("state")).toBe("s1");
    expect(url.searchParams.get("iss")).toBe("https://app.example.test");
    expect(url.searchParams.get("code")).toBeNull();
  });

  it("the MCP Advisor raises a high finding while off and counts refused calls", () => {
    const base = {
      days: 7,
      now: new Date(),
      messages: [],
      agents: [],
      keys: [],
      oauthClients: [],
      toolNames: [],
      pendingLevelRequests: 0,
    };
    const calls = [
      {
        agentId: "x",
        tool: "(switched off)",
        status: "switched_off",
        count: 4,
        avgMs: 0,
        maxMs: 0,
      },
    ];
    const off = buildAdvisorFacts({
      ...base,
      calls,
      switchedOff: { platform: true, organizations: [] },
    });
    expect(off.refusedWhileOff).toBe(4);
    expect(off.totals.calls).toBe(0);
    expect(off.findings[0]).toMatchObject({ severity: "high", area: "switch" });
    const orgOff = buildAdvisorFacts({
      ...base,
      calls: [],
      switchedOff: { platform: false, organizations: ["Acme"] },
    });
    expect(
      orgOff.findings.find((finding) => finding.area === "switch"),
    ).toMatchObject({ severity: "high" });
    const on = buildAdvisorFacts({
      ...base,
      calls: [],
      switchedOff: { platform: false, organizations: [] },
    });
    expect(on.findings.some((finding) => finding.area === "switch")).toBe(
      false,
    );
  });
});
