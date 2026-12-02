import { describe, expect, it } from "vitest";
import { buildRegistryIndex, registryForOrg, type RegistryGuru, type RegistryPublisher } from "../promo-model/registry-core";
import { captureNames, EMPTY_NAME_MAPS, type NameMaps } from "./names";
import { captureExpertNames, registryGuruNamesOf, resolveIntelExperts, resolveIntelList, type IntelRegistryList } from "./registry-resolve";

/**
 * iSpy captures use the Publications registry's gurus and lists (no Intel experts or lists of their own): an extracted
 * name links only by exact name or alias, editors only; anything else stays text and nothing is created.
 */
const publisher = (id: string, extra: Partial<RegistryPublisher> = {}): RegistryPublisher => ({ id, name: `Pub ${id}`, type: "COMPETITOR", domains: [], linkedOrganizationId: null, ...extra });
const guru = (id: string, name: string, extra: Partial<RegistryGuru> = {}): RegistryGuru => ({ id, name, aliases: [], publisherId: "p1", publicationIds: ["pub1"], ...extra });

const index = buildRegistryIndex({
  publishers: [publisher("p1"), publisher("p2"), publisher("hidden", { hideFromOtherOrgs: true, linkedOrganizationId: "org-other" })],
  publications: [{ id: "pub1", publisherId: "p1", name: "Letter", aliases: [], code: "LTR", funnel: null, guruIds: ["g1"], editorIds: ["g1"] }],
  gurus: [
    guru("g1", "Jane O'Neil", { aliases: ["Dr. Jane"] }),
    // Support staff linked only as a contributor: never matched.
    guru("g2", "Sam Helper", { publicationIds: [], contributorOnly: true }),
    // Same name at two publishers: the capture's publisher decides.
    guru("g3", "Alex Twin", { publisherId: "p1" }),
    guru("g4", "Alex Twin", { publisherId: "p2" }),
  ],
});

const lists: IntelRegistryList[] = [
  { id: "l1", publisherId: "p1", publicationId: "pub1", name: "Letter Daily", synonyms: ["The Letter Alerts"] },
  { id: "l2", publisherId: "p2", publicationId: null, name: "Letter Daily", synonyms: [] },
  { id: "l3", publisherId: "hidden", publicationId: null, name: "Secret Insider", synonyms: [] },
];

describe("experts → registry gurus", () => {
  it("links an exact name or alias to the registry guru and leaves the rest as text", () => {
    expect(resolveIntelExperts(index, ["JANE O’NEIL", "DR JANE", "New Person", " "], { publisherId: "p1" })).toEqual({ guruIds: ["g1"], unmatched: ["New Person"] });
  });

  it("never links a contributor-only guru", () => {
    expect(resolveIntelExperts(index, ["Sam Helper"])).toEqual({ guruIds: [], unmatched: ["Sam Helper"] });
  });

  it("narrows a shared name by the capture's publisher; without one it stays text", () => {
    expect(resolveIntelExperts(index, ["Alex Twin"], { publisherId: "p2" }).guruIds).toEqual(["g4"]);
    expect(resolveIntelExperts(index, ["Alex Twin"])).toEqual({ guruIds: [], unmatched: ["Alex Twin"] });
  });

  it("counts gurus by their registry name, and names not in the registry by their text, marked (Trends)", () => {
    expect(registryGuruNamesOf(index, ["dr. jane", "Unknown"], null)).toEqual(["Jane O'Neil", "Unknown (not in Publications)"]);
    // One spelling per normalized name across emails, so the count adds up.
    const spelling = new Map<string, string>();
    const names = [...registryGuruNamesOf(index, ["Max Outsider"], null, spelling), ...registryGuruNamesOf(index, ["MAX OUTSIDER", "Jane O'Neil"], "p1", spelling)];
    expect(names).toEqual(["Max Outsider (not in Publications)", "Jane O'Neil", "Max Outsider (not in Publications)"]);
  });

  it("radar experts: the linked registry gurus, then extracted names not in the registry, marked", () => {
    expect(captureExpertNames(index, ["g1"], ["Dr. Jane", "Rival Voice", "rival voice", "Alex Twin"], "p1")).toEqual(["Jane O'Neil", "Rival Voice (not in Publications)"]);
    expect(captureExpertNames(index, [], ["Rival Voice"], null)).toEqual(["Rival Voice (not in Publications)"]);
  });
});

describe("sender → registry list", () => {
  it("matches the sender's name to a list name or synonym within the publisher", () => {
    expect(resolveIntelList(index, lists, { fromName: '"The Letter Alerts"' }, "p1")).toBe("l1");
    expect(resolveIntelList(index, lists, { fromName: "Letter Daily" }, "p2")).toBe("l2");
  });

  it("without a publisher, links only a unique match; otherwise nothing (no list is created)", () => {
    expect(resolveIntelList(index, lists, { fromName: "Letter Daily" }, null)).toBeNull();
    expect(resolveIntelList(index, lists, { fromName: "The Letter Alerts" }, null)).toBe("l1");
    expect(resolveIntelList(index, lists, { fromName: "Brand New List" }, "p1")).toBeNull();
    expect(resolveIntelList(index, lists, { fromName: "x@example.com" }, null)).toBeNull();
  });

  it("never matches a list of a publisher hidden from this organization", () => {
    const view = registryForOrg(index, "org-mine");
    expect(resolveIntelList(view, lists, { fromName: "Secret Insider" }, null)).toBeNull();
    expect(resolveIntelList(registryForOrg(index, "org-other"), lists, { fromName: "Secret Insider" }, null)).toBe("l3");
  });
});

describe("names read through the ids", () => {
  const maps: NameMaps = {
    publishers: new Map([["p1", "Renamed Publisher"]]),
    brands: new Map([["b1", "Renamed Brand"]]),
    publications: new Map([["cal1", { name: "Registry Letter", code: "RLT" }]]),
  };

  it("shows the owner's current name, not the copied text", () => {
    const row = { ispyPublisherId: "p1", publisherName: "Old Name", assignedBrandId: "b1", assignedBrandName: "Old Brand", assignedPublicationId: "cal1", assignedPublicationName: "Old Letter", assignedPublicationCode: "OLD" };
    expect(captureNames(row, maps)).toEqual({ publisher: "Renamed Publisher", brand: "Renamed Brand", publicationName: "Registry Letter", publicationCode: "RLT" });
  });

  it("uses the typed text only when there is no id", () => {
    const row = { ispyPublisherId: null, publisherName: null, assignedPublicationId: null, assignedPublicationName: "Their Letter", assignedPublicationCode: "THR" };
    expect(captureNames(row, EMPTY_NAME_MAPS)).toEqual({ publisher: null, brand: null, publicationName: "Their Letter", publicationCode: "THR" });
  });
});
