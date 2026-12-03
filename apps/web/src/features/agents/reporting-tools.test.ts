import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, Prisma } from "@pubcommand/db";
import type { AgentContext } from "./context";
import { REPORTING_TOOLS } from "./reporting-tools";
import { ToolError } from "./tool-kit";
import { toolOffered } from "./tools";

/**
 * Platform agents and Reporting: they read the setup and the sales; with "Can make admin changes" they set the sheet
 * links and mapping and clear the history, each with a reason in the platform audit log. These tests empty the sales
 * tables (CI uses a throwaway database).
 */

process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const ctx = (allowAdminActions: boolean, scope: "platform" | "organization" = "platform") =>
  ({ scope, allowAdminActions, level: allowAdminActions ? "platform_admin" : "platform_viewer", effects: allowAdminActions ? ["read", "write", "delete", "admin"] : ["read"], agent: { id: randomUUID(), name: "Test agent", platform: "claude", userId: randomUUID(), ownerUserId: randomUUID() } }) as unknown as AgentContext;
const tool = (name: string) => REPORTING_TOOLS.find((t) => t.name === name)!;
let saved: { id: string; spreadsheetId: string; sheets: string[]; tab: string; headers: string[]; mapping: Prisma.JsonValue }[] = [];
const A = "1abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNO1";
const B = "1abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNO2";

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  saved = await platformTx((tx) => tx.reportSource.findMany({ select: { id: true, spreadsheetId: true, sheets: true, tab: true, headers: true, mapping: true } }));
  await platformTx(async (tx) => {
    await tx.salesRecord.deleteMany({});
    await tx.salesCapture.deleteMany({});
    const capture = await tx.salesCapture.create({ data: { sourceId: "sales_history", contentHash: "x", trigger: "import", dates: ["2022-01-01", "2022-01-02"], rowCount: 2 } });
    await tx.salesRecord.createMany({
      data: [
        { saleDate: new Date("2022-01-01T00:00:00Z"), affiliate: "Oxford Group", itemCode: "XAI", itemName: "McCall Innovation Report", creativeCode: "XAI-1", vendor: "In-house", irisPage1: "Order form A", orders: 2, revenueCents: 20000n, pubType: "FRONTEND", captureId: capture.id },
        { saleDate: new Date("2022-01-02T00:00:00Z"), affiliate: "Oxford Group", itemCode: "XAI", itemName: "McCall Innovation Report", creativeCode: "XAI-2", vendor: "Partner", irisPage1: "Upsell", orders: 1, revenueCents: 5000n, pubType: "BACKEND", captureId: capture.id },
      ],
    });
    await tx.reportSource.update({ where: { id: "sales_history" }, data: { headers: ["Day(Transaction Date)", "Creative Code", "Orders", "Sales", "Vendor"], mapping: Prisma.DbNull } });
  });
});

afterAll(async () => {
  await platformTx(async (tx) => {
    await tx.salesRecord.deleteMany({});
    await tx.salesCapture.deleteMany({});
    for (const s of saved) await tx.reportSource.update({ where: { id: s.id }, data: { spreadsheetId: s.spreadsheetId, sheets: s.sheets, tab: s.tab, headers: s.headers, mapping: s.mapping ?? Prisma.DbNull, progress: Prisma.DbNull, status: "IDLE", cursor: 0 } });
  });
});

describe("Reporting tools for platform agents", () => {
  it("are platform-only, and the changing ones need admin changes", () => {
    expect(REPORTING_TOOLS.every((t) => !toolOffered(ctx(true, "organization"), t))).toBe(true);
    expect(REPORTING_TOOLS.filter((t) => toolOffered(ctx(false), t)).map((t) => t.name)).toEqual(["reporting_status", "reporting_sales"]);
    expect(REPORTING_TOOLS.filter((t) => toolOffered(ctx(true), t)).length).toBe(REPORTING_TOOLS.length);
  });

  it("read the sales, grouped and opened", async () => {
    const sales = (await tool("reporting_sales").run(ctx(false), { from: "2022-01-01", to: "2022-01-31", group: "affiliate" })).data as { totals: { orders: number; revenue_usd: number }; rows: { affiliate: string }[] };
    expect(sales.totals).toMatchObject({ orders: 3, revenue_usd: 250 });
    expect(sales.rows[0]!.affiliate).toBe("Oxford Group");
    const back = (await tool("reporting_sales").run(ctx(false), { from: "2022-01-01", to: "2022-01-31", pub_type: "back" })).data as { totals: { orders: number } };
    expect(back.totals.orders).toBe(1);
    const open = (await tool("reporting_sales").run(ctx(false), { from: "2022-01-01", to: "2022-01-31", breakdown: "XAI-1" })).data as { breakdown: { iris_page_1: string; orders: number }[] };
    expect(open.breakdown).toEqual([expect.objectContaining({ iris_page_1: "Order form A", vendor: "In-house", orders: 2 })]);
  });

  it("set the history links and mapping, with a reason", async () => {
    await expect(tool("reporting_set_sheets").run(ctx(true), { source: "history", links: [A] })).rejects.toThrow(ToolError);
    await tool("reporting_set_sheets").run(ctx(true), { source: "history", links: [`https://docs.google.com/spreadsheets/d/${A}/edit`, B], reason: "Quarterly history exports" });
    await expect(tool("reporting_set_sheets").run(ctx(true), { source: "daily", links: [A, B], reason: "two links for daily" })).rejects.toThrow("one link");
    await expect(tool("reporting_set_mapping").run(ctx(true), { source: "history", mapping: { saleDate: "Nope" }, reason: "map the date" })).rejects.toThrow("not a column");
    await tool("reporting_set_mapping").run(ctx(true), { source: "history", mapping: { vendor: "" }, reason: "vendor is not used" });
    const status = (await tool("reporting_status").run(ctx(false), {})).data as { sources: { source: string; sheets: string[]; mapping: Record<string, string> }[] };
    const history = status.sources.find((s) => s.source === "history")!;
    expect(history.sheets).toEqual([`https://docs.google.com/spreadsheets/d/${A}/edit`, `https://docs.google.com/spreadsheets/d/${B}/edit`]);
    expect(history.mapping).toMatchObject({ saleDate: "Day(Transaction Date)", creativeCode: "Creative Code", orders: "Orders", revenue: "Sales" });
    expect(history.mapping.vendor).toBeUndefined();
  });

  it("clear the history only with confirm", async () => {
    await expect(tool("reporting_history").run(ctx(true), { action: "clear", reason: "start over" })).rejects.toThrow("confirm");
    const result = (await tool("reporting_history").run(ctx(true), { action: "clear", confirm: true, reason: "start over" })).data as { cleared_rows: number };
    expect(result.cleared_rows).toBe(2);
    const sales = (await tool("reporting_sales").run(ctx(false), { from: "2022-01-01", to: "2022-01-31" })).data as { totals: { orders: number } };
    expect(sales.totals.orders).toBe(0);
  });
});
