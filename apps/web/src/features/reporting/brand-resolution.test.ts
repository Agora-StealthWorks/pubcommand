import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx } from "@pubcommand/db";
import { parseView, salesReport } from "./queries";

/**
 * Reporting → Sales, grouped by Affiliate, reads the seller from the universal record (Console → Publications): the
 * sheet's text (without "AF: ") matched to a publisher's, else a brand's, name or alias, shown as that record's name
 * with the prefix kept; else the text as written. Never by the product's pub code.
 * Against the local database; rows on a day no other test uses.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex").toUpperCase();
const DAY = "1971-03-04";
const ids: Record<string, string> = {};

describe("Reporting's affiliate comes from the Publications registry", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    await platformTx(async (tx) => {
      ids.publisher = (await tx.ispyPublisher.create({ data: { name: `Paradigm House ${suffix}`, type: "COMPETITOR" } })).id;
      ids.brand = (await tx.ispyBrand.create({ data: { publisherId: ids.publisher, name: `Paradigm ${suffix}`, aliases: [`Founders ${suffix}`] } })).id;
      ids.publisher2 = (await tx.ispyPublisher.create({ data: { name: `Oxford Test ${suffix}`, aliases: [`OFG ${suffix}`], type: "COMPETITOR" } })).id;
      // Agora Health-style: a Health group with a child publisher, and a Health publisher reached through its brand.
      ids.healthGroup = (await tx.ispyPublisher.create({ data: { name: `Health Group ${suffix}`, type: "GROUP", feed: "HEALTH" } })).id;
      // Two levels down: Health group → sub-group → publisher.
      ids.healthSub = (await tx.ispyPublisher.create({ data: { name: `Health Sub ${suffix}`, type: "GROUP", parentId: ids.healthGroup } })).id;
      ids.healthChild = (await tx.ispyPublisher.create({ data: { name: `Vitality ${suffix}`, type: "COMPETITOR", parentId: ids.healthSub } })).id;
      ids.healthPub = (await tx.ispyPublisher.create({ data: { name: `Wellness House ${suffix}`, type: "COMPETITOR", feed: "HEALTH" } })).id;
      ids.healthBrand = (await tx.ispyBrand.create({ data: { publisherId: ids.healthPub, name: `Daily Health ${suffix}` } })).id;
      // Agora-style: a group in both niches. Each member keeps its own feed (nothing is passed down).
      ids.mixedGroup = (await tx.ispyPublisher.create({ data: { name: `Mixed Group ${suffix}`, type: "GROUP", feed: "FINPUB", feeds: ["FINPUB", "HEALTH"] } })).id;
      ids.mixedHealth = (await tx.ispyPublisher.create({ data: { name: `Movie House ${suffix}`, type: "COMPETITOR", feed: "HEALTH", parentId: ids.mixedGroup } })).id;
      ids.mixedFin = (await tx.ispyPublisher.create({ data: { name: `Money House ${suffix}`, type: "COMPETITOR", feed: "FINPUB", parentId: ids.mixedGroup } })).id;
      ids.pub = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, brandId: ids.brand, name: `Letter ${suffix}`, code: `Q${suffix.slice(0, 5)}` } })).id;
      await tx.salesRecord.createMany({
        data: [
          // The old brand name (now an alias of Paradigm), whatever the product's code.
          { saleDate: new Date(DAY), affiliate: `Founders ${suffix}`, itemCode: `Q${suffix.slice(0, 5)}`, orders: 1, revenueCents: 100n },
          { saleDate: new Date(DAY), affiliate: ` founders ${suffix.toLowerCase()} `, itemCode: "ZZNOPE", orders: 2, revenueCents: 200n },
          // A publisher alias as an affiliate sale: the prefix stays.
          { saleDate: new Date(DAY), affiliate: `AF: OFG ${suffix}`, itemCode: `Q${suffix.slice(0, 5)}`, orders: 8, revenueCents: 800n },
          // Neither: the sheet's text as written.
          { saleDate: new Date(DAY), affiliate: `Somebody ${suffix}`, itemCode: "ZZNOPE", orders: 4, revenueCents: 400n },
          // Health: a child of a Health group, and a Health publisher's brand sold as an affiliate.
          { saleDate: new Date(DAY), affiliate: `Vitality ${suffix}`, itemCode: "ZZHLT", orders: 16, revenueCents: 1600n },
          { saleDate: new Date(DAY), affiliate: `AF: Daily Health ${suffix}`, itemCode: "ZZHLT", orders: 32, revenueCents: 3200n },
          { saleDate: new Date(DAY), affiliate: `Movie House ${suffix}`, itemCode: "ZZHLT", orders: 64, revenueCents: 6400n },
          { saleDate: new Date(DAY), affiliate: `Money House ${suffix}`, itemCode: "ZZFIN", orders: 128, revenueCents: 12800n },
        ],
      });
    });
  });

  afterAll(async () => {
    await platformTx(async (tx) => {
      await tx.salesRecord.deleteMany({ where: { saleDate: new Date(DAY) } });
      await tx.ispyPublication.deleteMany({ where: { id: ids.pub } });
      await tx.ispyBrand.deleteMany({ where: { id: { in: [ids.brand, ids.healthBrand] } } });
      await tx.ispyPublisher.deleteMany({ where: { id: { in: [ids.publisher, ids.publisher2, ids.healthChild, ids.healthPub, ids.mixedHealth, ids.mixedFin] } } });
      await tx.ispyPublisher.deleteMany({ where: { id: ids.healthSub } });
      await tx.ispyPublisher.deleteMany({ where: { id: { in: [ids.healthGroup, ids.mixedGroup] } } });
    });
  });

  it("groups by the publisher or brand the text names, then the sheet's text", async () => {
    const view = parseView({ from: DAY, to: DAY, group: "affiliate" });
    const { rows } = await salesReport(view);
    const byKey = Object.fromEntries(rows.map((r) => [r.key, r.orders]));
    expect(byKey).toEqual({ [`Paradigm ${suffix}`]: 3, [`Somebody ${suffix}`]: 4, [`AF: Oxford Test ${suffix}`]: 8, [`Vitality ${suffix}`]: 16, [`AF: Daily Health ${suffix}`]: 32, [`Movie House ${suffix}`]: 64, [`Money House ${suffix}`]: 128 });
  });

  it("splits Financial and Health by the publisher's feed (unmatched rows are Financial)", async () => {
    const health = await salesReport(parseView({ from: DAY, to: DAY, group: "affiliate", mkt: "health" }));
    expect(health.totals.orders).toBe(112);
    const financial = await salesReport(parseView({ from: DAY, to: DAY, group: "affiliate" }, new Date(), "financial"));
    expect(financial.totals.orders).toBe(143);
    const all = await salesReport(parseView({ from: DAY, to: DAY, group: "affiliate", mkt: "all" }, new Date(), "health"));
    expect(all.totals.orders).toBe(255);
  });

  it("filters by the registry brand", async () => {
    const view = parseView({ from: DAY, to: DAY, group: "affiliate", aff: `Paradigm ${suffix}` });
    const { totals } = await salesReport(view);
    expect(totals.orders).toBe(3);
  });
});
