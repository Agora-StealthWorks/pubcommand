import { describe, expect, it } from "vitest";
import {
  brandLine, directoryHref, filterRows, formatMailDate, mailDateJson, mailDateLabel, mailDateOf, mailedAgainText, NO_FILTERS, pageRows, parseDirectoryParams, promoTypeLabel, sortRows, tierOfRank, TIER_PENDING,
  tierDueOf, tierPendingTitle, type DirectoryRow,
} from "./directory-core";

const row = (over: Partial<DirectoryRow>): DirectoryRow => ({
  id: over.id ?? "id", scope: "ours", title: "T", gurus: [], publisher: null, publication: null, creativeCode: null, bucket: null, promoType: null,
  mailDate: null, tier: null, prediction: null, createdAt: "2026-01-01T00:00:00.000Z", ...over,
});

describe("tierOfRank", () => {
  it("maps pull ranks to the five tiers at the stated cut points", () => {
    expect(tierOfRank(1)).toBe("top10");
    expect(tierOfRank(0.9)).toBe("top10");
    expect(tierOfRank(0.899)).toBe("upper");
    expect(tierOfRank(0.65)).toBe("upper");
    expect(tierOfRank(0.64)).toBe("middle");
    expect(tierOfRank(0.35)).toBe("middle");
    expect(tierOfRank(0.34)).toBe("lower");
    expect(tierOfRank(0.1)).toBe("lower");
    expect(tierOfRank(0.09)).toBe("bottom10");
  });
  it("is null when there is no result yet", () => {
    expect(tierOfRank(null)).toBeNull();
    expect(tierOfRank(undefined)).toBeNull();
    expect(tierOfRank(Number.NaN)).toBeNull();
  });
});

describe("mailDateOf", () => {
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  it("prefers Reporting's mail date, then the planned month, then the testbed, then the run start date", () => {
    const all = { promoMonth: d("2025-03-01"), reportingMonth: d("2025-04-17"), testbedMonth: "2025-05-01", runStartDate: d("2025-06-02") };
    expect(mailDateOf(all)).toEqual({ value: "2025-04", source: "reporting" });
    expect(mailDateOf({ ...all, reportingMonth: null })).toEqual({ value: "2025-03", source: "promo" });
    expect(mailDateOf({ ...all, promoMonth: null, reportingMonth: null })).toEqual({ value: "2025-05", source: "testbed" });
    expect(mailDateOf({ runStartDate: d("2025-06-02") })).toEqual({ value: "2025-06-02", source: "run_start" });
    expect(mailDateOf({})).toBeNull();
  });
  it("takes the earliest Reporting month and lists the re-mailings", () => {
    const date = mailDateOf({ reportingMonths: ["2025-09-01", "2025-05-01", "2025-09-01"], promoMonth: d("2025-03-01") });
    expect(date).toEqual({ value: "2025-05", source: "reporting", later: ["2025-09"] });
    expect(mailedAgainText(date)).toBe("Mailed again: Sep 2025");
    expect(mailDateLabel(date!)).toBe("Mail date");
    expect(mailDateLabel({ source: "promo" })).toBe("Planned mail date");
    expect(mailDateLabel({ source: "run_start" })).toBe("Approx. mail date (no Reporting data)");
    expect(mailDateJson(date)).toEqual({ mail_date: "2025-05", mail_date_source: "reporting", mailed_again: ["2025-09"] });
  });
  it("formats months and run dates", () => {
    expect(formatMailDate("2025-03")).toBe("Mar 2025");
    expect(formatMailDate("2025-06-02")).toBe("2 Jun 2025");
  });
});

describe("parseDirectoryParams", () => {
  it("defaults to Ours, newest mail date first, page 1", () => {
    expect(parseDirectoryParams({})).toEqual({ scope: "ours", filters: NO_FILTERS, sort: "mail_desc", page: 1 });
  });
  it("reads every filter and drops invalid values", () => {
    const q = parseDirectoryParams(new URLSearchParams("scope=market&q= ai clone &publisher=Paradigm&pub=tpu&type=back_end&tier=top10&band=high&from=2025-01&to=2025-12-31&sort=tier&page=3"));
    expect(q).toEqual({
      scope: "market",
      filters: { q: "ai clone", publisher: "Paradigm", publication: "TPU", publisherId: "", publicationId: "", guruId: "", type: "back_end", tier: "top10", band: "high", from: "2025-01", to: "2025-12", org: "", brand: "", copy: "", links: "" },
      sort: "tier",
      page: 3,
    });
    const owner = parseDirectoryParams({ scope: "all", org: "0F0E7A43-1B2C-4D5E-8F90-A1B2C3D4E5F6", brand: "nope", copy: "missing" });
    expect(owner).toMatchObject({ scope: "all", filters: { org: "0f0e7a43-1b2c-4d5e-8f90-a1b2c3d4e5f6", brand: "", copy: "missing" } });
    // The old "Shared by other organizations" tab is now the one list with the Organization filter "others".
    expect(parseDirectoryParams({ scope: "shared" })).toMatchObject({ scope: "ours", filters: { org: "others" } });
    expect(parseDirectoryParams({ org: "ours" }).filters.org).toBe("ours");
    const bad = parseDirectoryParams({ scope: "x", type: "Mid Tier!", tier: "best", band: "great", sort: "revenue", page: "-2", from: "2025-13" });
    expect(bad).toEqual({ scope: "ours", filters: NO_FILTERS, sort: "mail_desc", page: 1 });
  });
  it("round-trips through directoryHref, resetting the page when a filter changes", () => {
    const q = parseDirectoryParams({ scope: "market", tier: "upper", page: "2" });
    expect(directoryHref(q, { page: 3 })).toBe("/promo-studio?scope=market&tier=upper&page=3");
    expect(directoryHref(q, { filters: { tier: "" } })).toBe("/promo-studio?scope=market");
    expect(parseDirectoryParams(new URLSearchParams(directoryHref(q, { page: 2 }).split("?")[1]))).toEqual(q);
    const shared = parseDirectoryParams({ scope: "shared", copy: "has" });
    expect(directoryHref(shared)).toBe("/promo-studio?org=others&copy=has");
  });
});

describe("owner and copy filters", () => {
  const rows = [
    row({ id: "a", organizationId: "o1", brandId: "b1", hasCopy: true }),
    row({ id: "b", organizationId: "o1", brandId: "b2", hasCopy: false }),
    row({ id: "c", organizationId: "o2", brandId: "b3", hasCopy: true }),
  ];
  it("filters by organization, brand and copy", () => {
    expect(filterRows(rows, { ...NO_FILTERS, org: "o1" }).map((r) => r.id)).toEqual(["a", "b"]);
    expect(filterRows(rows, { ...NO_FILTERS, brand: "b3" }).map((r) => r.id)).toEqual(["c"]);
    expect(filterRows(rows, { ...NO_FILTERS, copy: "missing" }).map((r) => r.id)).toEqual(["b"]);
    expect(filterRows(rows, { ...NO_FILTERS, copy: "has", org: "o1" }).map((r) => r.id)).toEqual(["a"]);
  });
  it("filters own and other organizations' rows by scope ('ours' / 'others')", () => {
    const mixed = [row({ id: "own", scope: "ours" }), row({ id: "theirs", scope: "shared", organizationId: "o2" })];
    expect(filterRows(mixed, { ...NO_FILTERS, org: "ours" }).map((r) => r.id)).toEqual(["own"]);
    expect(filterRows(mixed, { ...NO_FILTERS, org: "others" }).map((r) => r.id)).toEqual(["theirs"]);
  });
  it("filters Front-end / Back-end by the model bucket and other publication types (Pro) by the publication's type", () => {
    const typed = [
      row({ id: "fe", bucket: "front_end", publicationType: { key: "front_end", label: "Front-end", ungraded: false } }),
      row({ id: "pro", bucket: null, publicationType: { key: "pro", label: "Pro", ungraded: true } }),
      row({ id: "be", bucket: "back_end", publicationType: null }),
    ];
    expect(filterRows(typed, { ...NO_FILTERS, type: "front_end" }).map((r) => r.id)).toEqual(["fe"]);
    expect(filterRows(typed, { ...NO_FILTERS, type: "back_end" }).map((r) => r.id)).toEqual(["be"]);
    expect(filterRows(typed, { ...NO_FILTERS, type: "pro" }).map((r) => r.id)).toEqual(["pro"]);
    expect(parseDirectoryParams({ type: "pro" }).filters.type).toBe("pro");
  });
});

describe("filter, sort and page", () => {
  const rows = [
    row({ id: "a", title: "Beta", publisher: "Paradigm", gurus: ["Altucher"], creativeCode: "TPU-123", publication: "TPU", bucket: "front_end", mailDate: { value: "2025-03", source: "promo" }, tier: "top10", prediction: { band: "high", backtest: true } }),
    row({ id: "b", title: "alpha", publisher: "Banyan", mailDate: { value: "2025-05-04", source: "run_start" }, tier: "lower" }),
    row({ id: "c", title: "Gamma", publisher: "Paradigm", bucket: "back_end" }),
  ];
  it("searches title, publisher, guru and code", () => {
    const by = (q: string) => filterRows(rows, { ...NO_FILTERS, q }).map((r) => r.id);
    expect(by("altuch")).toEqual(["a"]);
    expect(by("tpu123")).toEqual(["a"]);
    expect(by("banyan")).toEqual(["b"]);
  });
  it("filters by tier, band, type and mail range", () => {
    expect(filterRows(rows, { ...NO_FILTERS, tier: "none" }).map((r) => r.id)).toEqual(["c"]);
    expect(filterRows(rows, { ...NO_FILTERS, band: "high" }).map((r) => r.id)).toEqual(["a"]);
    expect(filterRows(rows, { ...NO_FILTERS, type: "back_end" }).map((r) => r.id)).toEqual(["c"]);
    expect(filterRows(rows, { ...NO_FILTERS, from: "2025-04" }).map((r) => r.id)).toEqual(["b"]);
    expect(filterRows(rows, { ...NO_FILTERS, publisher: "paradigm" }).map((r) => r.id)).toEqual(["a", "c"]);
  });
  it("sorts by mail date (no date last), title and tier", () => {
    expect(sortRows(rows, "mail_desc").map((r) => r.id)).toEqual(["b", "a", "c"]);
    expect(sortRows(rows, "mail_asc").map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect(sortRows(rows, "title").map((r) => r.id)).toEqual(["b", "a", "c"]);
    expect(sortRows(rows, "tier").map((r) => r.id)).toEqual(["a", "b", "c"]);
  });
  it("pages 50 at a time and clamps to the last page", () => {
    const many = Array.from({ length: 120 }, (_, i) => i);
    expect(pageRows(many, 1)).toMatchObject({ page: 1, pages: 3 });
    expect(pageRows(many, 3).items).toHaveLength(20);
    expect(pageRows(many, 9).page).toBe(3);
    expect(pageRows([], 1)).toEqual({ items: [], page: 1, pages: 1 });
  });
});

describe("Publications registry filters", () => {
  const P1 = "11111111-1111-4111-8111-111111111111";
  const PC = "22222222-2222-4222-8222-222222222222";
  const G1 = "33333333-3333-4333-8333-333333333333";
  const rows = [
    row({ id: "a", publisherId: P1, publicationId: PC, guruIds: [G1], publisher: "Oxford Club", publication: "TPU" }),
    row({ id: "b", publisherId: P1, publicationId: null, guruIds: [] }),
    row({ id: "c", publisher: "Oxford Club", legacy: { publisher: true, publication: false, gurus: false } }),
  ];

  it("reads registry ids from pid, pubid and guru, and drops anything that is not an id", () => {
    const q = parseDirectoryParams(new URLSearchParams(`pid=${P1}&pubid=${PC.toUpperCase()}&guru=not-an-id`));
    expect(q.filters).toMatchObject({ publisherId: P1, publicationId: PC, guruId: "" });
    expect(directoryHref(q)).toBe(`/promo-studio?pid=${P1}&pubid=${PC}`);
  });

  it("filters by registry id, not by the text shown (a legacy name does not match the registry filter)", () => {
    expect(filterRows(rows, { ...NO_FILTERS, publisherId: P1 }).map((r) => r.id)).toEqual(["a", "b"]);
    expect(filterRows(rows, { ...NO_FILTERS, publicationId: PC }).map((r) => r.id)).toEqual(["a"]);
    expect(filterRows(rows, { ...NO_FILTERS, guruId: G1 }).map((r) => r.id)).toEqual(["a"]);
    expect(filterRows(rows, { ...NO_FILTERS, publisherId: P1, guruId: G1 }).map((r) => r.id)).toEqual(["a"]);
  });

  it("carries no money fields on a row", () => {
    const keys = Object.keys(rows[0]!).join(" ");
    expect(keys).not.toMatch(/revenue|orders|price|sales|amount/i);
  });
});

describe("promoTypeLabel, the Pending tier and the brand line", () => {
  it("shows the publication type, else the bucket, never the analyzer's offer format", () => {
    expect(promoTypeLabel(row({ bucket: "back_end", promoType: "Mega-Bundle VSL", publicationType: { key: "back_end", label: "Back-end", ungraded: false } }))).toBe("Back-end");
    expect(promoTypeLabel(row({ bucket: null, publicationType: { key: "pro", label: "Pro", ungraded: true } }))).toBe("Pro");
    expect(promoTypeLabel(row({ bucket: "front_end", promoType: "Mega-Bundle VSL" }))).toBe("Front-end");
    expect(promoTypeLabel(row({ bucket: null, promoType: "Mega-Bundle VSL" }))).toBeNull();
  });

  it("explains a missing tier and puts only the brand under the title", () => {
    expect(TIER_PENDING).toEqual({ label: "Pending", title: "Tier comes from the first 30 days of sales in Reporting" });
    expect(brandLine(row({ brandName: " Banyan Hill ", organizationName: "Banyan", publisher: "Banyan Hill Publishing" }))).toBe("Brand: Banyan Hill");
    expect(brandLine(row({ brandName: null }))).toBeNull();
  });
});

describe("tierPendingTitle", () => {
  it("names the day the tier is assigned when it is known", () => {
    expect(tierPendingTitle("2026-12-30")).toBe("Tier will be assigned on December 30, 2026");
  });
  it("falls back to the general rule without sales", () => {
    expect(tierPendingTitle(null)).toBe(TIER_PENDING.title);
    expect(tierPendingTitle(undefined)).toBe(TIER_PENDING.title);
  });
});

describe("tierDueOf", () => {
  it("is 30 days after the earliest first sale across the row's codes", () => {
    const firsts = new Map([["IMCBLACK261", "2026-11-30"], ["IMCBLACK26", "2026-12-05"]]);
    expect(tierDueOf(["IMCBLACK26", "IMCBLACK261"], firsts)).toBe("2026-12-30");
  });
  it("is null with no sales", () => {
    expect(tierDueOf(["NOPE"], new Map())).toBeNull();
  });
});
