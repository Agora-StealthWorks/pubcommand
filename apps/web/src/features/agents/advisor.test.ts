import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { activateInvitedMemberships, createAgentMember, platformTx, provisionOrganization, rawPrisma } from "@pubcommand/db";
import { AI_FEATURES } from "../ai-models/features";
import { ADVISOR_SCHEMA, buildAdvisorFacts, cleanMessage, fallbackAdvice, normalizeAdvice, type AdvisorInput } from "./advisor";

/**
 * MCP Advisor: the deterministic findings (pure rules on a hand-made input), then the same facts read from
 * seeded agent calls in the local database, a report run without an AI key, and the 180-day call retention.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

vi.mock("next/server", () => ({ after: () => undefined }));

const NOW = new Date("2026-12-03T12:00:00Z");
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);

function input(overrides: Partial<AdvisorInput> = {}): AdvisorInput {
  return {
    days: 7,
    now: NOW,
    calls: [],
    messages: [],
    agents: [
      { id: "a1", name: "Desk Claude", scope: "organization", organization: "Oxford", platform: "claude", connection: "oauth", pausedAt: null, lastActiveAt: ago(1), createdAt: ago(60), canSignIn: true },
      { id: "a2", name: "Old Grok", scope: "organization", organization: "Oxford", platform: "cursor", connection: "key", pausedAt: null, lastActiveAt: ago(45), createdAt: ago(90), canSignIn: true },
      { id: "a3", name: "Orphan", scope: "organization", organization: "Monument", platform: "openai", connection: "key", pausedAt: null, lastActiveAt: ago(2), createdAt: ago(20), canSignIn: false },
      { id: "a4", name: "Parked", scope: "platform", organization: "Platform", platform: "claude", connection: "key", pausedAt: ago(40), lastActiveAt: ago(50), createdAt: ago(100), canSignIn: true },
    ],
    keys: [
      { agentId: "a2", prefix: "pca_old", createdAt: ago(90), lastUsedAt: ago(45) },
      { agentId: "a3", prefix: "pca_new", createdAt: ago(3), lastUsedAt: ago(2) },
    ],
    oauthClients: [
      { id: "c1", name: "Claude", createdAt: ago(30), lastUsedAt: ago(1), liveAgents: 1 },
      { id: "c2", name: "ChatGPT", createdAt: ago(20), lastUsedAt: null, liveAgents: 0 },
    ],
    toolNames: ["whoami", "search_brain", "save_note", "list_forms"],
    pendingLevelRequests: 0,
    ...overrides,
  };
}

const severityOf = (facts: ReturnType<typeof buildAdvisorFacts>, area: string, text: string) => facts.findings.find((f) => f.area === area && f.finding.includes(text))?.severity;

describe("MCP Advisor findings", () => {
  it("reports errors, refusals, rate limits and slow tools by tool and by agent", () => {
    const facts = buildAdvisorFacts(
      input({
        calls: [
          { agentId: "a1", tool: "whoami", status: "ok", count: 30, avgMs: 40, maxMs: 90 },
          { agentId: "a1", tool: "save_note", status: "ok", count: 4, avgMs: 300, maxMs: 500 },
          { agentId: "a1", tool: "save_note", status: "error", count: 6, avgMs: 200, maxMs: 400 },
          { agentId: "a1", tool: "search_brain", status: "ok", count: 4, avgMs: 7000, maxMs: 9000 },
          { agentId: "a3", tool: "list_forms", status: "denied", count: 8, avgMs: 10, maxMs: 20 },
          { agentId: "a3", tool: "list_forms", status: "ok", count: 2, avgMs: 10, maxMs: 20 },
          { agentId: "a3", tool: "(rate limited)", status: "rate_limited", count: 12, avgMs: 0, maxMs: 0 },
        ],
        messages: [{ tool: "save_note", status: "error", message: "title is required for jane.doe@example.com", count: 6 }],
      }),
    );
    expect(facts.totals).toMatchObject({ calls: 66, ok: 40, errors: 6, denied: 8, rateLimited: 12, activeAgents: 2, agents: 4 });
    // save_note: 6 of 10 failed (60%) → high, with the email hidden in the sample message.
    expect(severityOf(facts, "errors", "save_note failed on 60%")).toBe("high");
    const saveNote = facts.findings.find((f) => f.finding.includes("save_note failed"))!;
    expect(saveNote.finding).toContain("[email]");
    expect(saveNote.finding).not.toContain("jane.doe@example.com");
    // list_forms refused 8 of 10 → a tool permission finding; the agent refused 8 times → medium.
    expect(severityOf(facts, "permissions", "list_forms without the access")).toBe("medium");
    expect(severityOf(facts, "permissions", "Orphan (Monument) was refused 8 times")).toBe("medium");
    expect(severityOf(facts, "rate_limits", "Orphan (Monument) was rate-limited 12 times")).toBe("medium");
    expect(severityOf(facts, "speed", "search_brain is slow")).toBe("medium");
    // The rate-limit pseudo tool is not a tool.
    expect(facts.tools.map((t) => t.tool)).not.toContain("(rate limited)");
    expect(facts.tools.find((t) => t.tool === "save_note")).toMatchObject({ calls: 10, errors: 6, avgMs: 240, maxMs: 500 });
    // Findings come most severe first.
    const order = { high: 0, medium: 1, low: 2, info: 3 };
    expect(facts.findings.map((f) => order[f.severity])).toEqual([...facts.findings.map((f) => order[f.severity])].sort((a, b) => a - b));
  });

  it("reports agents that cannot sign in, idle and long-paused agents, old keys, unused connectors and tools", () => {
    const facts = buildAdvisorFacts(input({ calls: [{ agentId: "a1", tool: "whoami", status: "ok", count: 3, avgMs: 10, maxMs: 10 }] }));
    expect(severityOf(facts, "agents", "will be refused at sign-in")).toBe("medium");
    expect(facts.findings.find((f) => f.finding.includes("refused at sign-in"))!.finding).toContain("Orphan (Monument)");
    expect(severityOf(facts, "agents", "unused for 30 days")).toBe("low");
    expect(facts.findings.find((f) => f.finding.includes("unused for 30 days"))!.finding).toContain("Old Grok");
    expect(severityOf(facts, "agents", "paused for more than 30 days")).toBe("low");
    expect(severityOf(facts, "keys", "1 API key not used")).toBe("low");
    expect(severityOf(facts, "connections", "never finished signing in (ChatGPT)")).toBe("info");
    expect(facts.unusedTools).toEqual(["list_forms", "save_note", "search_brain"]);
    // Live agents by client: Claude 1 (+1 connector), GrokBot (Cursor) 1, OpenAI 1; the paused one is left out.
    expect(facts.connections).toEqual([
      { platform: "claude", label: "Claude", agents: 1, connectors: 1 },
      { platform: "cursor", label: "GrokBot", agents: 1, connectors: 0 },
      { platform: "openai", label: "OpenAI", agents: 1, connectors: 0 },
    ]);
    expect(facts.findings.some((f) => f.area === "requests")).toBe(false);
    expect(severityOf(buildAdvisorFacts(input({ pendingLevelRequests: 2 })), "requests", "2 agent level requests")).toBe("medium");
  });

  it("stays quiet with too few calls to judge", () => {
    const facts = buildAdvisorFacts(input({ agents: [], keys: [], oauthClients: [], calls: [{ agentId: "a1", tool: "save_note", status: "error", count: 2, avgMs: 10, maxMs: 10 }] }));
    expect(facts.findings.filter((f) => f.severity !== "info")).toEqual([]);
    expect(buildAdvisorFacts(input({ agents: [], keys: [], oauthClients: [] })).findings).toEqual([expect.objectContaining({ severity: "info", finding: "No agent calls in the last 7 days." })]);
  });

  it("cleans messages and the AI's answer, and has a plain fallback", () => {
    expect(cleanMessage("  no access\n for a.b+c@x.co.uk  ")).toBe("no access for [email]");
    expect(cleanMessage("x".repeat(400))).toHaveLength(160);
    const advice = normalizeAdvice({ summary: " ok ", actions: Array.from({ length: 9 }, (_, i) => ({ priority: i ? "low" : ("urgent" as never), title: `t${i}`, why: "w", how: "h" })), risks: ["a", "", "b", "c", "d", "e"] });
    expect(advice.summary).toBe("ok");
    expect(advice.actions).toHaveLength(6);
    expect(advice.actions[0]!.priority).toBe("medium");
    expect(advice.risks).toEqual(["a", "b", "c", "d"]);
    const facts = buildAdvisorFacts(input({ calls: [{ agentId: "a3", tool: "list_forms", status: "denied", count: 20, avgMs: 1, maxMs: 1 }] }));
    const fallback = fallbackAdvice(facts, "no AI key is set");
    expect(fallback.fallback).toBe(true);
    expect(fallback.actions[0]).toMatchObject({ priority: "high" });
    expect(fallback.risks.length).toBeGreaterThan(0);
  });

  it("is a known AI feature with a strict schema", () => {
    expect(AI_FEATURES.find((f) => f.id === "agents.mcp-advisor")).toMatchObject({ area: "AI Agents MCP" });
    expect(ADVISOR_SCHEMA.required).toEqual(["summary", "actions", "risks"]);
    expect(ADVISOR_SCHEMA.additionalProperties).toBe(false);
    expect(ADVISOR_SCHEMA.properties.actions.items.additionalProperties).toBe(false);
  });
});

describe("MCP Advisor on the database", () => {
  const suffix = randomBytes(4).toString("hex");
  const db = rawPrisma();
  const ownerEmail = `advisor-owner-${suffix}@example.com`;
  let organizationId = "";
  let agentId = "";
  let actorId = "";
  let planId = "";
  const reportIds: string[] = [];

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    actorId = (await db.user.create({ data: { email: `advisor-staff-${suffix}@example.com` } })).id;
    planId = (await db.plan.create({ data: { key: `advisor-${suffix}`, name: "Advisor test", seatLimit: 3, monthlyPriceCents: 0 } })).id;
    const created = await provisionOrganization({ name: `Advisor Org ${suffix}`, slug: `advisor-${suffix}`, planId, adminEmail: ownerEmail, actorId, actorEmail: `advisor-staff-${suffix}@example.com`, permissionKeys: ["settings.manage"] });
    organizationId = created.organizationId;
    await activateInvitedMemberships((await db.user.findUniqueOrThrow({ where: { email: ownerEmail } })).id);
    const ownerId = (await db.user.findUniqueOrThrow({ where: { email: ownerEmail } })).id;
    agentId = (await createAgentMember({ organizationId, ownerUserId: ownerId, name: "Advisor Claude", platform: "claude", connection: "key", actorId })).agentId;
    const call = (tool: string, status: string, durationMs: number, createdAt = new Date()) => ({ organizationId, agentId, tool, status, durationMs, createdAt, message: status === "denied" ? "You need permission to use forms." : status === "error" ? "Bad input." : null });
    await platformTx((tx) =>
      tx.aiAgentCall.createMany({
        data: [
          ...Array.from({ length: 6 }, () => call("whoami", "ok", 50)),
          ...Array.from({ length: 4 }, () => call("list_forms", "denied", 20)),
          ...Array.from({ length: 3 }, () => call("search_brain", "ok", 8000)),
          call("(rate limited)", "rate_limited", 0),
          call("whoami", "ok", 50, new Date(Date.now() - 20 * DAY)),
          call("whoami", "ok", 50, new Date(Date.now() - 200 * DAY)),
        ],
      }),
    );
  });

  afterAll(async () => {
    const agentUsers = await platformTx((tx) => tx.aiAgent.findMany({ where: { organizationId }, select: { userId: true } }));
    await platformTx((tx) => tx.mcpAdvisorReport.deleteMany({ where: { id: { in: reportIds } } }));
    await db.organization.deleteMany({ where: { id: organizationId } });
    await db.user.deleteMany({ where: { OR: [{ email: { in: [ownerEmail, `advisor-staff-${suffix}@example.com`] } }, { id: { in: agentUsers.map((row) => row.userId) } }] } });
    await db.plan.deleteMany({ where: { id: planId } });
  });

  it("reads the call log for the period", async () => {
    const { advisorFacts } = await import("./advisor");
    const week = await advisorFacts({ days: 7, organizationId, toolNames: ["whoami", "list_forms", "search_brain", "save_note"] });
    expect(week.totals).toMatchObject({ calls: 14, ok: 9, denied: 4, rateLimited: 1, errors: 0, activeAgents: 1 });
    expect(week.agents[0]).toMatchObject({ name: "Advisor Claude", organization: `Advisor Org ${suffix}`, platform: "Claude", denied: 4, deniedTools: ["list_forms"] });
    expect(week.tools.find((t) => t.tool === "search_brain")).toMatchObject({ calls: 3, avgMs: 8000 });
    expect(week.unusedTools).toEqual(["save_note"]);
    expect(week.findings.map((f) => f.area)).toEqual(expect.arrayContaining(["permissions", "rate_limits", "speed"]));
    expect(week.connections).toEqual([{ platform: "claude", label: "Claude", agents: 1, connectors: 0 }]);
    const month = await advisorFacts({ days: 30, organizationId, toolNames: ["whoami"] });
    expect(month.totals.calls).toBe(15);
  });

  it("writes a report with a plain fallback when no AI key is set", async () => {
    const { runMcpAdvisor } = await import("./advisor");
    const saved = { ...process.env };
    for (const key of ["OPENROUTER_API_KEY", "OPENROUTER_API_BG_KEY", "ANTHROPIC_API_KEY", "AI_PROVIDER", "AWS_BEARER_TOKEN_BEDROCK"]) delete process.env[key];
    try {
      const report = await platformTx((tx) => tx.mcpAdvisorReport.create({ data: { periodDays: 7 }, select: { id: true } }));
      reportIds.push(report.id);
      await runMcpAdvisor(report.id);
      const done = await platformTx((tx) => tx.mcpAdvisorReport.findUniqueOrThrow({ where: { id: report.id } }));
      expect(done.status).toBe("done");
      expect(done.advice).toMatchObject({ fallback: true });
      expect(done.facts).toMatchObject({ periodDays: 7 });
    } finally {
      Object.assign(process.env, saved);
    }
  }, 120_000);

  it("removes calls older than 180 days", async () => {
    const { trimAgentCalls } = await import("./calls-retention");
    const result = await trimAgentCalls();
    expect(result.removed).toBeGreaterThanOrEqual(1);
    const left = await platformTx((tx) => tx.aiAgentCall.count({ where: { agentId } }));
    expect(left).toBe(15);
  });
});
