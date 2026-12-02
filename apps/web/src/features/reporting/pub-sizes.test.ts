import { execSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx } from "@pubcommand/db";
import { capturePubSizes, parseSizeSheet, pubSizeReport } from "./pub-sizes";

/** Publication size: daily list sizes by pub code, named from the Publications registry. Empties pub_size_snapshots (CI's database is throwaway). */

process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
const HEAD = "Item/ List,Item Code,Publication Type,Publisher,Owning Org,Active Unique Customers";
let csv = "";
const fakeFetch = (async (input: RequestInfo | URL) => (String(input).includes("/export") ? new Response(csv, { status: 200 }) : new Response("no", { status: 404 }))) as typeof fetch;
let saved: { spreadsheetId: string } | null = null;
let publisherId = "";

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  saved = await platformTx((tx) => tx.reportSource.findUnique({ where: { id: "pub_sizes" }, select: { spreadsheetId: true } }));
  await platformTx(async (tx) => {
    await tx.pubSizeSnapshot.deleteMany({});
    await tx.reportSource.update({ where: { id: "pub_sizes" }, data: { spreadsheetId: "pub-size-sheet", enabled: true } });
    const publisher = await tx.ispyPublisher.create({ data: { name: `Size Test Publisher ${Date.now()}` } });
    publisherId = publisher.id;
    await tx.ispyPublication.create({ data: { publisherId, name: "Registry Name for XQ1", code: "XQ1", funnel: "front_end" } });
  });
});

afterAll(async () => {
  await platformTx(async (tx) => {
    await tx.pubSizeSnapshot.deleteMany({});
    await tx.ispyPublication.deleteMany({ where: { publisherId } });
    await tx.ispyPublisher.deleteMany({ where: { id: publisherId } });
    await tx.reportSource.update({ where: { id: "pub_sizes" }, data: { spreadsheetId: saved?.spreadsheetId ?? "" } });
  });
});

describe("publication size", () => {
  it("reads the sheet by header name", () => {
    const { rows, missing } = parseSizeSheet([HEAD.split(","), ["XQ1 - Sheet Name", "xq1", "FRONTEND", "Pub", "300 - Org", "1,200"], ["", "", "", "", "", ""]]);
    expect(missing).toEqual([]);
    expect(rows).toEqual([{ code: "XQ1", size: 1200, sheet: { name: "XQ1 - Sheet Name", type: "FRONTEND", publisher: "Pub", owner: "300 - Org" } }]);
    expect(parseSizeSheet([["Name"], ["x"]]).missing).toEqual(["Item Code", "Active Unique Customers"]);
  });

  it("saves one row per code per day and works out growth, named from the registry", async () => {
    csv = [HEAD, "XQ1 - Sheet Name,XQ1,FRONTEND,Pub,300 - Org,1000", "ZZ9 - Not In Registry,ZZ9,BACKEND,Pub,300 - Org,50"].join("\n");
    await capturePubSizes({ fetchImpl: fakeFetch, now: new Date("2026-11-01T15:00:00Z") });
    csv = [HEAD, "XQ1 - Sheet Name,XQ1,FRONTEND,Pub,300 - Org,1100", "ZZ9 - Not In Registry,ZZ9,BACKEND,Pub,300 - Org,40"].join("\n");
    await capturePubSizes({ fetchImpl: fakeFetch, now: new Date("2026-11-30T15:00:00Z") });
    // Early on Dec 1 the sheet has not been refreshed yet: it still shows Nov 30's sizes, which are not saved again as Dec 1.
    expect(await capturePubSizes({ fetchImpl: fakeFetch, now: new Date("2026-12-01T06:00:00Z") })).toMatchObject({ status: "SKIPPED", rows: 0 });
    expect((await pubSizeReport()).date).toBe("2026-11-30");
    // The morning refresh: Dec 1 is saved.
    csv = [HEAD, "XQ1 - Sheet Name,XQ1,FRONTEND,Pub,300 - Org,1200", "ZZ9 - Not In Registry,ZZ9,BACKEND,Pub,300 - Org,40"].join("\n");
    expect((await capturePubSizes({ fetchImpl: fakeFetch, now: new Date("2026-12-01T15:00:00Z") })).rows).toBe(2);
    // The same sheet read again later that day changes nothing; a correction the same day replaces the day.
    expect((await capturePubSizes({ fetchImpl: fakeFetch, now: new Date("2026-12-01T17:00:00Z") })).status).toBe("SKIPPED");
    csv = [HEAD, "XQ1 - Sheet Name,XQ1,FRONTEND,Pub,300 - Org,1210", "ZZ9 - Not In Registry,ZZ9,BACKEND,Pub,300 - Org,40"].join("\n");
    expect((await capturePubSizes({ fetchImpl: fakeFetch, now: new Date("2026-12-01T20:00:00Z") })).rows).toBe(2);
    const { date, rows } = await pubSizeReport();
    expect(date).toBe("2026-12-01");
    const xq1 = rows.find((r) => r.code === "XQ1")!;
    expect(xq1.publication).toMatchObject({ name: "Registry Name for XQ1", funnel: "front_end" });
    expect(xq1.size).toBe(1210);
    expect(xq1.growth.d1).toEqual({ change: 110, pct: 10 });
    expect(xq1.growth.d30).toEqual({ change: 210, pct: 21 });
    expect(xq1.growth.d365).toBeNull();
    expect(rows.find((r) => r.code === "ZZ9")!.publication).toBeNull();
  });
});

describe("Pub Size once a day", () => {
  it("the morning job's retries stop once today is saved; Read now still reads", async () => {
    // Dec 1 is saved above; a retry that day does nothing, even with a changed sheet.
    csv = [HEAD, "XQ1 - Sheet Name,XQ1,FRONTEND,Pub,300 - Org,1300", "ZZ9 - Not In Registry,ZZ9,BACKEND,Pub,300 - Org,40"].join("\n");
    expect(await capturePubSizes({ fetchImpl: fakeFetch, now: new Date("2026-12-01T14:30:00Z"), oncePerDay: true })).toMatchObject({ status: "SKIPPED", rows: 0 });
    expect((await pubSizeReport()).rows.find((r) => r.code === "XQ1")!.size).toBe(1210);
  });
});

describe("Pub Size \"Org only\" (Reporting app)", () => {
  it("shows only the codes of registry publications linked to the organization", async () => {
    // Its own organization: CI's database starts empty.
    const stamp = Date.now().toString(36);
    const org = await platformTx(async (tx) => {
      const plan = await tx.plan.create({ data: { key: `size-scope-${stamp}`, name: "Size scope test", seatLimit: 1, monthlyPriceCents: 0 } });
      return tx.organization.create({ data: { name: `Size scope ${stamp}`, slug: `size-scope-${stamp}`, planId: plan.id, seatLimit: 1 } });
    });
    await platformTx((tx) => tx.ispyPublisher.update({ where: { id: publisherId }, data: { linkedOrganizationId: org.id } }));
    try {
      expect((await pubSizeReport({ orgId: org.id })).rows.map((r) => r.code)).toEqual(["XQ1"]);
      expect((await pubSizeReport({ orgId: "00000000-0000-4000-8000-000000000000" })).rows).toEqual([]);
      expect((await pubSizeReport()).rows.map((r) => r.code).sort()).toEqual(["XQ1", "ZZ9"]);
    } finally {
      await platformTx(async (tx) => {
        await tx.ispyPublisher.update({ where: { id: publisherId }, data: { linkedOrganizationId: null } });
        await tx.organization.delete({ where: { id: org.id } });
        await tx.plan.delete({ where: { id: org.planId } });
      });
    }
  });
});

describe("list size on the wiki", () => {
  it("reads the size by the registry code linked to a Publication Setup record, else the record's own code", async () => {
    const { pubSizeForSetupRecord } = await import("./pub-sizes");
    expect(await pubSizeForSetupRecord("00000000-0000-4000-8000-000000000000", "xq1")).toMatchObject({ size: 1210, code: "XQ1", date: "2026-12-01" });
    expect(await pubSizeForSetupRecord("00000000-0000-4000-8000-000000000000", null)).toBeNull();
  });
});
