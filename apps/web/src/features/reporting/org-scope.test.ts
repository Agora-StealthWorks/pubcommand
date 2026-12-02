import { execSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx } from "@pubcommand/db";
import { filterOptions, parseView, salesBreakdown, salesReport } from "./queries";

/**
 * The Reporting app: an organization reads only sales whose pub code (item code) belongs to a registry publication
 * linked to it (through its publisher, or the publication itself). Everything it creates is its own; CI starts empty.
 */

process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
const stamp = Date.now().toString(36);
const OWN = `OWN${stamp}`.toUpperCase();
const LINKED = `LNK${stamp}`.toUpperCase();
const OTHER = `OTH${stamp}`.toUpperCase();
const DAY = "2020-01-15";
const ids = { plan: "", org: "", publisher: "", otherPublisher: "" };

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  await platformTx(async (tx) => {
    const plan = await tx.plan.create({ data: { key: `scope-${stamp}`, name: "Scope test", seatLimit: 1, monthlyPriceCents: 0 } });
    const org = await tx.organization.create({ data: { name: `Scope ${stamp}`, slug: `scope-${stamp}`, planId: plan.id, seatLimit: 1 } });
    const publisher = await tx.ispyPublisher.create({ data: { name: `Scope publisher ${stamp}`, linkedOrganizationId: org.id } });
    const otherPublisher = await tx.ispyPublisher.create({ data: { name: `Other publisher ${stamp}` } });
    await tx.ispyPublication.create({ data: { publisherId: publisher.id, name: "Own pub", code: OWN } });
    // Linked on its own, under a publisher that is not linked.
    await tx.ispyPublication.create({ data: { publisherId: otherPublisher.id, name: "Linked pub", code: LINKED, linkedOrganizationId: org.id } });
    await tx.ispyPublication.create({ data: { publisherId: otherPublisher.id, name: "Other pub", code: OTHER } });
    const row = (itemCode: string, orders: number) => ({ saleDate: new Date(`${DAY}T00:00:00Z`), itemCode, itemName: itemCode, creativeCode: `CC-${itemCode}`, affiliate: "Aff", vendor: "Ven", orders, revenueCents: BigInt(orders * 1000) });
    await tx.salesRecord.createMany({ data: [row(OWN, 2), row(LINKED, 3), row(OTHER, 50)] });
    Object.assign(ids, { plan: plan.id, org: org.id, publisher: publisher.id, otherPublisher: otherPublisher.id });
  });
});

afterAll(async () => {
  await platformTx(async (tx) => {
    await tx.salesRecord.deleteMany({ where: { itemCode: { in: [OWN, LINKED, OTHER] } } });
    await tx.ispyPublication.deleteMany({ where: { publisherId: { in: [ids.publisher, ids.otherPublisher] } } });
    await tx.ispyPublisher.deleteMany({ where: { id: { in: [ids.publisher, ids.otherPublisher] } } });
    if (ids.org) await tx.organization.delete({ where: { id: ids.org } });
    if (ids.plan) await tx.plan.delete({ where: { id: ids.plan } });
  });
});

describe("an organization's Sales (Reporting app)", () => {
  it("reads only its own publications' sales, in the report, totals, filters and breakdowns", async () => {
    const view = parseView({ from: DAY, to: DAY, group: "pub" });
    view.filters.orgId = ids.org;
    const { rows, totals } = await salesReport(view);
    const codes = rows.map((r) => r.key).filter((k) => [OWN, LINKED, OTHER].includes(k)).sort();
    expect(codes).toEqual([LINKED, OWN].sort());
    expect(totals.orders).toBe(5);
    const options = await filterOptions(view.filters);
    expect(options.item.map((o) => o.value).sort()).toEqual([LINKED, OWN].sort());
    expect(await salesBreakdown(view.filters, "pub", OTHER)).toEqual([]);
    expect((await salesBreakdown(view.filters, "pub", OWN)).map((r) => r.label)).toEqual([`CC-${OWN}`]);
  });

  it("the console (no organization) still reads every row", async () => {
    const view = parseView({ from: DAY, to: DAY, group: "pub" });
    const { rows } = await salesReport(view);
    expect(rows.map((r) => r.key).filter((k) => [OWN, LINKED, OTHER].includes(k)).sort()).toEqual([LINKED, OTHER, OWN].sort());
  });
});
