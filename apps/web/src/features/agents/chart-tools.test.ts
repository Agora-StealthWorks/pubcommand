import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rawPrisma } from "@pubcommand/db";
import type { AgentContext } from "./context";
import { ToolError } from "./tool-kit";
import { toolOffered } from "./tools";

/**
 * ChartBuilder tools against the local database, on pasted CSV data (no market data provider): an
 * organization agent makes and changes charts only in its own organization's brands, with charts.read or
 * charts.write; saves go through saveChart (audit row, Brain note, file token).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

vi.mock("next/server", () => ({ after: () => undefined }));

const { CHART_TOOLS } = await import("./chart-tools");

const suffix = randomBytes(4).toString("hex");
const db = rawPrisma();
const ids = { plan: "", orgA: "", orgB: "", brandA: "", brandB: "", user: "", chartB: "" };
const tool = (name: string) => CHART_TOOLS.find((t) => t.name === name)!;
const CSV = "date,close\n2024-01-02,100\n2024-06-03,120\n2025-01-02,150\n2025-06-02,180\n";
const PERMISSION_MODULES = { "charts.read": "charts", "charts.write": "charts" };

function orgCtx(permissions: string[], org: "A" | "B" = "A"): AgentContext {
  const organizationId = org === "A" ? ids.orgA : ids.orgB;
  const brand = org === "A" ? { id: ids.brandA, name: "Alpha Trader", slug: `alpha-${suffix}` } : { id: ids.brandB, name: "Beta Trader", slug: `beta-${suffix}` };
  return {
    scope: "organization",
    level: "custom", effects: ["read", "write", "delete", "admin"], allowAdminActions: false,
    organization: { id: organizationId, slug: `ch-${org.toLowerCase()}-${suffix}`, name: `Charts ${org}` },
    origin: "http://localhost:3000",
    host: "localhost:3000",
    agent: { id: "agent", name: "Test agent", platform: "claude", userId: ids.user, ownerUserId: ids.user },
    tokenId: "token",
    brands: [brand],
    subject: {
      userId: ids.user,
      organizationId,
      roleId: "role",
      membershipBrandId: null,
      membershipWorkspaceId: null,
      grants: permissions.map((permission) => ({ permission, effect: "allow" as const, brandId: null, workspaceId: null, roleId: "role" })),
      exclusions: [],
      entitledModuleIds: ["charts"],
      permissionModules: PERMISSION_MODULES,
    },
  };
}

const platformCtx = (allowAdminActions: boolean): AgentContext => ({ ...orgCtx([]), scope: "platform", allowAdminActions, level: allowAdminActions ? "platform_admin" : "platform_viewer", effects: allowAdminActions ? ["read", "write", "delete", "admin"] : ["read"], brands: [] });

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `ch-${suffix}`, name: "Chart tools test", seatLimit: 5, monthlyPriceCents: 0 } });
  const orgA = await db.organization.create({ data: { name: `Charts A ${suffix}`, slug: `ch-a-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const orgB = await db.organization.create({ data: { name: `Charts B ${suffix}`, slug: `ch-b-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const brandA = await db.brand.create({ data: { organizationId: orgA.id, name: "Alpha Trader", slug: `alpha-${suffix}` } });
  const brandB = await db.brand.create({ data: { organizationId: orgB.id, name: "Beta Trader", slug: `beta-${suffix}` } });
  const user = await db.user.create({ data: { email: `ch-${suffix}@example.com`, name: "Agent user" } });
  const chartB = await db.chart.create({ data: { organizationId: orgB.id, brandId: brandB.id, name: "Other org chart", symbol: "AMD", spec: {}, tokens: {}, bars: [], source: "Test" } });
  Object.assign(ids, { plan: plan.id, orgA: orgA.id, orgB: orgB.id, brandA: brandA.id, brandB: brandB.id, user: user.id, chartB: chartB.id });
});

afterAll(async () => {
  await db.organization.deleteMany({ where: { id: { in: [ids.orgA, ids.orgB] } } });
  await db.user.deleteMany({ where: { id: ids.user } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

describe("chart tools", () => {
  it("are listed for anyone who can open ChartBuilder; platform agents change things only with admin changes", () => {
    expect(CHART_TOOLS.every((t) => toolOffered(orgCtx(["charts.read"]), t))).toBe(true);
    expect(CHART_TOOLS.every((t) => toolOffered(orgCtx(["charts.write"]), t))).toBe(true);
    expect(CHART_TOOLS.some((t) => toolOffered(orgCtx([]), t))).toBe(false);
    const off = orgCtx(["charts.read"]);
    off.subject = { ...off.subject, entitledModuleIds: [] };
    expect(CHART_TOOLS.some((t) => toolOffered(off, t))).toBe(false);
    expect(CHART_TOOLS.filter((t) => toolOffered(platformCtx(false), t)).map((t) => t.name).sort()).toEqual(["chart_options", "get_chart", "list_charts"]);
    expect(CHART_TOOLS.every((t) => toolOffered(platformCtx(true), t))).toBe(true);
  });

  it("refuses without access, and an organization argument from an organization agent", async () => {
    await expect(tool("create_chart").run(orgCtx([]), { ticker: "CSV", csv: CSV })).rejects.toThrow(/charts.read/);
    await expect(tool("list_charts").run(orgCtx(["charts.read"]), { organization: `ch-b-${suffix}` })).rejects.toThrow(/only for platform agents/);
    await expect(tool("create_chart").run(platformCtx(false), { organization: `ch-a-${suffix}`, ticker: "CSV", csv: CSV })).rejects.toThrow(/level does not let it make changes/);
  });

  it("lists the allowed values and the templates", async () => {
    const out = (await tool("chart_options").run(orgCtx(["charts.read"]), {})).data as { chartTypes: string[]; sizes: Record<string, string>; templates: { slug: string | null }[]; tokens: Record<string, string> };
    expect(out.chartTypes).toEqual(["area", "line", "candle", "ohlc"]);
    expect(out.sizes.square).toMatch(/1080×1080/);
    expect(out.templates.length).toBeGreaterThan(0);
    expect(out.tokens.gain).toBeTruthy();
  });

  it("makes a chart, reads it back, changes it, and keeps it in its own brand", async () => {
    const ctx = orgCtx(["charts.read"]);
    await expect(tool("create_chart").run(ctx, { ticker: "CSV", csv: CSV, chartType: "pie" })).rejects.toThrow(/chartType must be one of/);
    const made = await tool("create_chart").run(ctx, { ticker: "CSV", csv: CSV, period: "MAX", headline: "UP {gainRounded}", title: "My data", size: "square", name: "Agent chart" });
    const chart = (made.data as { chart: { id: string; name: string; headline: string; figures: Record<string, string>; files: { png: string } | null; config: { chartType: string; size: { preset: string }; title: string; headline: string } } }).chart;
    expect(chart.name).toBe("Agent chart");
    expect(chart.figures.gain).toBe("80%");
    expect(chart.headline).toContain("UP");
    expect(chart.config).toMatchObject({ size: { preset: "square" }, title: "My data", headline: "UP {gainRounded}" });
    expect(chart.files?.png).toMatch(new RegExp(`/api/v1/charts/files/[A-Za-z0-9_-]+\\.png`));
    expect(chart.files?.png).toContain(`ch-a-${suffix}`);
    const row = await db.chart.findUnique({ where: { id: chart.id } });
    expect(row).toMatchObject({ organizationId: ids.orgA, brandId: ids.brandA, createdVia: "agent", createdById: ids.user });
    expect(await db.auditLog.findFirst({ where: { organizationId: ids.orgA, action: "chart.created", targetId: chart.id } })).toMatchObject({ actorId: ids.user, targetType: "chart" });

    const changed = (await tool("update_chart").run(ctx, { chart_id: chart.id, chartType: "line", subtitle: "Since 2024" })).data as { chart: { name: string; config: { chartType: string; subtitle: string; title: string; size: { preset: string }; ticker: string } } };
    expect(changed.chart.name).toBe("Agent chart");
    expect(changed.chart.config).toMatchObject({ chartType: "line", subtitle: "Since 2024", title: "My data", size: { preset: "square" }, ticker: "CSV" });
    expect(await db.auditLog.count({ where: { organizationId: ids.orgA, action: "chart.updated", targetId: chart.id } })).toBe(1);

    const listed = (await tool("list_charts").run(ctx, { search: "agent" })).data as { charts: { id: string }[] };
    expect(listed.charts.map((c) => c.id)).toEqual([chart.id]);
    const full = (await tool("get_chart").run(ctx, { chart_id: chart.id, include_spec: true })).data as { spec: { chartType: string } };
    expect(full.spec.chartType).toBe("line");
  });

  it("cannot read or change another organization's chart", async () => {
    const ctx = orgCtx(["charts.read", "charts.write"]);
    await expect(tool("get_chart").run(ctx, { chart_id: ids.chartB })).rejects.toBeInstanceOf(ToolError);
    await expect(tool("update_chart").run(ctx, { chart_id: ids.chartB, title: "Hijacked" })).rejects.toBeInstanceOf(ToolError);
    await expect(tool("list_charts").run(ctx, { brand: `beta-${suffix}` })).rejects.toThrow(/No brand/);
    expect(await db.chart.findUnique({ where: { id: ids.chartB } })).toMatchObject({ name: "Other org chart" });
  });

  it("platform agents with admin changes make charts in the organization they name", async () => {
    const made = (await tool("create_chart").run(platformCtx(true), { organization: `ch-a-${suffix}`, ticker: "CSV", csv: CSV, name: "Console chart" })).data as { chart: { id: string } };
    expect(await db.chart.findUnique({ where: { id: made.chart.id } })).toMatchObject({ organizationId: ids.orgA, brandId: ids.brandA });
  });
});
