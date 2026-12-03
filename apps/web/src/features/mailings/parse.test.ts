import { describe, expect, it } from "vitest";
import { normalizeCode } from "../../../../../modules/promo-studio/performance";
import { buildRegistryIndex } from "../promo-model/registry-core";
import { pairSends, subjectSimilarity, type EmailRef, type SendRef } from "./ispy-match";
import { linkSend, resolveList, type ListIndex } from "./link";
import { displaySubject, mailingTotals, parseMailingSheet, parseRatio, splitCodeName, subjectKey } from "./parse";

/** Reporting → Mailings: the sheet → sends and offer lines, registry links and iSpy pairing (no database). */

const HEAD = [
  "Day(Mail Date)", "Mailing Subject", "Mailing e-List", "Mailing Campaign Type", "Affiliate", "Offer Code", "Affiliate (Item)", "Mailing e-List Type",
  "Clicked % (Delivered)", "Total Gross Revenue", "Mailed", "Opened %", "Clicked % (Clicks/Opens)", "Rev / Click", "Gross Revenue / M Mailed", "Total Opened", "Total Clicked (Link)",
];
const row = (date: string, subject: string, elist: string, offer: string, item: string, revenue: string, mailed: string, opens: string, linkClicks: string, affiliate = "Oxford Financial Group") =>
  [date, subject, elist, "eLetter Issue", affiliate, offer, item, "FREE", "0.027987", revenue, mailed, "0.378161", "0.074009", "$0.00", "$0.00", opens, linkClicks];

describe("parsing the mailing sheet", () => {
  it("groups offer rows into one send, counting Mailed and opens once and revenue per offer", () => {
    const values = [
      HEAD,
      row("12/02/2026", "Remembering Warren Buffett", "LIBWEALT - Liberty Through Wealth", "GSISHADOW25 - GSI Shadow Reserve 2025", "", "0", "54858", "20592", "50"),
      row("12/02/2026", "Remembering Warren Buffett", "LIBWEALT - Liberty Through Wealth", "ILV-120PB6301 - ILV Front End $49/$79 Offers + Travel Book", "International Living", "56", "54858", "20592", "120"),
      row("12/02/2026", "Remembering Warren Buffett", "LIBWEALT - Liberty Through Wealth", "OXF SORT - Sort 129/99/59 + LT + OMT Armor 1y/2y + SKO List", "Oxford Financial Group", "$99.00", "54858", "20592", "26"),
      row("12/1/2026", "FINAL REQUEST: {{#and firstName}}{{capitalizeFirst firstName}}{{else}}{{email}}{{/and}}, continuing your subscr...", "DR - Daily Reckoning", "AWB BF 2026 - AWB | Black Friday 2026", "AF: Paradigm Press", "6480", "70964", "18926", "47685", "AF: Paradigm Press"),
      ["", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""],
    ];
    const result = parseMailingSheet(values);
    expect(result.missing).toEqual([]);
    expect(result.rows).toBe(4);
    expect(result.dates).toEqual(["2026-12-01", "2026-12-02"]);
    expect(result.sends).toHaveLength(2);
    const lib = result.sends.find((s) => s.listCode === "LIBWEALT")!;
    expect(lib).toMatchObject({ mailDate: "2026-12-02", listName: "Liberty Through Wealth", mailed: 54858, opens: 20592, clicks: Math.round(0.027987 * 54858), revenueCents: 15500, listType: "FREE" });
    expect(lib.offers.map((o) => [o.offerCode, o.codeKey, o.revenueCents, o.linkClicks])).toEqual([
      ["GSISHADOW25", "GSISHADOW25", 0, 50],
      ["ILV-120PB6301", "ILV120PB6301", 5600, 120],
      ["OXF SORT", "OXFSORT", 9900, 26],
    ]);
    const dr = result.sends.find((s) => s.listCode === "DR")!;
    expect(dr.subjectKey).toBe("final request continuing your subscr");
    expect(dr.offers[0]!.itemAffiliateRaw).toBe("AF: Paradigm Press");
  });

  it("keeps the same subject sent twice to a list in one day as two sends", () => {
    const values = [HEAD, row("11/05/2026", "Hello", "SKODED - SKO Dedicated", "A - a", "", "1", "100", "10", "1"), row("11/05/2026", "Hello", "SKODED - SKO Dedicated", "A - a", "", "2", "200", "20", "1")];
    expect(parseMailingSheet(values).sends).toHaveLength(2);
  });

  it("names missing columns and reads ratios, codes and subjects", () => {
    expect(parseMailingSheet([["Subject"], ["x"]]).missing).toEqual(["Day(Mail Date)", "Mailing e-List", "Mailed"]);
    expect(parseRatio("27%")).toBeCloseTo(0.27);
    expect(parseRatio("0.27")).toBe(0.27);
    expect(parseRatio("")).toBeNull();
    expect(splitCodeName("AWB BF 2026 - AWB | Black Friday 2026")).toEqual({ code: "AWB BF 2026", name: "AWB | Black Friday 2026" });
    expect(splitCodeName("5MIN")).toEqual({ code: "5MIN", name: "" });
    expect(subjectKey("📅 ZOOM INVITE: Watch this recorded meeting ASAP")).toBe("zoom invite watch this recorded meeting asap");
    expect(normalizeCode("XAI CHESS")).toBe("XAICHESS");
  });

  it("works out weighted totals, never averaging percents", () => {
    const t = mailingTotals([
      { mailed: 1000, opens: 500, clicks: 50, revenueCents: 10_000 },
      { mailed: 9000, opens: 900, clicks: 90, revenueCents: 0n },
    ]);
    expect(t).toMatchObject({ sends: 2, mailed: 10_000, opens: 1400, clicks: 140, revenueCents: 10_000, revenuePerThousandCents: 1000 });
    expect(t.openRate).toBeCloseTo(0.14);
    expect(t.clickToOpen).toBeCloseTo(0.1);
  });
});

describe("linking to the Publications registry", () => {
  const registry = buildRegistryIndex({
    publishers: [
      { id: "ox", name: "Oxford Financial Group", aliases: [], type: "INTERNAL", domains: [], linkedOrganizationId: null, hideFromOtherOrgs: false },
      { id: "pp", name: "Paradigm Press", aliases: [], type: "AFFILIATE", domains: [], linkedOrganizationId: null, hideFromOtherOrgs: false },
    ],
    publications: [
      { id: "sko", publisherId: "ox", name: "The Skousen Report", aliases: [], code: "SKO", funnel: "front_end", guruIds: [], editorIds: [] },
      { id: "wr", publisherId: "ox", name: "Wealthy Retirement", aliases: [], code: "WR", funnel: "front_end", guruIds: [], editorIds: [] },
    ],
    gurus: [],
  });
  const lists: ListIndex = {
    lists: [
      { id: "l-wr", publisherId: "ox", publicationId: "wr", name: "Wealthy Retirement", synonyms: [], editorialPubCode: "WR", dedicatedPubCode: null },
      { id: "l-dr", publisherId: "pp", publicationId: null, name: "The Daily Reckoning", synonyms: ["DR"], editorialPubCode: null, dedicatedPubCode: null },
    ],
    publications: [
      { id: "sko", publisherId: "ox", code: "SKO" },
      { id: "wr", publisherId: "ox", code: "WR" },
    ],
  };

  it("links the sender, then the list by code, name or synonym, then the pub code (with DED removed)", () => {
    expect(linkSend(registry, lists, { affiliateRaw: "Oxford Financial Group", listCode: "WEALTHRE", listName: "Wealthy Retirement" })).toEqual({ publisherId: "ox", listId: "l-wr", publicationId: "wr", linkStatus: "linked" });
    expect(linkSend(registry, lists, { affiliateRaw: "AF: Paradigm Press", listCode: "DR", listName: "Daily Reckoning" })).toMatchObject({ publisherId: "pp", listId: "l-dr", linkStatus: "linked" });
    expect(linkSend(registry, lists, { affiliateRaw: "Oxford Financial Group", listCode: "SKODED", listName: "SKO Dedicated" })).toEqual({ publisherId: "ox", listId: null, publicationId: "sko", linkStatus: "linked" });
    expect(resolveList(lists, "OCSPECOP", "OXF_OCSPECOP", "ox").status).toBe("unmatched");
    expect(linkSend(registry, lists, { affiliateRaw: "MAHA Movie", listCode: "MAHUCDED", listName: "MAHA Uncensored Dedicated" })).toMatchObject({ publisherId: null, linkStatus: "unmatched" });
  });
});

describe("pairing sends with iSpy emails", () => {
  const send: SendRef = { id: "s1", mailDate: "2026-11-30", subjectKey: subjectKey("4 stocks to buy immediately – Details inside"), listId: "l1", publicationId: "p1", publisherId: "ox" };
  const other: SendRef = { id: "s2", mailDate: "2026-11-30", subjectKey: subjectKey("Remembering Warren Buffett"), listId: null, publicationId: "p1", publisherId: "ox" };
  const email = (id: string, subject: string, extra: Partial<EmailRef> = {}): EmailRef => ({ id, day: "2026-11-30", subject, listId: null, publicationId: null, publisherId: "ox", ...extra });

  it("scores subjects by word overlap, ignoring merge tags and a cut-off ending", () => {
    expect(subjectSimilarity("a b c", "a b c")).toBe(1);
    expect(subjectSimilarity(subjectKey("FINAL REQUEST: {{firstName}}, continuing your subscr..."), subjectKey("FINAL REQUEST: Stephen, continuing your subscription"))).toBeGreaterThan(0.6);
    expect(subjectSimilarity("alpha beta", "gamma delta")).toBe(0);
  });

  it("keeps each email's best send, trusts a list tie, and asks for review when unsure", () => {
    const pairs = pairSends([send, other], [
      email("e1", "4 stocks to buy immediately - details inside", { listId: "l1", publicationId: "p1" }),
      email("e2", "Remembering Warren Buffett", { publicationId: "p1" }),
      email("e3", "Remembering Buffett today", {}),
      email("e4", "Something else entirely", { listId: "l1" }),
      email("e5", "4 stocks to buy immediately - details inside", { listId: "l1", day: "2026-12-05" }),
    ]);
    expect(pairs.find((p) => p.emailId === "e1")).toMatchObject({ sendId: "s1", method: "list", status: "auto" });
    expect(pairs.find((p) => p.emailId === "e2")).toMatchObject({ sendId: "s2", method: "publication", status: "auto", score: 1 });
    expect(pairs.find((p) => p.emailId === "e3")).toBeUndefined();
    expect(pairs.find((p) => p.emailId === "e4")).toBeUndefined();
    expect(pairs.find((p) => p.emailId === "e5")).toBeUndefined();
    expect(pairSends([send], [email("e1", "4 stocks to buy immediately", { listId: "l1" })], new Set(["s1|e1"]))).toEqual([]);
  });
});

describe("displaySubject", () => {
  it("drops merge tags and a tag cut off by the cell limit", () => {
    expect(displaySubject("{{#if firstName}}{{firstName}}, {{/if}}the AI clone is live")).toBe(", the AI clone is live");
    expect(displaySubject('Last chance {{#each list}}{{#assign "x"}}true{{/assign}}{{/each}}{{#if (eq a "b")')).toBe("Last chance");
    expect(displaySubject('{{#each listTransaction}}{{#and emailActive (eq listCode "BILHOT")}}')).toBe("");
  });
});
