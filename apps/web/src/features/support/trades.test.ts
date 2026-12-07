import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawPrisma, tenantDb } from "@pubcommand/db";
import { lookupTrades } from "./trades";

process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

/** lookup_trades reads the official publication records: tracked, active publications, closed trades, the record's return. */
describe("Support lookup_trades (database)", () => {
  const db = rawPrisma();
  const suffix = randomBytes(4).toString("hex");
  const ids = { plan: "", org: "", brand: "" };
  const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const plan = await db.plan.create({ data: { key: `sutr-${suffix}`, name: "Support trades test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `SuTr ${suffix}`, slug: `sutr-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Brand", slug: `b-${suffix}`, niche: "finance" } });
    Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id });
    const pub = (code: string, name: string, active = true) => db.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code, slug: `${code.toLowerCase()}-${suffix}`, name, active } });
    const [war, off, gone] = await Promise.all([pub("WAR", "The War Room"), pub("OFF", "Not Tracked"), pub("OLD", "Retired", false)]);
    const service = (publicationId: string, source: string) => db.trackRecordService.create({ data: { organizationId: org.id, brandId: brand.id, publicationId, source } });
    const [sWar, sOff, sOld] = await Promise.all([service(war.id, "AIRTABLE"), service(off.id, "NONE"), service(gone.id, "AIRTABLE")]);
    const trade = (serviceId: string, key: string, symbol: string, underlying: string, status: string, ret: number | null) => ({
      organizationId: org.id,
      brandId: brand.id,
      serviceId,
      sourceKey: key,
      name: symbol,
      symbol,
      underlying,
      status,
      openDate: day("2026-10-01"),
      closeDate: status === "CLOSED" ? day("2026-10-20") : null,
      entryPrice: 10,
      exitPrice: status === "CLOSED" ? 12 : null,
      returnPct: ret,
    });
    await db.trackRecordTrade.createMany({
      data: [
        trade(sWar.id, "1", "ABC", "ABC", "CLOSED", 0.315),
        trade(sWar.id, "2", "O:ABC261120C00050000", "ABC", "CLOSED", -0.4),
        trade(sWar.id, "3", "ABC", "ABC", "OPEN", null),
        trade(sOff.id, "4", "ABC", "ABC", "CLOSED", 0.1),
        trade(sOld.id, "5", "ABC", "ABC", "CLOSED", 0.2),
      ],
    });
  });

  afterAll(async () => {
    await db.organization.deleteMany({ where: { id: ids.org } });
    await db.plan.deleteMany({ where: { id: ids.plan } });
  });

  it("returns closed trades of active tracked publications with the record's return, options by underlying", async () => {
    const result = await lookupTrades(ids.org, ids.brand, { ticker: "abc" });
    if (!result.ok) throw new Error(result.message);
    expect(result.trades.map((t) => `${t.ticker} ${t.publication} ${t.result}`).sort()).toEqual(["ABC The War Room +31.5%", "O:ABC261120C00050000 The War Room -40.0%"]);
  });

  it("matches a publication by pub code", async () => {
    const result = await lookupTrades(ids.org, ids.brand, { publication: "war" });
    expect(result.ok && result.trades).toHaveLength(2);
    const none = await lookupTrades(ids.org, ids.brand, { publication: "OLD" });
    expect(none.ok && none.trades).toHaveLength(0);
  });

  it("uses the brand's lookup settings", async () => {
    const db = tenantDb(ids.org);
    await db.supportSettings.create({ data: { organizationId: ids.org, brandId: ids.brand, tradesRecentDays: 0, tradesMaxResults: 1, tradesAllowRanking: true } });
    const unfiltered = await lookupTrades(ids.org, ids.brand, {});
    expect(unfiltered.ok).toBe(false);
    const best = await lookupTrades(ids.org, ids.brand, { publication: "war", order: "best" });
    if (!best.ok) throw new Error(best.message);
    expect(best.trades.map((t) => t.result)).toEqual(["+31.5%"]);
    const worst = await lookupTrades(ids.org, ids.brand, { publication: "war", order: "worst" });
    expect(worst.ok && worst.trades.map((t) => t.result)).toEqual(["-40.0%"]);
  });
});
