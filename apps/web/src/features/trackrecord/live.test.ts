import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawPrisma, tenantDb } from "@pubcommand/db";
import { liveSourceOptions, syncLivePortfolio } from "./live";

/**
 * Live portfolios: positions are copied from the publication's stored Track Record trades, a person's change is
 * kept by later syncs, and a deleted position stays deleted.
 */

process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const db = rawPrisma();
const suffix = randomBytes(4).toString("hex");
const ids = { plan: "", org: "", brand: "", service: "", portfolio: "" };
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

async function setTrades(rows: { key: string; symbol: string; portfolio: string; status: "OPEN" | "CLOSED"; entry: number | null; exit?: number; ret?: number }[]) {
  await db.trackRecordTrade.deleteMany({ where: { serviceId: ids.service } });
  await db.trackRecordTrade.createMany({
    data: rows.map((r) => ({
      organizationId: ids.org,
      brandId: ids.brand,
      serviceId: ids.service,
      sourceKey: r.key,
      portfolio: r.portfolio,
      name: r.symbol,
      symbol: r.symbol,
      underlying: r.symbol,
      status: r.status,
      openDate: day("2026-10-01"),
      closeDate: r.status === "CLOSED" ? day("2026-10-20") : null,
      entryPrice: r.entry,
      exitPrice: r.exit ?? null,
      returnPct: r.ret ?? null,
    })),
  });
}

async function positions() {
  // Sorted here, not by the database: CI's collation differs.
  const rows = await tenantDb(ids.org).trackPosition.findMany({ where: { portfolioId: ids.portfolio } });
  return rows.sort((a, b) => (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0));
}

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `trlive-${suffix}`, name: "Live portfolio test", seatLimit: 5, monthlyPriceCents: 0 } });
  const org = await db.organization.create({ data: { name: `TrLive ${suffix}`, slug: `trlive-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const brand = await db.brand.create({ data: { organizationId: org.id, name: "Monument", slug: `mon-${suffix}`, niche: "finance" } });
  const t = tenantDb(org.id);
  const publication = await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: "WAR", slug: "war-room", name: "The War Room" } });
  const service = await t.trackRecordService.create({ data: { organizationId: org.id, brandId: brand.id, publicationId: publication.id, source: "AIRTABLE", airtablePubCode: "MTA", lastSyncOk: true } });
  const portfolio = await t.trackPortfolio.create({ data: { organizationId: org.id, brandId: brand.id, name: "War Room · Main", kind: "LIVE", serviceId: service.id, sourcePortfolio: "Main" } });
  Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id, service: service.id, portfolio: portfolio.id });
});

afterAll(async () => {
  if (ids.org) await db.organization.delete({ where: { id: ids.org } }).catch(() => undefined);
  if (ids.plan) await db.plan.delete({ where: { id: ids.plan } }).catch(() => undefined);
});

describe("Live portfolio sync", () => {
  it("copies the followed portfolio's trades into positions and lists the source's portfolios", async () => {
    await setTrades([
      { key: "a", symbol: "AAPL", portfolio: "Main", status: "OPEN", entry: 100 },
      { key: "m", symbol: "MSFT", portfolio: "Main", status: "CLOSED", entry: 200, exit: 220 },
      { key: "o", symbol: "TSLA", portfolio: "Options", status: "OPEN", entry: 10 },
      { key: "x", symbol: "NVDA", portfolio: "Main", status: "OPEN", entry: null },
    ]);
    const result = await syncLivePortfolio(ids.org, ids.portfolio);
    expect(result).toMatchObject({ ok: true, created: 2, skipped: 1 });
    const rows = await positions();
    expect(rows.map((r) => [r.symbol, r.status, r.exitPrice])).toEqual([
      ["AAPL", "OPEN", null],
      ["MSFT", "CLOSED", 220],
    ]);
    const options = await liveSourceOptions(ids.org, ids.brand);
    expect(options).toHaveLength(1);
    const byName = Object.fromEntries(options[0]!.portfolios.map((p) => [p.name, p.linkedPortfolioId]));
    expect(byName).toEqual({ Main: ids.portfolio, Options: null });
  });

  it("keeps a person's change and a deletion on the next sync, and follows the source otherwise", async () => {
    const t = tenantDb(ids.org);
    const [aapl, msft] = await positions();
    await t.trackPosition.updateMany({ where: { id: aapl!.id }, data: { status: "CLOSED", exitPrice: 130, exitDate: day("2026-11-01"), editedAt: new Date() } });
    await t.trackPosition.updateMany({ where: { id: msft!.id }, data: { deletedAt: new Date() } });
    await setTrades([
      { key: "a", symbol: "AAPL", portfolio: "Main", status: "OPEN", entry: 101 },
      { key: "m", symbol: "MSFT", portfolio: "Main", status: "CLOSED", entry: 200, exit: 230 },
      { key: "g", symbol: "GOOG", portfolio: "Main", status: "CLOSED", entry: null, ret: 0.1 },
    ]);
    const result = await syncLivePortfolio(ids.org, ids.portfolio);
    expect(result).toMatchObject({ ok: true, created: 1, keptEdited: 1 });
    const rows = (await positions()).filter((r) => !r.deletedAt);
    expect(rows.map((r) => [r.symbol, r.status, r.entryPrice, r.exitPrice])).toEqual([
      ["AAPL", "CLOSED", 100, 130],
      ["GOOG", "CLOSED", 100, 110],
    ]);
  });

  it("brings a trade back after the sync removed it", async () => {
    await setTrades([{ key: "g", symbol: "GOOG", portfolio: "Main", status: "CLOSED", entry: null, ret: 0.1 }]);
    await syncLivePortfolio(ids.org, ids.portfolio);
    expect((await positions()).filter((r) => !r.deletedAt).map((r) => r.symbol)).toEqual(["AAPL", "GOOG"]);
    await setTrades([
      { key: "g", symbol: "GOOG", portfolio: "Main", status: "CLOSED", entry: null, ret: 0.1 },
      { key: "n", symbol: "NFLX", portfolio: "Main", status: "OPEN", entry: 50 },
    ]);
    await syncLivePortfolio(ids.org, ids.portfolio);
    await setTrades([{ key: "g", symbol: "GOOG", portfolio: "Main", status: "CLOSED", entry: null, ret: 0.1 }]);
    await syncLivePortfolio(ids.org, ids.portfolio);
    await setTrades([
      { key: "g", symbol: "GOOG", portfolio: "Main", status: "CLOSED", entry: null, ret: 0.1 },
      { key: "n", symbol: "NFLX", portfolio: "Main", status: "OPEN", entry: 50 },
    ]);
    const result = await syncLivePortfolio(ids.org, ids.portfolio);
    expect(result.created).toBe(1);
    expect((await positions()).filter((r) => !r.deletedAt).map((r) => r.symbol)).toEqual(["AAPL", "GOOG", "NFLX"]);
  });

  it("keeps every position when the publication's last sync failed", async () => {
    await tenantDb(ids.org).trackRecordService.updateMany({ where: { id: ids.service }, data: { lastSyncOk: false, lastSyncMessage: "Airtable could not be reached." } });
    await setTrades([]);
    const result = await syncLivePortfolio(ids.org, ids.portfolio);
    expect(result.ok).toBe(false);
    expect((await positions()).filter((r) => !r.deletedAt)).toHaveLength(3);
  });
});
