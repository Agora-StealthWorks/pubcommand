import { describe, expect, it } from "vitest";
import { cleanMapping, effectiveMapping, guessMapping, missingRequired, normalizeSheet, nyDate, parseCount, parseMoneyCents, parseSaleDate } from "./fields";
import { aovCents, formatUsd, pubLabel } from "./format";
import { parseView, viewParams } from "./queries";

const HEADERS = ["Date", "Affiliate", "Item Code", "Item", "Creative Code", "Channel Type", "Channel", "Vendor", "Channel Category", "IRIS Page 1", "IRIS Link", "Orders", "#Sales", "Notes"];

describe("guessMapping", () => {
  it("matches the sheet's headers by name, whatever their order", () => {
    const mapping = guessMapping([...HEADERS].reverse());
    expect(mapping).toMatchObject({
      saleDate: "Date",
      affiliate: "Affiliate",
      itemCode: "Item Code",
      itemName: "Item",
      creativeCode: "Creative Code",
      channelType: "Channel Type",
      channel: "Channel",
      vendor: "Vendor",
      channelCategory: "Channel Category",
      irisPage1: "IRIS Page 1",
      irisLink: "IRIS Link",
      orders: "Orders",
      revenue: "#Sales",
    });
    expect(missingRequired(mapping)).toEqual([]);
    expect(guessMapping(["Orders (#)"]).orders).toBe("Orders (#)");
  });

  it("effectiveMapping fills gaps by name but keeps fields set to (not in sheet)", () => {
    expect(effectiveMapping({ orders: "Orders" }, ["Orders", "#Sales", "Vendor"])).toEqual({ orders: "Orders", revenue: "#Sales", vendor: "Vendor" });
    expect(effectiveMapping({ orders: "Orders", vendor: "" }, ["Orders", "#Sales", "Vendor"])).toEqual({ orders: "Orders", revenue: "#Sales" });
  });

  it("cleanMapping drops headers the sheet no longer has", () => {
    expect(cleanMapping({ orders: "Orders", revenue: "Gone", bogus: "Date" }, ["Orders", "Date"])).toEqual({ orders: "Orders" });
  });
});

describe("parsing cells", () => {
  it("reads money as USD cents", () => {
    expect(parseMoneyCents("$1,234.50")).toBe(123450);
    expect(parseMoneyCents(99.995)).toBe(10000);
    expect(parseMoneyCents("(12.00)")).toBe(-1200);
    expect(parseMoneyCents("-$5")).toBe(-500);
    expect(parseMoneyCents("$-5.00")).toBe(-500);
    expect(parseMoneyCents("")).toBe(0);
    expect(parseMoneyCents("abc")).toBeNull();
  });
  it("reads counts", () => {
    expect(parseCount("1,204")).toBe(1204);
    expect(parseCount(3)).toBe(3);
    expect(parseCount("x")).toBeNull();
  });
  it("reads dates in every shape the sheet may use", () => {
    expect(parseSaleDate(46354)).toBe("2026-11-28");
    expect(parseSaleDate("2026-11-28")).toBe("2026-11-28");
    expect(parseSaleDate("11/28/2026")).toBe("2026-11-28");
    expect(parseSaleDate("11/28/26")).toBe("2026-11-28");
    expect(parseSaleDate("Nov 28, 2026")).toBe("2026-11-28");
    expect(parseSaleDate("2/30/2026")).toBeNull();
    expect(parseSaleDate("1")).toBeNull();
    expect(parseSaleDate("")).toBeNull();
  });
  it("nyDate uses New York time", () => {
    expect(nyDate(new Date("2026-11-29T03:00:00Z"))).toBe("2026-11-28");
    expect(nyDate(new Date("2026-11-29T15:00:00Z"), -1)).toBe("2026-11-28");
  });
});

describe("normalizeSheet", () => {
  const mapping = guessMapping(HEADERS);
  const headers = HEADERS;
  const row = (date: unknown, cc: string, orders: unknown, sales: unknown) => [date, "Oxford Group", "XAI", "McCall Innovation Report", cc, "Email", "House file", "In-house", "Front-end", "Order form A", "https://iris.example/p/1", orders, sales, "note"];

  it("turns rows into sales, skipping blanks and totals and keeping unmapped columns", () => {
    const result = normalizeSheet([headers, row("11/28/2026", "XAI-1", 3, "$300.00"), [], ["", "", "", "", "Total", "", "", "", "", "", "", 3, "$300", ""], row("bad", "XAI-2", 1, 10)], mapping, null);
    expect(result.rows).toHaveLength(1);
    expect(result.rejected).toBe(1);
    expect(result.rows[0]).toMatchObject({ saleDate: "2026-11-28", creativeCode: "XAI-1", orders: 3, revenueCents: 30000, currency: "USD", extra: { Notes: "note" } });
  });

  it("uses the fallback date when the sheet has no date column", () => {
    const { saleDate: _drop, ...noDate } = mapping;
    const result = normalizeSheet([headers, row("", "XAI-1", 2, 50)], noDate, "2026-11-28");
    expect(result.rows[0]!.saleDate).toBe("2026-11-28");
  });
});

describe("display", () => {
  it("formats pubs, money and AOV", () => {
    expect(pubLabel("XAI", "McCall Innovation Report")).toBe("XAI · McCall Innovation Report");
    expect(pubLabel("XAI", "XAI - McCall Innovation Report")).toBe("XAI - McCall Innovation Report");
    expect(formatUsd(123450)).toBe("$1,234.50");
    expect(aovCents(1000, 0)).toBeNull();
    expect(aovCents(1000, 3)).toBe(333);
  });
});

describe("parseView", () => {
  it("defaults to yesterday, all pub types, by creative code, revenue high to low", () => {
    const view = parseView({}, new Date("2026-11-29T15:00:00Z"));
    expect(view).toMatchObject({ group: "creative", sort: "revenue", dir: "desc", page: 1, filters: { from: "2026-11-28", to: "2026-11-28", ptype: "all", aff: [] } });
    expect(parseView({ ptype: "nope", group: "nope" })).toMatchObject({ group: "creative", filters: { ptype: "all" } });
    expect(parseView({ group: "affiliate", sort: "pub" })).toMatchObject({ group: "affiliate", sort: "key" });
  });
  it("ignores unknown sorts and keeps repeated filter values through the URL", () => {
    const view = parseView({ sort: "drop table", cc: ["A", "B"], group: "pub", from: "2026-11-30", to: "2026-11-01" });
    expect(view.sort).toBe("revenue");
    expect(view.filters).toMatchObject({ from: "2026-11-01", to: "2026-11-30", cc: ["A", "B"] });
    expect(viewParams(view).getAll("cc")).toEqual(["A", "B"]);
    expect(viewParams(view).get("group")).toBe("pub");
  });
});
