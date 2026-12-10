import { execSync } from "node:child_process";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Prisma, platformTx } from "@pubcommand/db";
import { parseView, salesBreakdown, salesReport } from "./queries";
import { backfillMailDates, captureDaily, clearHistory, DAILY_SOURCE, HISTORY_SOURCE, startHistoryImport, stepHistoryImport } from "./sync";

/**
 * Reporting → Sales capture. The daily sheet is wiped each morning, so a day that drops off must stay saved; the
 * same day read again replaces itself. These tests empty sales_records and sales_captures (CI uses a throwaway
 * database; locally it clears any reporting data). The sheets are faked (public CSV path, no service account, no network).
 */

process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const HEAD = "Date,Affiliate,Item Code,Item,Creative Code,Channel Type,Channel,Vendor,IRIS Page 1,IRIS Link,Orders,#Sales,Pub Type,Monthly mail date";
let daily = "";
let history: string[] = [];
/** Other history sheets: sheet id → tabs (gid → rows). A sheet with an htmlview lists its tabs; others do not. */
let sheets: Record<string, { htmlview: boolean; tabs: Record<string, { name: string; rows: string[] }> }> = {};
const NOW = new Date("2026-11-29T15:00:00Z");
const fakeFetch = (async (input: RequestInfo | URL) => {
  // Public paths only (no service account): a tab's CSV export (the whole tab; readSheetRows slices it) and the
  // htmlview page that lists the tabs.
  const url = new URL(String(input));
  const id = /\/d\/([^/]+)\//.exec(url.pathname)?.[1] ?? "";
  const sheet = sheets[id];
  if (url.pathname.endsWith("/htmlview")) {
    if (!sheet?.htmlview) return new Response("no", { status: 404 });
    const items = Object.entries(sheet.tabs).map(([gid, t]) => `items.push({name: "${t.name}", pageUrl: "x", gid: "${gid}", initialSheet: false});`);
    return new Response(`<html><script>${items.join("")}</script></html>`, { status: 200 });
  }
  if (url.pathname.endsWith("/gviz/tq") && sheet) {
    // Google's query CSV of a named tab. It guesses one type per column: read together with number rows, the text
    // header comes back blank (which is why the header must be read on its own).
    const tab = Object.values(sheet.tabs).find((t) => t.name === url.searchParams.get("sheet"));
    const [, a, b] = /A(\d+):[A-Z]+(\d+)/.exec(url.searchParams.get("range") ?? "") ?? [];
    const lines = [HEAD, ...(tab?.rows ?? [])].slice(Number(a) - 1, Number(b));
    if (Number(a) === 1 && lines.length > 1) lines[0] = HEAD.replace(/[^,]/g, "");
    return new Response(lines.join("\n"), { status: 200 });
  }
  if (!url.pathname.endsWith("/export")) return new Response("no", { status: 404 });
  if (sheet) {
    const tab = sheet.tabs[url.searchParams.get("gid") ?? Object.keys(sheet.tabs)[0]!];
    return new Response([HEAD, ...(tab?.rows ?? [])].join("\n"), { status: 200 });
  }
  const lines = url.pathname.includes("daily-sheet") ? daily.split("\n") : [HEAD, ...history];
  return new Response(lines.join("\n"), { status: 200 });
}) as typeof fetch;

let saved: { id: string; spreadsheetId: string }[] = [];

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  saved = await platformTx((tx) => tx.reportSource.findMany({ select: { id: true, spreadsheetId: true } }));
});

beforeEach(async () => {
  await platformTx(async (tx) => {
    await tx.salesRecord.deleteMany({});
    await tx.salesCapture.deleteMany({});
    await tx.reportSource.update({ where: { id: DAILY_SOURCE }, data: { spreadsheetId: "daily-sheet", mapping: Prisma.DbNull, headers: [], lastHash: null, enabled: true, status: "IDLE" } });
    await tx.reportSource.update({ where: { id: HISTORY_SOURCE }, data: { spreadsheetId: "history-sheet", sheets: [], tab: "", progress: Prisma.DbNull, headers: [], status: "IDLE", cursor: 0 } });
  });
});

afterAll(async () => {
  await platformTx(async (tx) => {
    await tx.salesRecord.deleteMany({});
    await tx.salesCapture.deleteMany({});
    for (const s of saved) await tx.reportSource.update({ where: { id: s.id }, data: { spreadsheetId: s.spreadsheetId, mapping: Prisma.DbNull, headers: [], lastHash: null, status: "IDLE", cursor: 0, lastError: null } });
  });
});

const line = (date: string, cc: string, page: string, vendor: string, orders: number, sales: string) =>
  `${date},Oxford Group,XAI,McCall Innovation Report,${cc},Email,House file,${vendor},${page},https://iris.example/p/${page.length},${orders},"${sales}",${page === "Upsell" ? "Back-End" : "Front-End"},${page === "Upsell" ? "10/01/2026" : "11/03/2026"}`;

describe("captureDaily", () => {
  it("keeps a day after the sheet moves on, and replaces a day read again", async () => {
    daily = [HEAD, line("11/28/2026", "XAI-1", "Order form A", "In-house", 2, "$200.00"), line("11/28/2026", "XAI-1", "Upsell", "Partner", 1, "$50.00")].join("\n");
    const first = await captureDaily({ fetchImpl: fakeFetch, now: new Date("2026-11-29T11:11:00Z") });
    expect(first).toMatchObject({ status: "SAVED", rows: 2, dates: ["2026-11-28"] });

    // Same sheet again: nothing changes.
    expect((await captureDaily({ fetchImpl: fakeFetch, now: NOW })).status).toBe("SKIPPED");

    // Mid-refresh the sheet is empty: nothing is deleted.
    daily = HEAD;
    expect((await captureDaily({ fetchImpl: fakeFetch, now: NOW })).status).toBe("SKIPPED");

    // Next morning: only Nov 29. Nov 28 stays.
    daily = [HEAD, line("11/29/2026", "XAI-2", "Order form A", "In-house", 4, "$400.00")].join("\n");
    await captureDaily({ fetchImpl: fakeFetch, now: NOW });
    // A correction to Nov 29 replaces it rather than adding to it.
    daily = [HEAD, line("11/29/2026", "XAI-2", "Order form A", "In-house", 5, "$500.00")].join("\n");
    await captureDaily({ fetchImpl: fakeFetch, now: NOW });

    const view = parseView({ from: "2026-11-01", to: "2026-11-30" });
    const report = await salesReport(view);
    expect(report.totals).toMatchObject({ orders: 8, revenueCents: 75000, groups: 2 });
    expect(report.rows.map((r) => [r.key, r.orders, r.revenueCents, r.pub])).toEqual([
      ["XAI-2", 5, 50000, "XAI · McCall Innovation Report"],
      ["XAI-1", 3, 25000, "XAI · McCall Innovation Report"],
    ]);

    const breakdown = await salesBreakdown(view.filters, "creative", "XAI-1");
    expect(breakdown.map((b) => [b.irisPage1, b.vendor, b.orders])).toEqual([
      ["Order form A", "In-house", 2],
      ["Upsell", "Partner", 1],
    ]);
    const byPub = await salesReport({ ...view, group: "pub" });
    expect(byPub.rows).toHaveLength(1);
    expect((await salesBreakdown(view.filters, "pub", "XAI")).map((b) => b.label)).toEqual(["XAI-2", "XAI-1"]);

    // Mail date: a creative code shows its earliest Monthly mail date, and sorts by it.
    expect(report.rows.find((r) => r.key === "XAI-1")!.mailDate).toBe("2026-10-01");
    expect(report.rows.find((r) => r.key === "XAI-2")!.mailDate).toBe("2026-11-03");
    const byMail = await salesReport(parseView({ from: "2026-11-01", to: "2026-11-30", sort: "mail", dir: "asc" }));
    expect(byMail.rows.map((r) => r.key)).toEqual(["XAI-1", "XAI-2"]);
    expect(parseView({ group: "pub", sort: "mail" }).sort).toBe("revenue");

    // Pub Type buttons: "Back-End" in the sheet matches the Back-End button.
    const back = await salesReport(parseView({ from: "2026-11-01", to: "2026-11-30", ptype: "back" }));
    expect(back.totals).toMatchObject({ orders: 1, revenueCents: 5000 });
    const front = await salesReport(parseView({ from: "2026-11-01", to: "2026-11-30", ptype: "front" }));
    expect(front.totals.orders).toBe(7);

    // Group by Affiliate: one row per affiliate; it opens to its pubs.
    const byAffiliate = await salesReport({ ...view, group: "affiliate" });
    expect(byAffiliate.rows.map((r) => [r.key, r.orders])).toEqual([["Oxford Group", 8]]);
    expect((await salesBreakdown(view.filters, "affiliate", "Oxford Group")).map((b) => [b.label, b.orders])).toEqual([["XAI · McCall Innovation Report", 8]]);

    const filtered = await salesReport(parseView({ from: "2026-11-01", to: "2026-11-30", cc: "XAI-1", sort: "aov", dir: "asc" }));
    expect(filtered.totals.orders).toBe(3);
  });

  it("shows a creative code's primary pub (most revenue), not the first alphabetically", async () => {
    // XAI sells $200 over two rows; AAA sells $150 in one row. XAI is the primary pub even though AAA sorts first
    // and has the single biggest row.
    const row = (pub: string, name: string, orders: number, sales: string) =>
      `11/28/2026,Oxford Group,${pub},${name},MIX-1,Email,House file,In-house,Order form A,https://iris.example/p/1,${orders},"${sales}",Front-End,11/03/2026`;
    daily = [HEAD, row("XAI", "McCall Innovation Report", 1, "$100.00"), row("XAI", "McCall Innovation Report", 1, "$100.00"), row("AAA", "Alpha Letter", 5, "$150.00")].join("\n");
    await captureDaily({ fetchImpl: fakeFetch, now: NOW });
    const report = await salesReport(parseView({ from: "2026-11-01", to: "2026-11-30" }));
    expect(report.rows.map((r) => [r.key, r.pub, r.pubs])).toEqual([["MIX-1", "XAI · McCall Innovation Report", 2]]);
    expect((await salesReport(parseView({ from: "2026-11-01", to: "2026-11-30", sort: "pub", dir: "asc" }))).rows).toHaveLength(1);
  });

  it("does not save a sheet it already saved, even after a mapping change resets the last read", async () => {
    daily = [HEAD, line("11/28/2026", "XAI-1", "Order form A", "In-house", 2, "$200.00")].join("\n");
    expect((await captureDaily({ fetchImpl: fakeFetch, now: NOW })).status).toBe("SAVED");
    await platformTx((tx) => tx.reportSource.update({ where: { id: DAILY_SOURCE }, data: { lastHash: null } }));
    expect((await captureDaily({ fetchImpl: fakeFetch, now: NOW })).status).toBe("SKIPPED");

    // A real mapping change reads the same sheet again and replaces its day.
    await platformTx((tx) => tx.reportSource.update({ where: { id: DAILY_SOURCE }, data: { mapping: { vendor: "" } } }));
    expect((await captureDaily({ fetchImpl: fakeFetch, now: NOW })).status).toBe("SAVED");
    const report = await salesReport(parseView({ from: "2026-11-28", to: "2026-11-28", group: "affiliate" }));
    expect(report.totals.orders).toBe(2);
  });

  it("ignores stray rows older than a week so they cannot replace a saved day", async () => {
    daily = [HEAD, line("10/01/2026", "OLD-1", "Order form A", "In-house", 7, "$700.00")].join("\n");
    await captureDaily({ fetchImpl: fakeFetch, now: NOW });
    daily = [HEAD, line("11/28/2026", "NEW-1", "Order form A", "In-house", 1, "$10.00"), line("10/01/2026", "STRAY", "Order form A", "In-house", 1, "$1.00")].join("\n");
    const result = await captureDaily({ fetchImpl: fakeFetch, now: NOW });
    expect(result.dates).toEqual(["2026-11-28"]);
    const report = await salesReport(parseView({ from: "2026-09-01", to: "2026-11-30" }));
    expect(report.rows.map((r) => r.key).sort()).toEqual(["NEW-1"]);
  });

  it("stops with a clear message when required columns are missing", async () => {
    daily = ["Date,Something", "11/28/2026,x"].join("\n");
    const result = await captureDaily({ fetchImpl: fakeFetch, now: NOW });
    expect(result.status).toBe("FAILED");
    expect(result.message).toContain("Creative code");
  });
});

describe("mail date backfill", () => {
  it("fills the mail month from rows saved before it was mapped, in batches", async () => {
    await platformTx(async (tx) => {
      const capture = await tx.salesCapture.create({ data: { sourceId: HISTORY_SOURCE, contentHash: "b", trigger: "import" } });
      await tx.salesRecord.createMany({
        data: [
          { saleDate: new Date("2022-01-10T00:00:00Z"), creativeCode: "BF-1", extra: { "Month(Promo Mail Date)": "Dec 2021" }, captureId: capture.id },
          { saleDate: new Date("2022-01-11T00:00:00Z"), creativeCode: "BF-1", extra: { "Month(Promo Mail Date)": "Nov 2021" }, captureId: capture.id },
          { saleDate: new Date("2022-01-12T00:00:00Z"), creativeCode: "BF-2", extra: { "Month(Promo Mail Date)": "not a month" }, captureId: capture.id },
        ],
      });
    });
    expect(await backfillMailDates({ batch: 1 })).toMatchObject({ updated: 2 });
    const report = await salesReport(parseView({ from: "2022-01-01", to: "2022-01-31" }));
    expect(Object.fromEntries(report.rows.map((r) => [r.key, r.mailDate]))).toEqual({ "BF-1": "2021-11-01", "BF-2": null });
    expect((await backfillMailDates()).updated).toBe(0);
  });
});

describe("history import", () => {
  it("imports in blocks, can run again without double counting, and lets the daily sheet win", async () => {
    daily = [HEAD, line("11/27/2026", "D-1", "Order form A", "In-house", 9, "$900")].join("\n");
    await captureDaily({ fetchImpl: fakeFetch, now: NOW });
    // A blank row in the middle must not end the import.
    history = [line("11/26/2026", "H-1", "Order form A", "In-house", 1, "$10"), ",,,,,,,,,,,", line("11/27/2026", "H-2", "Order form A", "In-house", 1, "$10"), line("11/25/2026", "H-3", "Order form A", "In-house", 2, "$20")];
    for (let run = 0; run < 2; run++) {
      await startHistoryImport(fakeFetch);
      const step = await stepHistoryImport({ fetchImpl: fakeFetch });
      expect(step.status).toBe("OK");
    }
    const report = await salesReport(parseView({ from: "2026-11-01", to: "2026-11-30" }));
    expect(report.rows.map((r) => [r.key, r.orders])).toEqual([
      ["D-1", 9],
      ["H-3", 2],
      ["H-1", 1],
    ]);

    // Clear history: the history rows go, the day saved from the daily sheet stays.
    expect(await clearHistory()).toMatchObject({ rows: 2 });
    const after = await salesReport(parseView({ from: "2026-11-01", to: "2026-11-30" }));
    expect(after.rows.map((r) => [r.key, r.orders])).toEqual([["D-1", 9]]);
    const source = await platformTx((tx) => tx.reportSource.findUniqueOrThrow({ where: { id: HISTORY_SOURCE } }));
    expect(source).toMatchObject({ status: "IDLE", cursor: 0, progress: null });
  });

  it("reads every tab of every sheet listed, and flags tabs whose dates overlap", async () => {
    sheets = {
      // Two tabs, listed from the public page.
      "hist-a": {
        htmlview: true,
        tabs: {
          "0": { name: "2022", rows: [line("01/03/2022", "Y22", "Order form A", "In-house", 1, "$10")] },
          "7": { name: "2023", rows: [line("06/01/2023", "Y23", "Order form A", "In-house", 2, "$20"), line("06/30/2023", "Y23", "Upsell", "In-house", 1, "$5")] },
        },
      },
      // Its tabs cannot be listed: its first tab is read. It repeats June 2023 (an overlap).
      "hist-b": { htmlview: false, tabs: { "0": { name: "Sheet1", rows: [line("06/15/2023", "DUP", "Order form A", "In-house", 4, "$40")] } } },
    };
    await platformTx((tx) => tx.reportSource.update({ where: { id: HISTORY_SOURCE }, data: { spreadsheetId: "hist-a", sheets: ["hist-a", "hist-b"] } }));
    expect(await startHistoryImport(fakeFetch)).toEqual({ sheets: 2, tabs: 3 });
    expect((await stepHistoryImport({ fetchImpl: fakeFetch })).status).toBe("OK");

    const report = await salesReport(parseView({ from: "2022-01-01", to: "2023-12-31" }));
    expect(report.rows.map((r) => [r.key, r.orders]).sort()).toEqual([["DUP", 4], ["Y22", 1], ["Y23", 3]]);
    const source = await platformTx((tx) => tx.reportSource.findUniqueOrThrow({ where: { id: HISTORY_SOURCE } }));
    const progress = source.progress as { tabs: { label: string; saved: number; first: string; last: string; done: boolean }[] };
    expect(progress.tabs.map((t) => [t.label, t.saved, t.first, t.last, t.done])).toEqual([
      ["Sheet 1 · 2022", 1, "2022-01-03", "2022-01-03", true],
      ["Sheet 1 · 2023", 2, "2023-06-01", "2023-06-30", true],
      ["Sheet 2 (first tab only: tabs could not be listed)", 1, "2023-06-15", "2023-06-15", true],
    ]);
    expect(source.status).toBe("OK");
    expect(source.lastError).toContain('"Sheet 1 · 2023" and "Sheet 2 (first tab only: tabs could not be listed)" both have sales from 2023-06-15 to 2023-06-15');
    sheets = {};
  });

  it("reads only the tab typed, with its header read on its own (no service account)", async () => {
    sheets = {
      "hist-g": {
        htmlview: false,
        tabs: {
          "0": { name: "Notes", rows: [] },
          "9": { name: "2024", rows: [line("02/01/2024", "T24", "Order form A", "In-house", 3, "$30")] },
        },
      },
    };
    await platformTx((tx) => tx.reportSource.update({ where: { id: HISTORY_SOURCE }, data: { spreadsheetId: "hist-g", sheets: ["hist-g"], tab: "2024" } }));
    expect(await startHistoryImport(fakeFetch)).toEqual({ sheets: 1, tabs: 1 });
    expect((await stepHistoryImport({ fetchImpl: fakeFetch })).status).toBe("OK");
    const report = await salesReport(parseView({ from: "2024-01-01", to: "2024-12-31" }));
    expect(report.rows.map((r) => [r.key, r.orders])).toEqual([["T24", 3]]);
    sheets = {};
  });

  it("a step left over from an earlier run changes nothing after a restart", async () => {
    sheets = { "hist-r": { htmlview: false, tabs: { "0": { name: "Sheet1", rows: [line("03/01/2024", "R1", "Order form A", "In-house", 1, "$10")] } } } };
    await platformTx((tx) => tx.reportSource.update({ where: { id: HISTORY_SOURCE }, data: { spreadsheetId: "hist-r", sheets: ["hist-r"], tab: "" } }));
    await startHistoryImport(fakeFetch);
    const first = await platformTx((tx) => tx.reportSource.findUniqueOrThrow({ where: { id: HISTORY_SOURCE } }));
    await startHistoryImport(fakeFetch);
    const second = await platformTx((tx) => tx.reportSource.findUniqueOrThrow({ where: { id: HISTORY_SOURCE } }));
    expect((first.progress as { runId: string }).runId).not.toBe((second.progress as { runId: string }).runId);
    // The new run imports the sheet once.
    expect((await stepHistoryImport({ fetchImpl: fakeFetch })).status).toBe("OK");
    const report = await salesReport(parseView({ from: "2024-03-01", to: "2024-03-01" }));
    expect(report.totals.orders).toBe(1);
    sheets = {};
  });
});
