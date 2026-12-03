import { describe, expect, it } from "vitest";
import { NameIndex, REVIEW_ID, ROOT_ID, buildBrainMap, noteAccess, resultOfTier, type BuildInput, type MapNode } from "./build";

const ORG_A = "00000000-0000-0000-0000-00000000000a";
const ORG_B = "00000000-0000-0000-0000-00000000000b";

function input(overrides: Partial<BuildInput> = {}): BuildInput {
  return {
    scope: "master",
    publishers: [
      { id: "agora", name: "Agora", aliases: [], parentId: null, type: "GROUP", feed: "FINPUB", linkedOrganizationId: null },
      { id: "oxford", name: "The Oxford Group", aliases: ["Oxford Club"], parentId: "agora", type: "AFFILIATE", feed: "FINPUB", linkedOrganizationId: ORG_A },
      { id: "banyan", name: "Banyan Hill", aliases: [], parentId: null, type: "COMPETITOR", feed: "FINPUB", linkedOrganizationId: null },
      { id: "vitals", name: "Health Vitals", aliases: [], parentId: null, type: "COMPETITOR", feed: "HEALTH", linkedOrganizationId: ORG_B },
    ],
    brands: [{ id: "mta", publisherId: "oxford", name: "Monument Traders Alliance", aliases: ["MTA"], linkedBrandId: "org-brand-mta" }],
    publications: [
      { id: "tpu", publisherId: "oxford", brandId: "mta", name: "Trade Pulse Unlimited", aliases: [], code: "TPU", linkedOrganizationId: null },
      { id: "war", publisherId: "oxford", brandId: "mta", name: "War Room", aliases: [], code: "WAR", linkedOrganizationId: null },
    ],
    gurus: [
      { id: "nate", name: "Nate Bear", aliases: [], publisherId: "oxford", publications: [{ publicationId: "tpu", role: "editor" }] },
      { id: "kim", name: "Kim Writer", aliases: [], publisherId: null, publications: [{ publicationId: "war", role: "contributor" }] },
      { id: "nobody", name: "No Home", aliases: [], publisherId: null, publications: [] },
    ],
    promos: [
      { id: "p1", title: "TPU VSL", organizationId: ORG_A, publicationRefId: "tpu", publisherRefId: "oxford", result: "winning", type: "VSL", guruIds: ["nate"], href: "/promo-studio/p1" },
      { id: "p2", title: "Mystery promo", organizationId: ORG_A, publicationRefId: null, publisherRefId: null, result: "untested", type: null, guruIds: [], href: "/promo-studio/p2" },
      { id: "p3", title: "Banyan launch", organizationId: ORG_B, publicationRefId: null, publisherRefId: "banyan", result: "market", type: "VSL", guruIds: [], href: "/promo-studio/p3", sharedWithAll: true },
    ],
    notes: [
      { id: "n1", title: "Nate Bear track record", folder: null, niche: "finance", brandId: null, href: "/brain/n1" },
      { id: "n2", title: "TPU renewal results", folder: null, niche: "finance", brandId: null, href: "/brain/n2" },
      { id: "n3", title: "Why the war in Ukraine matters", folder: null, niche: "finance", brandId: null, href: "/brain/n3" },
      { id: "n4", title: "Profile", folder: "Publishers/Banyan Hill", niche: "finance", brandId: null, href: "/brain/n4" },
      { id: "n5", title: "Weekly stand-up", folder: null, niche: "finance", brandId: "org-brand-mta", href: "/brain/n5" },
      { id: "n6", title: "Sleep and longevity", folder: null, niche: "health", brandId: null, href: "/brain/n6", access: { all: false, orgIds: [ORG_B] } },
    ],
    orgs: [
      { id: ORG_A, name: "The Oxford Group" },
      { id: ORG_B, name: "Health Org" },
    ],
    brandOrg: new Map([["org-brand-mta", ORG_A]]),
    niches: ["finance", "health", "general"],
    registryHrefs: true,
    ...overrides,
  };
}

const byId = (nodes: MapNode[]) => new Map(nodes.map((n) => [n.id, n]));

describe("buildBrainMap", () => {
  it("puts a group with several niches in each, members under their own niche", () => {
    const base = input();
    const publishers = [
      { ...base.publishers[0]!, feeds: ["FINPUB", "HEALTH"] },
      ...base.publishers.slice(1),
      { id: "maha", name: "MAHA Movie", aliases: [], parentId: "agora", type: "COMPETITOR", feed: "HEALTH", linkedOrganizationId: null },
    ];
    const map = byId(buildBrainMap(input({ publishers })).nodes);
    expect(map.get("publisher:agora")).toMatchObject({ k: "group", p: "niche:finance" });
    expect(map.get("publisher:agora:health")).toMatchObject({ k: "group", n: "Agora", p: "niche:health" });
    expect(map.get("publisher:oxford")?.p).toBe("publisher:agora");
    expect(map.get("publisher:maha")?.p).toBe("publisher:agora:health");
  });

  it("builds the tree from the industry core down to promos", () => {
    const map = byId(buildBrainMap(input()).nodes);
    expect(map.get(ROOT_ID)?.p).toBeNull();
    expect(map.get("niche:finance")?.p).toBe(ROOT_ID);
    expect(map.get("publisher:agora")).toMatchObject({ k: "group", p: "niche:finance" });
    expect(map.get("publisher:oxford")).toMatchObject({ k: "publisher", p: "publisher:agora", href: "/publications/publishers/oxford" });
    expect(map.get("brand:mta")?.p).toBe("publisher:oxford");
    expect(map.get("publication:tpu")).toMatchObject({ k: "publication", p: "brand:mta", code: "TPU" });
    expect(map.get("promo:p1")).toMatchObject({ k: "promo", p: "publication:tpu", tier: "winning", links: ["guru:nate"] });
  });

  it("puts publishers with no group under External in their niche", () => {
    const map = byId(buildBrainMap(input()).nodes);
    expect(map.get("publisher:banyan")?.p).toBe("group:external:finance");
    expect(map.get("publisher:vitals")?.p).toBe("group:external:health");
    expect(map.get("group:external:health")?.p).toBe("niche:health");
  });

  it("tells gurus from contributors and links them to their publications", () => {
    const map = byId(buildBrainMap(input()).nodes);
    expect(map.get("guru:nate")).toMatchObject({ k: "guru", p: "brand:mta", links: ["publication:tpu"] });
    expect(map.get("guru:kim")?.k).toBe("contributor");
    expect(map.has("guru:nobody")).toBe(false);
  });

  it("sends promos with no registry link to Needs review, never a new record", () => {
    const data = buildBrainMap(input());
    const map = byId(data.nodes);
    expect(map.get("promo:p2")?.p).toBe(REVIEW_ID);
    expect(map.get(REVIEW_ID)?.k).toBe("review");
    expect(map.get("promo:p3")?.p).toBe("publisher:banyan");
    expect(data.nodes.filter((n) => n.k === "publisher" || n.k === "group").length).toBe(6);
  });

  it("places notes on the record they name, else their brand, else their niche", () => {
    const map = byId(buildBrainMap(input()).nodes);
    expect(map.get("note:n1")?.p).toBe("guru:nate");
    expect(map.get("note:n2")?.p).toBe("publication:tpu");
    // "war" in lower case is a word, not the WAR pub code.
    expect(map.get("note:n3")?.p).toBe("niche:finance");
    expect(map.get("note:n4")?.p).toBe("publisher:banyan");
    expect(map.get("note:n5")?.p).toBe("brand:mta");
    expect(map.get("note:n6")?.p).toBe("niche:health");
  });

  it("records which organizations hold each part (console)", () => {
    const data = buildBrainMap(input());
    const map = byId(data.nodes);
    const a = data.orgs.findIndex((o) => o.id === ORG_A);
    const b = data.orgs.findIndex((o) => o.id === ORG_B);
    expect(map.get("publisher:oxford")?.acc).toEqual([a]);
    expect(map.get("publication:tpu")?.acc).toEqual([a]);
    expect(map.get("guru:nate")?.acc).toEqual([a]);
    expect(map.get("promo:p3")).toMatchObject({ all: true, acc: [b] });
    expect(map.get("note:n6")?.acc).toEqual([b]);
    expect(map.get("publisher:banyan")?.acc).toBeUndefined();
    expect(map.get(ROOT_ID)?.all).toBe(true);
  });

  it("never carries access or organizations on an organization's map", () => {
    const data = buildBrainMap(input({ scope: "org", orgs: undefined, registryHrefs: false }));
    expect(data.orgs).toEqual([]);
    expect(data.nodes.some((n) => n.acc || n.all)).toBe(false);
    expect(data.nodes.find((n) => n.id === "publisher:oxford")?.href).toBeUndefined();
  });
});

describe("NameIndex", () => {
  it("prefers the longest name and ignores very short ones", () => {
    const index = new NameIndex();
    index.add("brand", "brand", ["Monument Traders"]);
    index.add("pub", "publication", ["Monument Traders Alliance Pro"]);
    index.add("short", "publication", ["AI"]);
    expect(index.match("Notes on Monument Traders Alliance Pro renewals")).toBe("pub");
    expect(index.match("Monument Traders weekly")).toBe("brand");
    expect(index.match("AI stocks")).toBeNull();
  });
});

describe("noteAccess", () => {
  const brands = [
    { id: "fa", organizationId: ORG_A, niche: "finance" },
    { id: "hb", organizationId: ORG_B, niche: "health" },
  ];
  const all = [ORG_A, ORG_B];
  it("follows push-down: scope, niche fit, selected brands", () => {
    expect(noteAccess({ niche: "finance", pushScope: "ALL", targets: [] }, brands, all)).toEqual({ all: false, orgIds: [ORG_A] });
    expect(noteAccess({ niche: "general", pushScope: "ALL", targets: [] }, brands, all).all).toBe(true);
    expect(noteAccess({ niche: "health", pushScope: "SELECTED", targets: [{ brandId: "hb", organizationId: ORG_B }] }, brands, all)).toEqual({ all: false, orgIds: [ORG_B] });
    // A finance note sent to a health brand is never copied there.
    expect(noteAccess({ niche: "finance", pushScope: "SELECTED", targets: [{ brandId: "hb", organizationId: ORG_B }] }, brands, all)).toEqual({ all: false, orgIds: [] });
    expect(noteAccess({ niche: "finance", pushScope: "NONE", targets: [] }, brands, all)).toEqual({ all: false, orgIds: [] });
  });
});

describe("NameIndex picks the most specific record", () => {
  it("prefers the guru over the brand in 'Guru - Brand' titles and skips ambiguous names", () => {
    const index = new NameIndex();
    index.add("brand", "brand", ["Monument Traders Alliance", "MTA"]);
    index.add("guru", "guru", ["Nate Bear"]);
    index.add("x1", "publication", ["Daily Edge"]);
    index.add("x2", "publication", ["Daily Edge"]);
    index.add("oxford", "publisher", ["The Oxford Club"]);
    expect(index.match("Nate Bear - Monument Traders Alliance")).toBe("guru");
    expect(index.match("MTA promo review")).toBe("brand");
    expect(index.match("Daily Edge renewals")).toBeNull();
    expect(index.match("Oxford Club notes")).toBe("oxford");
    expect(index.match("NATE BEAR MTA RECAP")).toBe("guru");
    expect(index.exact("Monument Traders Alliance")).toBe("brand");
  });
});

describe("resultOfTier", () => {
  it("maps Promo Model tiers", () => {
    expect(resultOfTier("top10")).toBe("winning");
    expect(resultOfTier("middle")).toBe("average");
    expect(resultOfTier("bottom10")).toBe("under");
    expect(resultOfTier(null)).toBe("untested");
    expect(resultOfTier(null, true)).toBe("winning");
  });
});
