import { describe, expect, it } from "vitest";
import {
  autoLinksFromPublication, buildRegistryIndex, cascadeOptions, checkNewPromoLinks, handoffLinks, NEW_PROMO_LINK_ERRORS, normalizeName, normalizePubCode, pickerOptions, publicationFromCreativeCode, registryForOrg, resolveGurus, resolvePromoType,
  resolvePublication, resolvePublisher, retiredNamesOf, type RegistryIndex,
} from "./registry-core";

/** The Publications registry as the promo record sees it: matching, cascading options, auto-links and type order. */

const index: RegistryIndex = buildRegistryIndex({
  publishers: [
    { id: "pub-oxford", name: "The Oxford Club", type: "INTERNAL", domains: ["oxfordclub.com"], linkedOrganizationId: "org-oxford", organizationName: "Oxford Club LLC" },
    { id: "pub-banyan", name: "Banyan Hill", type: "COMPETITOR", domains: ["banyanhill.com"], linkedOrganizationId: null },
    { id: "pub-stans", name: "Stansberry & Associates", type: "COMPETITOR", domains: [], linkedOrganizationId: null },
    // Two publishers share a name: only the organization or a domain can tell them apart.
    { id: "pub-twin-a", name: "Twin Research", type: "COMPETITOR", domains: ["twin-a.com"], linkedOrganizationId: "org-a" },
    { id: "pub-twin-b", name: "Twin Research", type: "COMPETITOR", domains: ["twin-b.com"], linkedOrganizationId: null },
    { id: "grp-agora", name: "Agora", type: "GROUP", domains: [], linkedOrganizationId: null },
  ],
  publications: [
    { id: "pc-tpu", publisherId: "pub-oxford", name: "The Prosperity Update", aliases: ["Prosperity Update Daily"], code: "TPU", funnel: "front_end", guruIds: ["g-alex"] },
    { id: "pc-awn", publisherId: "pub-oxford", name: "Alpha Wealth Network", aliases: [], code: "AWN", funnel: "back_end", guruIds: ["g-alex", "g-karim"] },
    { id: "pc-sov", publisherId: "pub-banyan", name: "Sovereign Investor", aliases: [], code: "SOV", funnel: null, guruIds: [] },
    // The same name at two publishers.
    { id: "pc-daily-ox", publisherId: "pub-oxford", name: "Daily Edge", aliases: [], code: null, funnel: null, guruIds: [] },
    { id: "pc-daily-bh", publisherId: "pub-banyan", name: "Daily Edge", aliases: [], code: "DEB", funnel: null, guruIds: [] },
  ],
  gurus: [
    { id: "g-alex", name: "Alexander Green", aliases: ["Alex Green"], publisherId: "pub-oxford", publicationIds: ["pc-tpu", "pc-awn"] },
    { id: "g-karim", name: "Karim Rahemtulla", aliases: [], publisherId: "pub-oxford", publicationIds: ["pc-awn"] },
    { id: "g-ted", name: "Ted Bauman", aliases: [], publisherId: "pub-banyan", publicationIds: [] },
    { id: "g-jim-a", name: "Jim Smith", aliases: [], publisherId: "pub-oxford", publicationIds: ["pc-tpu"] },
    { id: "g-jim-b", name: "Jim Smith", aliases: [], publisherId: "pub-banyan", publicationIds: [] },
  ],
});

describe("normalizing names and codes", () => {
  it("ignores case, a leading 'the', punctuation and & vs and", () => {
    expect(normalizeName("The Oxford Club")).toBe("oxford club");
    expect(normalizeName("  oxford-club. ")).toBe("oxford club");
    expect(normalizeName("Stansberry & Associates")).toBe(normalizeName("stansberry and associates"));
    expect(normalizeName("Café")).toBe("cafe");
    expect(normalizePubCode(" tpu-1 ")).toBe("TPU1");
  });
});

describe("resolving promo text to the registry", () => {
  it("matches a publisher by name or its organization's name, never by a partial name", () => {
    expect(resolvePublisher(index, "oxford club")).toMatchObject({ status: "linked", id: "pub-oxford" });
    expect(resolvePublisher(index, "Oxford Club, LLC")).toMatchObject({ status: "linked", id: "pub-oxford" });
    expect(resolvePublisher(index, "stansberry and associates").id).toBe("pub-stans");
    expect(resolvePublisher(index, "Oxford")).toMatchObject({ status: "unmatched", id: null });
    expect(resolvePublisher(index, "  ")).toMatchObject({ status: "empty", id: null });
  });

  it("leaves an ambiguous publisher unlinked, unless the organization or a domain tells", () => {
    const r = resolvePublisher(index, "Twin Research");
    expect(r).toMatchObject({ status: "ambiguous", id: null });
    expect(r.candidates.map((c) => c.id).sort()).toEqual(["pub-twin-a", "pub-twin-b"]);
    expect(resolvePublisher(index, "Twin Research", { orgId: "org-a" }).id).toBe("pub-twin-a");
    expect(resolvePublisher(index, "Twin Research", { domains: ["twin-b.com"] }).id).toBe("pub-twin-b");
    expect(resolvePublisher(index, "banyanhill.com").id).toBe("pub-banyan");
  });

  it("matches a publication by pub code, name or alias, inside the publisher when known", () => {
    expect(resolvePublication(index, "tpu").id).toBe("pc-tpu");
    expect(resolvePublication(index, "Prosperity Update Daily").id).toBe("pc-tpu");
    expect(resolvePublication(index, "the prosperity update").id).toBe("pc-tpu");
    expect(resolvePublication(index, "Daily Edge")).toMatchObject({ status: "ambiguous", id: null });
    expect(resolvePublication(index, "Daily Edge", "pub-banyan").id).toBe("pc-daily-bh");
    // A match under another publisher is a conflict, never a cross-link.
    expect(resolvePublication(index, "SOV", "pub-oxford")).toMatchObject({ status: "ambiguous", id: null });
    expect(resolvePublication(index, "Nothing Like It")).toMatchObject({ status: "unmatched", id: null });
  });

  it("matches gurus by name or alias and narrows a shared name by publication, then publisher", () => {
    const [alex, jim, nobody] = resolveGurus(index, ["alex green", "Jim Smith", "Somebody Else", "Alex Green"]);
    expect(alex!.resolution.id).toBe("g-alex");
    expect(jim!.resolution).toMatchObject({ status: "ambiguous", id: null });
    expect(nobody!.resolution.status).toBe("unmatched");
    expect(resolveGurus(index, ["Alex Green", "alex green"])).toHaveLength(1);
    expect(resolveGurus(index, ["Jim Smith"], { publicationId: "pc-tpu" })[0]!.resolution.id).toBe("g-jim-a");
    expect(resolveGurus(index, ["Jim Smith"], { publisherId: "pub-banyan" })[0]!.resolution.id).toBe("g-jim-b");
  });
});

describe("auto-links from a publication", () => {
  it("brings the publisher, and the guru only when the publication has exactly one", () => {
    expect(autoLinksFromPublication(index, "pc-tpu")).toEqual({ publisherId: "pub-oxford", guruIds: ["g-alex"], suggestedGuruIds: [] });
    expect(autoLinksFromPublication(index, "pc-awn")).toEqual({ publisherId: "pub-oxford", guruIds: [], suggestedGuruIds: ["g-alex", "g-karim"] });
    expect(autoLinksFromPublication(index, "pc-sov")).toEqual({ publisherId: "pub-banyan", guruIds: [], suggestedGuruIds: [] });
    expect(autoLinksFromPublication(index, "missing")).toEqual({ publisherId: null, guruIds: [], suggestedGuruIds: [] });
  });

  it("brings the only editor of a publication with several gurus", () => {
    const withEditor = buildRegistryIndex({
      publishers: index.publishers,
      publications: index.publications.map((p) => (p.id === "pc-awn" ? { ...p, editorIds: ["g-karim"] } : p)),
      gurus: index.gurus,
    });
    expect(autoLinksFromPublication(withEditor, "pc-awn")).toEqual({ publisherId: "pub-oxford", guruIds: ["g-karim"], suggestedGuruIds: ["g-alex"] });
  });
});

describe("a new promo needs a publisher and a guru (checkNewPromoLinks)", () => {
  it("refuses without a publisher, or without a guru", () => {
    expect(checkNewPromoLinks(index, {})).toEqual({ ok: false, error: NEW_PROMO_LINK_ERRORS.publisher });
    expect(checkNewPromoLinks(index, { publisherId: "unknown", guruIds: ["g-alex"] })).toEqual({ ok: false, error: NEW_PROMO_LINK_ERRORS.publisher });
    expect(checkNewPromoLinks(index, { publisherId: "pub-oxford" })).toEqual({ ok: false, error: NEW_PROMO_LINK_ERRORS.guru });
    expect(checkNewPromoLinks(index, { publisherId: "pub-oxford", guruIds: ["not-a-guru"] })).toEqual({ ok: false, error: NEW_PROMO_LINK_ERRORS.guru });
    // Several gurus and no editor: a person picks.
    expect(checkNewPromoLinks(index, { publicationId: "pc-awn" })).toEqual({ ok: false, error: NEW_PROMO_LINK_ERRORS.guru });
  });

  it("a publication brings its publisher and its only guru; chosen gurus win", () => {
    expect(checkNewPromoLinks(index, { publicationId: "pc-tpu" })).toEqual({ ok: true, links: { publisherId: "pub-oxford", publicationId: "pc-tpu", guruIds: ["g-alex"] } });
    expect(checkNewPromoLinks(index, { publisherId: "pub-banyan", publicationId: "pc-tpu", guruIds: ["g-ted", "g-ted"] })).toEqual({ ok: true, links: { publisherId: "pub-oxford", publicationId: "pc-tpu", guruIds: ["g-ted"] } });
    expect(checkNewPromoLinks(index, { publisherId: "pub-banyan", guruIds: ["g-ted"] })).toEqual({ ok: true, links: { publisherId: "pub-banyan", publicationId: null, guruIds: ["g-ted"] } });
  });
});

describe("cascading options", () => {
  const ids = (list: { id: string }[]) => list.map((o) => o.id).sort();

  it("offers every publisher (not groups), publication and guru with nothing chosen", () => {
    const o = cascadeOptions(index, {});
    expect(ids(o.publishers)).not.toContain("grp-agora");
    expect(o.publications).toHaveLength(5);
    expect(o.gurus).toHaveLength(5);
    expect(o.publications.find((p) => p.id === "pc-tpu")!.label).toBe("The Prosperity Update (TPU)");
  });

  it("a publisher limits publications and gurus to its own", () => {
    const o = cascadeOptions(index, { publisherId: "pub-banyan" });
    expect(ids(o.publications)).toEqual(["pc-daily-bh", "pc-sov"]);
    expect(ids(o.gurus)).toEqual(["g-jim-b", "g-ted"]);
  });

  it("a publication sets its publisher and limits gurus to those linked to it", () => {
    const o = cascadeOptions(index, { publisherId: "pub-banyan", publicationId: "pc-awn" });
    expect(o.selection).toEqual({ publisherId: "pub-oxford", publicationId: "pc-awn", guruId: "" });
    expect(ids(o.gurus)).toEqual(["g-alex", "g-karim"]);
    expect(ids(o.publications)).toEqual(["pc-awn", "pc-daily-ox", "pc-tpu"]);
  });

  it("a guru limits publications to its own and publishers to its publishers", () => {
    const o = cascadeOptions(index, { guruId: "g-karim" });
    expect(ids(o.publications)).toEqual(["pc-awn"]);
    expect(ids(o.publishers)).toEqual(["pub-oxford"]);
  });

  it("keeps only records in scope, but always the selected one; unknown ids are dropped", () => {
    const o = cascadeOptions(index, { publicationId: "pc-sov" }, { publisherIds: new Set(["pub-oxford"]), publicationIds: new Set(["pc-tpu"]), guruIds: new Set(["g-alex"]) });
    expect(ids(o.publishers)).toEqual(["pub-banyan", "pub-oxford"]);
    expect(ids(o.publications)).toEqual(["pc-sov"]);
    expect(cascadeOptions(index, { publisherId: "nope", publicationId: "nope", guruId: "nope" }).selection).toEqual({ publisherId: "", publicationId: "", guruId: "" });
  });

  it("the record pickers search names and codes, and keep what is selected", () => {
    const o = pickerOptions(index, { publisherId: "pub-oxford", guruIds: ["g-karim"] }, "alex");
    expect(ids(o.gurus)).toEqual(["g-alex", "g-karim"]);
    expect(ids(pickerOptions(index, {}, "awn").publications)).toEqual(["pc-awn"]);
    const capped = pickerOptions(index, {}, "", 2);
    expect(capped.truncated).toBe(true);
    expect(capped.gurus).toHaveLength(2);
  });
});

describe("promo type resolution order", () => {
  const promo = (bucket: string | null, bucketSource: string | null, promoType: string | null = null) => ({ bucket, bucketSource, promoType });

  it("staff override → publication funnel → promo type → Jev → unknown", () => {
    expect(resolvePromoType(promo("back_end", "staff", "Front-end"), "front_end")).toEqual({ bucket: "back_end", source: "staff" });
    expect(resolvePromoType(promo("back_end", "jev", "Backend"), "front_end")).toEqual({ bucket: "front_end", source: "publication" });
    expect(resolvePromoType(promo(null, null, "Backend VSL"), null)).toEqual({ bucket: "back_end", source: "promo_type" });
    expect(resolvePromoType(promo("front_end", "jev"), null)).toEqual({ bucket: "front_end", source: "jev" });
    expect(resolvePromoType(promo(null, null), null)).toEqual({ bucket: null, source: null });
  });

  it("re-resolves what the publication decided once its funnel goes, and treats an unsourced bucket as a person's", () => {
    expect(resolvePromoType(promo("front_end", "publication"), null)).toEqual({ bucket: null, source: null });
    expect(resolvePromoType(promo("front_end", "publication", "Mega-Bundle"), null)).toEqual({ bucket: "back_end", source: "promo_type" });
    expect(resolvePromoType(promo("back_end", null), "front_end")).toEqual({ bucket: "back_end", source: "staff" });
  });
});

describe("what an organization may see", () => {
  const withHidden = buildRegistryIndex({
    publishers: [...index.publishers.map((p) => (p.id === "pub-banyan" ? { ...p, hideFromOtherOrgs: true, linkedOrganizationId: "org-banyan" } : p))],
    publications: index.publications,
    gurus: index.gurus,
  });

  it("leaves out another organization's hidden publisher, its publications and its only-there gurus", () => {
    const view = registryForOrg(withHidden, "org-oxford");
    expect(view.publisherById.has("pub-banyan")).toBe(false);
    expect(view.publicationById.has("pc-sov")).toBe(false);
    expect(view.guruById.has("g-ted")).toBe(false);
    expect(view.guruById.has("g-alex")).toBe(true);
    expect(cascadeOptions(view, { publisherId: "pub-banyan" }).publishers.map((p) => p.id)).not.toContain("pub-banyan");
    expect(resolvePublisher(view, "Banyan Hill").id).toBeNull();
  });

  it("the linked organization and the console still see it", () => {
    expect(registryForOrg(withHidden, "org-banyan").publisherById.has("pub-banyan")).toBe(true);
    expect(registryForOrg(withHidden, null).publisherById.has("pub-banyan")).toBe(true);
  });
});

describe("publication from a creative code", () => {
  const coded = buildRegistryIndex({
    publishers: index.publishers,
    publications: [
      ...index.publications,
      { id: "pc-awn1", publisherId: "pub-oxford", name: "Alpha Wealth Network Pro", aliases: [], code: "AWN1", funnel: "back_end", guruIds: [] },
    ],
    gurus: index.gurus,
  });

  it("takes the longest pub code the creative code starts with, within the given publishers only", () => {
    expect(publicationFromCreativeCode(coded, "AWN1XA123", ["pub-oxford"])).toBe("pc-awn1");
    expect(publicationFromCreativeCode(coded, "AWNXA123", ["pub-oxford"])).toBe("pc-awn");
    expect(publicationFromCreativeCode(coded, "SOVXA1", ["pub-oxford"])).toBeNull();
    expect(publicationFromCreativeCode(coded, "SOVXA1", [])).toBeNull();
  });
});

describe("picker search", () => {
  it("matches aliases too", () => {
    expect(pickerOptions(index, {}, "prosperity update daily").publications.map((p) => p.id)).toEqual(["pc-tpu"]);
  });
});

describe("own name beats another publication's alias", () => {
  it("an umbrella product that lists what it includes as aliases does not block the real publication", () => {
    const umbrella = buildRegistryIndex({
      publishers: index.publishers,
      publications: [...index.publications, { id: "pc-all", publisherId: "pub-oxford", name: "All Access", aliases: ["The Prosperity Update", "Alpha Wealth Network"], code: "ALL", funnel: "back_end", guruIds: [] }],
      gurus: index.gurus,
    });
    expect(resolvePublication(umbrella, "The Prosperity Update").id).toBe("pc-tpu");
    expect(resolvePublication(umbrella, "Alpha Wealth Network", "pub-oxford").id).toBe("pc-awn");
  });
});

describe("guru context beats a namesake", () => {
  it("the promo's own guru matched by alias wins over another publisher's guru matched by name", () => {
    const g = buildRegistryIndex({
      publishers: index.publishers,
      publications: index.publications,
      gurus: [...index.gurus, { id: "g-alexg", name: "Alex Green", aliases: [], publisherId: "pub-banyan", publicationIds: [] }],
    });
    expect(resolveGurus(g, ["Alex Green"], { publisherId: "pub-oxford" })[0]!.resolution.id).toBe("g-alex");
    expect(resolveGurus(g, ["Alex Green"])[0]!.resolution.id).toBe("g-alexg");
  });
});

describe("contributors are not offered as gurus", () => {
  it("leaves contributor-only gurus out of menus and text matching", () => {
    const withHelper = buildRegistryIndex({
      publishers: index.publishers,
      publications: index.publications,
      gurus: [...index.gurus, { id: "g-helper", name: "Sam Helper", aliases: [], publisherId: "pub-oxford", publicationIds: [], contributorOnly: true }],
    });
    expect(cascadeOptions(withHelper, {}).gurus.map((g) => g.id)).not.toContain("g-helper");
    expect(cascadeOptions(withHelper, { publisherId: "pub-oxford" }).gurus.map((g) => g.id)).not.toContain("g-helper");
    expect(pickerOptions(withHelper, {}, "sam").gurus).toEqual([]);
    expect(resolveGurus(withHelper, ["Sam Helper"])[0]!.resolution.id).toBeNull();
  });
});

describe("hand-off links (Intel and iSpy promos sent to the Analyzer)", () => {
  it("keeps known ids, and links experts only among the publisher's own gurus", () => {
    // "Jim Smith" is a guru at Oxford and at Banyan: Banyan's promo links Banyan's.
    expect(handoffLinks(index, { publisherId: "pub-banyan", experts: ["Jim Smith", "Alex Green", "Nobody"] })).toEqual({
      publisherId: "pub-banyan",
      publicationId: null,
      guruIds: ["g-jim-b"],
      unmatchedExperts: [{ name: "Alex Green", candidates: [] }, { name: "Nobody", candidates: [] }],
    });
    expect(handoffLinks(index, { publisherId: "pub-oxford", publicationId: "pc-awn", experts: ["Alex Green"] })).toEqual({ publisherId: "pub-oxford", publicationId: "pc-awn", guruIds: ["g-alex"], unmatchedExperts: [] });
  });

  it("a publication alone brings its publisher and its only guru; one under another publisher is dropped", () => {
    expect(handoffLinks(index, { publicationId: "pc-tpu" })).toEqual({ publisherId: "pub-oxford", publicationId: "pc-tpu", guruIds: ["g-alex"], unmatchedExperts: [] });
    expect(handoffLinks(index, { publisherId: "pub-banyan", publicationId: "pc-tpu", experts: [] })).toEqual({ publisherId: "pub-banyan", publicationId: null, guruIds: [], unmatchedExperts: [] });
  });

  it("links no guru without a publisher, and nothing from unknown ids", () => {
    expect(handoffLinks(index, { publisherId: "nope", publicationId: "nope", experts: ["Alexander Green"] })).toEqual({ publisherId: null, publicationId: null, guruIds: [], unmatchedExperts: [{ name: "Alexander Green", candidates: [] }] });
  });

  it("named experts that all miss link no guru: never the publication's default editor in their place", () => {
    expect(handoffLinks(index, { publicationId: "pc-tpu", experts: ["Somebody Else"] })).toEqual({ publisherId: "pub-oxford", publicationId: "pc-tpu", guruIds: [], unmatchedExperts: [{ name: "Somebody Else", candidates: [] }] });
    // Blank names are not experts: the publication's guru still comes in.
    expect(handoffLinks(index, { publicationId: "pc-tpu", experts: ["  "] }).guruIds).toEqual(["g-alex"]);
  });
});

describe("brand names and old names resolve to a publisher", () => {
  const withBrands = buildRegistryIndex({
    publishers: [
      { id: "pub-oxford", name: "The Oxford Group", type: "INTERNAL", domains: [], linkedOrganizationId: "org-oxford" },
      { id: "pub-banyan", name: "Banyan Hill Publishing", type: "COMPETITOR", domains: ["banyanhill.com"], linkedOrganizationId: null },
      { id: "pub-hidden", name: "Hidden House", type: "COMPETITOR", domains: [], linkedOrganizationId: "org-h", hideFromOtherOrgs: true },
      { id: "pub-other", name: "Other House", type: "COMPETITOR", domains: [], linkedOrganizationId: null },
    ],
    publications: [],
    gurus: [],
    brands: [
      { id: "b-club", name: "The Oxford Club", aliases: ["Oxford Club Intl"], publisherId: "pub-oxford" },
      { id: "b-mm", name: "Money and Markets", aliases: [], publisherId: "pub-banyan" },
      // Brands of two publishers share a name: nothing tells them apart.
      { id: "b-twin-1", name: "Daily Wealth", aliases: [], publisherId: "pub-banyan" },
      { id: "b-twin-2", name: "Daily Wealth", aliases: [], publisherId: "pub-other" },
      { id: "b-hidden", name: "Secret Letter", aliases: [], publisherId: "pub-hidden" },
      // A brand with another publisher's own name never beats that publisher.
      { id: "b-self", name: "Other House", aliases: [], publisherId: "pub-banyan" },
    ],
    retired: [
      { names: ["Monument Traders Alliance", "MTA"], publisherId: "pub-oxford" },
      { names: ["Old Hidden Name"], publisherId: "pub-hidden" },
      { names: ["Twice Merged"], publisherId: "pub-banyan" },
      { names: ["twice merged"], publisherId: "pub-other" },
    ],
  });

  it("a brand name or alias names its publisher", () => {
    expect(resolvePublisher(withBrands, "Oxford Club")).toMatchObject({ status: "linked", id: "pub-oxford" });
    expect(resolvePublisher(withBrands, "oxford club intl.")).toMatchObject({ status: "linked", id: "pub-oxford" });
    expect(resolvePublisher(withBrands, "Money & Markets")).toMatchObject({ status: "linked", id: "pub-banyan" });
    // Exact only: never a partial name.
    expect(resolvePublisher(withBrands, "Money")).toMatchObject({ status: "unmatched", id: null });
  });

  it("a publisher's own name comes before a brand's", () => {
    expect(resolvePublisher(withBrands, "Other House").id).toBe("pub-other");
  });

  it("brands of different publishers with one name are ambiguous, unless the domain tells", () => {
    const r = resolvePublisher(withBrands, "Daily Wealth");
    expect(r.status).toBe("ambiguous");
    expect(r.candidates.map((c) => c.id).sort()).toEqual(["pub-banyan", "pub-other"]);
    expect(resolvePublisher(withBrands, "Daily Wealth", { domains: ["banyanhill.com"] }).id).toBe("pub-banyan");
  });

  it("an old name of a merged or folded publisher names the publisher it ended up in", () => {
    expect(resolvePublisher(withBrands, "Monument Traders Alliance")).toMatchObject({ status: "linked", id: "pub-oxford" });
    expect(resolvePublisher(withBrands, "mta").id).toBe("pub-oxford");
    expect(resolvePublisher(withBrands, "Twice Merged").status).toBe("ambiguous");
  });

  it("brands and old names of a hidden publisher are hidden with it", () => {
    expect(resolvePublisher(withBrands, "Secret Letter").id).toBe("pub-hidden");
    const view = registryForOrg(withBrands, "org-oxford");
    expect(resolvePublisher(view, "Secret Letter").status).toBe("unmatched");
    expect(resolvePublisher(view, "Old Hidden Name").status).toBe("unmatched");
    expect(resolvePublisher(registryForOrg(withBrands, "org-h"), "Secret Letter").id).toBe("pub-hidden");
  });
});

describe("old names of merged records (retiredNamesOf)", () => {
  const live = new Set(["pub-keep", "pub-other"]);
  const brands = new Map([["b-live", "pub-other"]]);

  it("a removed brand with no pointer follows its folded publisher (\"Make it a brand of…\")", () => {
    const out = retiredNamesOf({
      livePublisherIds: live,
      liveBrandPublisher: brands,
      removed: [
        { kind: "publisher", id: "pub-folded", name: "Folded Publishing", aliases: [] },
        { kind: "brand", id: "b-money", name: "Money and Markets", aliases: ["M&M"], ownerPublisherId: "pub-folded" },
        { kind: "brand", id: "b-orphan", name: "Orphan Brand", aliases: [], ownerPublisherId: "pub-gone" },
      ],
      pointers: [{ kind: "publisher", fromId: "pub-folded", intoId: "pub-keep" }],
    });
    expect(out).toContainEqual({ names: ["Money and Markets", "M&M"], publisherId: "pub-keep" });
    // A brand whose publisher was simply removed (no pointer) has no successor.
    expect(out.some((r) => r.names.includes("Orphan Brand"))).toBe(false);
  });

  it("follows merge chains to a live publisher or a live brand's publisher", () => {
    const out = retiredNamesOf({
      livePublisherIds: live,
      liveBrandPublisher: brands,
      removed: [
        { kind: "publisher", id: "pub-a", name: "Alpha Press", aliases: ["AP"] },
        { kind: "publisher", id: "pub-b", name: "Beta Press", aliases: [] },
        { kind: "brand", id: "b-old", name: "Old Brand", aliases: [] },
        { kind: "publisher", id: "pub-folded", name: "Folded Press", aliases: [] },
      ],
      pointers: [
        { kind: "publisher", fromId: "pub-a", intoId: "pub-b" },
        { kind: "publisher", fromId: "pub-b", intoId: "pub-keep" },
        { kind: "brand", fromId: "b-old", intoId: "b-live" },
        { kind: "publisher", fromId: "pub-folded", intoId: "pub-other" },
      ],
    });
    expect(out).toEqual([
      { names: ["Alpha Press", "AP"], publisherId: "pub-keep" },
      { names: ["Beta Press"], publisherId: "pub-keep" },
      { names: ["Old Brand"], publisherId: "pub-other" },
      { names: ["Folded Press"], publisherId: "pub-other" },
    ]);
  });

  it("never guesses: no pointer, a dead end or a loop has no successor", () => {
    const out = retiredNamesOf({
      livePublisherIds: live,
      liveBrandPublisher: brands,
      removed: [
        { kind: "publisher", id: "pub-removed", name: "Just Removed", aliases: [] },
        { kind: "publisher", id: "pub-x", name: "Loop X", aliases: [] },
        { kind: "publisher", id: "pub-y", name: "Loop Y", aliases: [] },
        { kind: "publisher", id: "pub-dead", name: "Dead End", aliases: [] },
      ],
      pointers: [
        { kind: "publisher", fromId: "pub-x", intoId: "pub-y" },
        { kind: "publisher", fromId: "pub-y", intoId: "pub-x" },
        { kind: "publisher", fromId: "pub-dead", intoId: "pub-removed" },
      ],
    });
    expect(out).toEqual([]);
  });
});
