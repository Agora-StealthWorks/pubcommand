import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawPrisma, tenantDb } from "@pubcommand/db";
import { replaceTrades, syncService, TRADE_BATCH } from "./sync";

/**
 * Publication track records: a sync reads the source and replaces the stored trades; a failed read keeps the
 * trades and records why. The Google Sheet is faked (public CSV, no service account; no network).
 */

process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const db = rawPrisma();
const suffix = randomBytes(4).toString("hex");
const ids = { plan: "", org: "", brand: "", publication: "", service: "" };

/** The fake sheet: tab name → rows. Served as the .xlsx download of a link-shared sheet. */
let sheet: Record<string, unknown[][]> = {};
let shared = true;
const fakeFetch = (async (input: RequestInfo | URL) => {
  const url = String(input);
  if (shared && url.includes("/export?format=xlsx")) {
    const ExcelJS = (await import("exceljs")).default;
    const workbook = new ExcelJS.Workbook();
    for (const [name, rows] of Object.entries(sheet)) workbook.addWorksheet(name).addRows(rows);
    const bytes = await workbook.xlsx.writeBuffer();
    return new Response(bytes as ArrayBuffer, { status: 200, headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" } });
  }
  return new Response("<html>sign in</html>", { status: 200, headers: { "content-type": "text/html" } });
}) as typeof fetch;

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `trsync-${suffix}`, name: "Track Record sync test", seatLimit: 5, monthlyPriceCents: 0 } });
  const org = await db.organization.create({ data: { name: `TrSync ${suffix}`, slug: `trsync-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const brand = await db.brand.create({ data: { organizationId: org.id, name: "Monument", slug: `mon-${suffix}`, niche: "finance" } });
  const t = tenantDb(org.id);
  const publication = await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: "WAR", slug: "war-room", name: "The War Room" } });
  const service = await t.trackRecordService.create({
    data: {
      organizationId: org.id,
      brandId: brand.id,
      publicationId: publication.id,
      source: "GSHEET",
      sheetId: "sheet-id-for-test-0000000000",
      editorAliases: { B: "Bryan Bottarelli" },
      kind: "HYBRID",
      weighted: true,
    },
  });
  Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id, publication: publication.id, service: service.id });
});

afterAll(async () => {
  if (ids.org) await db.organization.delete({ where: { id: ids.org } }).catch(() => undefined);
  if (ids.plan) await db.plan.delete({ where: { id: ids.plan } }).catch(() => undefined);
});

async function service() {
  return (await tenantDb(ids.org).trackRecordService.findFirst({ where: { id: ids.service } }))!;
}

describe("publication record sync", () => {
  it("reads the sheet, stores the trades and reports rows it could not read", async () => {
    sheet = {
      "Summary Stats": [["Win rate", 0.6]],
      "Since Inception": [
        ["Symbol", "B/K", "Open Date", "Close Date", "Gain %", "Weight"],
        ["AAPL", "B", new Date(Date.UTC(2026, 9, 1)), new Date(Date.UTC(2026, 9, 20)), 0.5, 1],
        ["NVDA", "B", new Date(Date.UTC(2026, 10, 1)), null, null, null],
        ["MSFT", "B", null, new Date(Date.UTC(2026, 9, 20)), 0.05, null],
      ],
      MTD: [["Symbol", "Open Date", "Close Date", "Gain %"], ["AAPL", new Date(Date.UTC(2026, 9, 1)), new Date(Date.UTC(2026, 9, 20)), 0.5]],
    };
    const result = await syncService(ids.org, await service(), fakeFetch);
    expect(result).toMatchObject({ ok: true, trades: 2, issues: 1 });
    const trades = await tenantDb(ids.org).trackRecordTrade.findMany({ where: { serviceId: ids.service }, orderBy: { symbol: "asc" } });
    expect(trades.map((t) => [t.symbol, t.status, t.returnPct, t.editor])).toEqual([
      ["AAPL", "CLOSED", 0.5, "Bryan Bottarelli"],
      ["NVDA", "OPEN", null, "Bryan Bottarelli"],
    ]);
    const after = await service();
    expect(after.lastSyncOk).toBe(true);
    expect(after.lastSyncIssues).toEqual([{ tab: "Since Inception", row: 4, symbol: "MSFT", reason: "No open date" }]);
    // Every tab is reported: the summary skipped, the month tab read but its trade counted once.
    expect((after.detectedTabs as { tab: string; read: boolean; trades: number }[]).map((t) => [t.tab, t.read, t.trades])).toEqual([
      ["Summary Stats", false, 0],
      ["Since Inception", true, 2],
      ["MTD", true, 0],
    ]);
  });

  it("replaces trades on the next sync: a row fixed or removed in the sheet is fixed or removed here", async () => {
    sheet = { "Since Inception": [["Symbol", "B/K", "Open Date", "Close Date", "Gain %"], ["AAPL", "B", "10/1/2026", "10/20/2026", "40%"]] };
    const result = await syncService(ids.org, await service(), fakeFetch);
    expect(result).toMatchObject({ ok: true, trades: 1 });
    const trades = await tenantDb(ids.org).trackRecordTrade.findMany({ where: { serviceId: ids.service } });
    expect(trades).toHaveLength(1);
    expect(trades[0]!.returnPct).toBeCloseTo(0.4);
  });

  it("keeps the stored trades and says why when the sheet cannot be read", async () => {
    shared = false;
    const result = await syncService(ids.org, await service(), fakeFetch);
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/could not be opened/);
    expect(await tenantDb(ids.org).trackRecordTrade.count({ where: { serviceId: ids.service } })).toBe(1);
    expect((await service()).lastSyncOk).toBe(false);
  });

  it("does not let another organization see the trades", async () => {
    const other = await db.organization.findFirst({ where: { id: { not: ids.org } }, select: { id: true } });
    if (!other) return;
    expect(await tenantDb(other.id).trackRecordTrade.count({ where: { serviceId: ids.service } })).toBe(0);
  });
  it("replaces a large record in batches inside one transaction (the hourly job hit Prisma's 5 s limit)", async () => {
    const trade = (i: number) => ({
      organizationId: ids.org,
      brandId: ids.brand,
      serviceId: ids.service,
      sourceKey: `big-${i}`,
      name: `Trade ${i}`,
      symbol: `T${i}`,
      underlying: `T${i}`,
      status: "CLOSED",
      openDate: new Date("2026-01-02T00:00:00Z"),
      closeDate: new Date("2026-02-02T00:00:00Z"),
      returnPct: 0.01,
    });
    const count = TRADE_BATCH * 5 + 7;
    await replaceTrades(ids.org, ids.service, Array.from({ length: count }, (_, i) => trade(i)));
    expect(await tenantDb(ids.org).trackRecordTrade.count({ where: { serviceId: ids.service } })).toBe(count);

    // A failure in a later batch rolls the whole swap back: the stored record is never half-replaced.
    const broken = [...Array.from({ length: TRADE_BATCH + 1 }, (_, i) => trade(i)), { ...trade(-1), status: null as unknown as string }];
    await expect(replaceTrades(ids.org, ids.service, broken)).rejects.toThrow();
    expect(await tenantDb(ids.org).trackRecordTrade.count({ where: { serviceId: ids.service } })).toBe(count);

    await replaceTrades(ids.org, ids.service, [trade(1)]);
    expect(await tenantDb(ids.org).trackRecordTrade.count({ where: { serviceId: ids.service } })).toBe(1);
  });
});
