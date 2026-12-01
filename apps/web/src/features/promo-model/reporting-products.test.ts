import { describe, expect, it } from "vitest";
import { planAutoMap, type MapPublication, type MapSnapshot } from "../publications/auto-map-core";
import { placeCode, type OrgInfo, type PublicationExtra } from "./code-placement";
import { buildRegistryIndex, type RegistryPublication, type RegistryPublisher } from "./registry-core";
import { bucketOfPubType, itemNameWithoutCode, mainProductByCode, majorityFunnel, mapProduct, mapProducts, productsFromRows, splitAffiliate, type ReportingProduct } from "./reporting-products";

/**
 * Reporting products as evidence (pure): the "AF:" prefix, the "CODE - " item-name prefix, affiliate → publisher by
 * name, alias or linked organization (never an invented alias), product → publication by code or name within the
 * publisher, the pub-code and funnel rules of publications.auto-map, and placing a creative code by its sales rows
 * before the pub-code prefix.
 */

const publisher = (id: string, name: string, extra: Partial<RegistryPublisher> = {}): RegistryPublisher => ({ id, name, type: "COMPETITOR", domains: [], linkedOrganizationId: null, ...extra });
const publication = (id: string, publisherId: string, name: string, extra: Partial<RegistryPublication> = {}): RegistryPublication => ({ id, publisherId, name, aliases: [], code: null, funnel: null, guruIds: [], ...extra });
const index = buildRegistryIndex({
  publishers: [
    publisher("ox", "The Oxford Group", { type: "INTERNAL", linkedOrganizationId: "org-ox", organizationName: "Oxford Group (PubCommand)" }),
    publisher("pa", "Paradigm Press", { aliases: ["Paradigm Press Group"] }),
    publisher("bh", "Banyan Hill Publishing", { type: "INTERNAL", linkedOrganizationId: "org-bh" }),
    publisher("ag", "Agora", { type: "GROUP" }),
  ],
  publications: [
    publication("brk", "ox", "The Oxford Income Letter", { code: "BRK" }),
    publication("ocm", "ox", "Oxford Communiqué"),
    publication("sko", "ox", "The Skousen Report", { aliases: ["Forecasts & Strategies"] }),
    publication("dup1", "ox", "Twin Letter"),
    publication("dup2", "ox", "Twin Letter Pro", { aliases: ["Twin Letter"] }),
    publication("pa1", "pa", "Rich Investor", { code: "RIN" }),
    publication("bh1", "bh", "Profits Unlimited", { code: "PRU" }),
  ],
  gurus: [],
});
const product = (affiliate: string, itemCode: string, itemName: string, rows = 10, frontRows = 0, backRows = 0): ReportingProduct => ({ affiliate, itemCode, itemName, rows, frontRows, backRows });

describe("Reporting products: parsing", () => {
  it("strips the AF: prefix and marks an affiliate", () => {
    expect(splitAffiliate("AF: Paradigm Press")).toEqual({ name: "Paradigm Press", isAffiliate: true });
    expect(splitAffiliate("af:Paradigm Press")).toEqual({ name: "Paradigm Press", isAffiliate: true });
    expect(splitAffiliate("Oxford Financial Group")).toEqual({ name: "Oxford Financial Group", isAffiliate: false });
  });

  it("strips the item name's CODE - prefix only when it is a code", () => {
    expect(itemNameWithoutCode("BRK - The Oxford Income Letter", "BRK")).toBe("The Oxford Income Letter");
    expect(itemNameWithoutCode("SKO - The Skousen Report", "sko")).toBe("The Skousen Report");
    expect(itemNameWithoutCode("brk-The Oxford Income Letter", "BRK")).toBe("The Oxford Income Letter");
    expect(itemNameWithoutCode("AI-Powered Profits", "APP")).toBe("AI-Powered Profits");
    expect(itemNameWithoutCode("The Oxford Income Letter", "BRK")).toBe("The Oxford Income Letter");
  });

  it("reads pub types and the majority funnel", () => {
    expect(["FRONTEND", "Front-End", "front end"].map(bucketOfPubType)).toEqual(["front_end", "front_end", "front_end"]);
    expect(["BACKEND", "Back-End"].map(bucketOfPubType)).toEqual(["back_end", "back_end"]);
    expect(bucketOfPubType("Product")).toBeNull();
    expect(majorityFunnel(3, 1)).toBe("front_end");
    expect(majorityFunnel(1, 3)).toBe("back_end");
    expect(majorityFunnel(2, 2)).toBeNull();
    expect(majorityFunnel(0, 0)).toBeNull();
  });

  it("groups rows into products with pub-type counts", () => {
    const products = productsFromRows([
      { affiliate: "The Oxford Group", itemCode: "BRK", itemName: "BRK - The Oxford Income Letter", pubType: "FRONTEND", rows: 5 },
      { affiliate: "The Oxford Group", itemCode: "BRK", itemName: "BRK - The Oxford Income Letter", pubType: "BACKEND", rows: 2 },
      { affiliate: "The Oxford Group", itemCode: "BRK", itemName: "BRK - The Oxford Income Letter", pubType: "Product", rows: 1 },
      { affiliate: "", itemCode: "", itemName: "", pubType: "FRONTEND", rows: 9 },
    ]);
    expect(products).toEqual([{ affiliate: "The Oxford Group", itemCode: "BRK", itemName: "BRK - The Oxford Income Letter", rows: 8, frontRows: 5, backRows: 2 }]);
  });
});

describe("Reporting products: matching the registry", () => {
  it("matches the affiliate by name, alias or linked organization name, after AF:", () => {
    expect(mapProduct(index, product("The Oxford Group", "BRK", "BRK - x")).publisherId).toBe("ox");
    expect(mapProduct(index, product("Oxford Group (PubCommand)", "BRK", "BRK - x")).publisherId).toBe("ox");
    expect(mapProduct(index, product("AF: Paradigm Press Group", "RIN", "RIN - Rich Investor"))).toMatchObject({ publisherId: "pa", isAffiliate: true, publicationId: "pa1", status: "matched" });
  });

  it("never invents an alias: an unmatched affiliate gets a suggestion only", () => {
    const m = mapProduct(index, product("Oxford Financial Group", "BRK", "BRK - The Oxford Income Letter"));
    expect(m).toMatchObject({ publisherId: null, status: "no_publisher", publicationId: null, suggestion: { id: "ox", name: "The Oxford Group" } });
    expect(mapProduct(index, product("Totally Unknown House", "XYZ", "XYZ - Nothing")).suggestion).toBeNull();
  });

  it("matches the publication by code first, then by name or alias, within the publisher only", () => {
    expect(mapProduct(index, product("The Oxford Group", "brk", "BRK - Renamed letter"))).toMatchObject({ publicationId: "brk", byCode: ["brk"], status: "matched" });
    expect(mapProduct(index, product("The Oxford Group", "OCM", "OCM - Oxford Communique"))).toMatchObject({ publicationId: "ocm", byCode: [], byName: ["ocm"], code: "OCM" });
    expect(mapProduct(index, product("The Oxford Group", "SKO", "SKO - Forecasts and Strategies")).publicationId).toBe("sko");
    // A publication's own name beats another's alias.
    expect(mapProduct(index, product("The Oxford Group", "TWN", "TWN - Twin Letter"))).toMatchObject({ publicationId: "dup1", byName: ["dup1"] });
    // Another publisher's publication never matches.
    expect(mapProduct(index, product("Paradigm Press", "BRK", "BRK - The Oxford Income Letter"))).toMatchObject({ publisherId: "pa", publicationId: null, status: "no_publication" });
  });
});

describe("publications.auto-map: pub codes and funnels from Reporting", () => {
  const mp = (id: string, publisherId: string, extra: Partial<MapPublication> = {}): MapPublication => ({ id, name: index.publicationById.get(id)?.name ?? id, aliases: index.publicationById.get(id)?.aliases ?? [], publisherId, code: index.publicationById.get(id)?.code ?? null, linkedCalendarPublicationId: null, listCodes: [], lists: [], funnel: null, ...extra });
  const snap = (publications: MapPublication[], reporting: ReportingProduct[]): MapSnapshot => ({
    gurus: [], links: [], setupEditors: [], publications,
    publishers: [{ id: "ox", name: "The Oxford Group", feed: "FINPUB" }, { id: "pa", name: "Paradigm Press", feed: "FINPUB" }],
    reporting: mapProducts(index, reporting),
  });

  it("fills a missing code from the one product named like the publication, and its funnel from the pub types", () => {
    const plan = planAutoMap(snap([mp("ocm", "ox"), mp("brk", "ox")], [product("The Oxford Group", "OCM", "OCM - Oxford Communique", 12, 10, 2), product("AF: The Oxford Group", "ocm", "Oxford Communiqué", 3, 0, 3), product("The Oxford Group", "BRK", "BRK - The Oxford Income Letter", 4, 1, 3)]));
    expect(plan.codes).toEqual([{ publicationId: "ocm", publisherId: "ox", code: "OCM", source: "reporting", salesRows: 15 }]);
    expect(plan.funnels.sort((a, b) => a.publicationId.localeCompare(b.publicationId))).toEqual([
      { publicationId: "brk", funnel: "back_end", frontRows: 1, backRows: 3 },
      { publicationId: "ocm", funnel: "front_end", frontRows: 10, backRows: 5 },
    ]);
  });

  it("never fills a code that clashes, disagrees or is ambiguous; never overwrites a funnel", () => {
    const plan = planAutoMap(
      snap(
        [mp("ocm", "ox", { funnel: "back_end" }), mp("sko", "ox", { listCodes: ["SKX"] }), mp("dup1", "ox"), mp("brk", "ox"), mp("pa1", "pa", { code: null, linkedCalendarPublicationId: "cal", setupCode: "RIX" })],
        [
          // OCM: the code BRK is already another publication's.
          product("The Oxford Group", "BRK", "BRK - Oxford Communique", 5, 5, 0),
          // SKO: lists say SKX, Reporting says SKO.
          product("The Oxford Group", "SKO", "SKO - The Skousen Report", 7),
          // Twin Letter sold under two codes.
          product("The Oxford Group", "TW1", "TW1 - Twin Letter", 2),
          product("The Oxford Group", "TW2", "TW2 - Twin Letter", 2),
          // Rich Investor's Setup record already has another code.
          product("Paradigm Press", "RIN2", "RIN2 - Rich Investor", 2),
        ],
      ),
    );
    expect(plan.codes).toEqual([]);
    const reasons = Object.fromEntries(plan.reviewPublications.map((r) => [r.publicationId, [r.reason, r.suggestion]]));
    expect(reasons).toMatchObject({ sko: ["reporting_disagrees", "SKO"], dup1: ["reporting_several_codes", null], pa1: ["setup_linked", "RIN2"] });
    expect(plan.reviewPublications.find((r) => r.publicationId === "sko")?.reporting).toEqual({ codes: ["SKO"], rows: 7 });
    expect(plan.funnels.find((f) => f.publicationId === "ocm")).toBeUndefined();
  });

  it("two publications wanting the same Reporting code both go to review", () => {
    const plan = planAutoMap(snap([mp("ocm", "ox"), mp("sko", "ox")], [product("The Oxford Group", "ZZZ", "ZZZ - Oxford Communique"), product("The Oxford Group", "ZZZ", "ZZZ - The Skousen Report")]));
    expect(plan.codes).toEqual([]);
    expect(plan.reviewPublications.map((r) => [r.publicationId, r.reason, r.suggestion]).sort()).toEqual([["ocm", "code_clash", "ZZZ"], ["sko", "code_clash", "ZZZ"]]);
  });

  it("lists unmatched products and affiliates with their sales rows", () => {
    const plan = planAutoMap(snap([mp("ocm", "ox")], [product("Oxford Financial Group", "BRK", "BRK - The Oxford Income Letter", 40), product("AF: Oxford Financial Group", "SKO", "SKO - The Skousen Report", 2), product("The Oxford Group", "NEW", "NEW - A New Letter", 9)]));
    expect(plan.reviewAffiliates).toEqual([{ affiliate: "Oxford Financial Group", isAffiliate: true, reason: "unmatched", rows: 42, products: 2, suggestion: { id: "ox", name: "The Oxford Group" }, candidates: [] }]);
    expect(plan.reviewProducts).toEqual([{ affiliate: "The Oxford Group", itemCode: "NEW", itemName: "NEW - A New Letter", publisherId: "ox", reason: "no_publication", rows: 9, candidates: [] }]);
  });
});

describe("placing a creative code by its sales rows", () => {
  const orgs = new Map<string, OrgInfo>([["org-ox", { id: "org-ox", name: "The Oxford Group", brandIds: ["b-ox"] }], ["org-bh", { id: "org-bh", name: "Banyan Hill", brandIds: ["b-bh"] }]]);
  const extra = new Map<string, PublicationExtra>();
  const sales = mainProductByCode([
    { codeKey: "BRKFOREVER1", affiliate: "The Oxford Group", itemCode: "BRK", itemName: "BRK - The Oxford Income Letter", rows: 9 },
    { codeKey: "BRKFOREVER1", affiliate: "AF: Paradigm Press", itemCode: "BRK", itemName: "BRK - The Oxford Income Letter", rows: 2 },
    { codeKey: "RINX1", affiliate: "AF: Paradigm Press", itemCode: "RIN", itemName: "RIN - Rich Investor", rows: 3 },
    { codeKey: "PRUX1", affiliate: "Paradigm Press", itemCode: "XXX", itemName: "XXX - Unknown", rows: 3 },
    { codeKey: "PRUY1", affiliate: "Oxford Financial Group", itemCode: "BRK", itemName: "BRK - x", rows: 3 },
    { codeKey: "TIE1", affiliate: "The Oxford Group", itemCode: "BRK", itemName: "BRK - x", rows: 2 },
    { codeKey: "TIE1", affiliate: "Paradigm Press", itemCode: "RIN", itemName: "RIN - x", rows: 2 },
  ]);
  const ctx = { index, extra, orgs, sales };

  it("takes the most common affiliate and item code; a tie decides nothing", () => {
    expect(sales.get("BRKFOREVER1")).toMatchObject({ affiliate: "The Oxford Group", itemCode: "BRK", rows: 9, totalRows: 11 });
    expect(sales.has("TIE1")).toBe(false);
  });

  it("places by sales rows first, then the pub-code prefix", () => {
    expect(placeCode("BRKFOREVER1", ctx)).toMatchObject({ organizationId: "org-ox", brandId: "b-ox", publicationId: "brk", publisherId: "ox", rule: "sales", ownership: "internal" });
    // An affiliate publisher with no organization: the console, as an affiliate.
    expect(placeCode("RINX1", ctx)).toMatchObject({ organizationId: null, ownership: "affiliate", publicationId: "pa1", rule: "sales" });
    // A competitor, product unknown: the console, external; the prefix (PRU → Banyan Hill) is not used.
    expect(placeCode("PRUX1", ctx)).toMatchObject({ organizationId: null, ownership: "external", publisherId: "pa", publicationId: null, rule: "sales" });
    // Unmatched affiliate: the pub-code prefix decides.
    expect(placeCode("PRUY1", ctx)).toMatchObject({ organizationId: "org-bh", publicationId: "bh1", rule: "prefix" });
    expect(placeCode("BRKTIE1", { ...ctx, sales: new Map() })).toMatchObject({ organizationId: "org-ox", rule: "prefix" });
    expect(placeCode("ZZZ1", ctx)).toMatchObject({ organizationId: null, ownership: "internal", rule: "none" });
  });
});
