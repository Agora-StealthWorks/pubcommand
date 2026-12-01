import { describe, expect, it } from "vitest";
import { decidePublisher, nameInPublication, planAutoMap, publisherEvidence, type MapGuru, type MapLink, type MapPublication, type MapSnapshot } from "./auto-map-core";
import { editorsFirst, isContributorOnly, normalizeGuruRole } from "./guru-roles";
import { filterGurus, type GuruRow } from "./records-core";

const publishers = [
  { id: "ox", name: "The Oxford Group", feed: "FINPUB" },
  { id: "pa", name: "Paradigm Press", feed: "FINPUB" },
  { id: "nx", name: "NxtWave Research", feed: "FINPUB" },
  { id: "al", name: "Altimetry", feed: "FINPUB" },
];
const pub = (id: string, publisherId: string, extra: Partial<MapPublication> = {}): MapPublication => ({ id, name: `Letter ${id}`, aliases: [], publisherId, code: null, linkedCalendarPublicationId: null, listCodes: [], lists: [], ...extra });
const guru = (id: string, name: string, extra: Partial<MapGuru> = {}): MapGuru => ({ id, name, aliases: [], feed: "FINPUB", publisherId: null, publisherSource: null, isIgnored: false, ...extra });
const link = (guruId: string, publicationId: string, role = "contributor", source = "auto"): MapLink => ({ guruId, publicationId, role, source });
const snap = (s: Partial<MapSnapshot>): MapSnapshot => ({ gurus: [], publications: [], publishers, links: [], setupEditors: [], ...s });
/** A second guru on every publication, so the "only guru" rule stays out of the way. */
const crowd = (pubIds: string[]) => pubIds.map((id) => link("crowd", id));

describe("guru roles", () => {
  it("normalizes any role to editor or contributor", () => {
    expect(["lead", "co-editor", "Editor", "editor-in-chief", "Lead editor"].map(normalizeGuruRole)).toEqual(Array(5).fill("editor"));
    expect(["contributor", "analyst", "guest", "", null, undefined].map(normalizeGuruRole)).toEqual(Array(6).fill("contributor"));
  });

  it("contributor-only means links and no editor link; editors sort first", () => {
    expect(isContributorOnly(["contributor", "analyst"])).toBe(true);
    expect(isContributorOnly(["contributor", "lead"])).toBe(false);
    expect(isContributorOnly([])).toBe(false);
    expect(editorsFirst([{ name: "A", role: "contributor" }, { name: "B", role: "editor" }, { name: "C" }]).map((r) => r.name)).toEqual(["B", "A", "C"]);
  });

  it("the directory hides contributor-only gurus unless asked, and filters by role", () => {
    const row = (id: string, roles: ("editor" | "contributor")[]) =>
      ({ id, name: id, publications: roles.map((role, i) => ({ id: `${id}${i}`, name: "p", role })), contributorOnly: isContributorOnly(roles) }) as unknown as GuruRow;
    const rows = [row("ed", ["editor"]), row("co", ["contributor"]), row("both", ["editor", "contributor"]), row("none", [])];
    expect(filterGurus(rows, { role: "", contributors: false, unmapped: false }).map((r) => r.id)).toEqual(["ed", "both", "none"]);
    expect(filterGurus(rows, { role: "", contributors: true, unmapped: false })).toHaveLength(4);
    expect(filterGurus(rows, { role: "contributor", contributors: false, unmapped: false }).map((r) => r.id)).toEqual(["co", "both"]);
    expect(filterGurus(rows, { role: "editor", contributors: false, unmapped: false }).map((r) => r.id)).toEqual(["ed", "both"]);
    expect(filterGurus(rows, { role: "", contributors: false, unmapped: true }, new Set(["co", "none"])).map((r) => r.id)).toEqual(["none"]);
  });
});

describe("publisher rule: most links, editor links double", () => {
  const pubs = [pub("o1", "ox"), pub("o2", "ox"), pub("o3", "ox"), pub("p1", "pa"), pub("p2", "pa"), pub("n1", "nx")];
  const byId = new Map(pubs.map((p) => [p.id, p]));
  const pubById = new Map(publishers.map((p) => [p.id, p]));
  const ev = (links: { publicationId: string; role: string }[]) => publisherEvidence(links, byId, pubById);

  it("one publisher's publications → that publisher, even with one link", () => {
    expect(decidePublisher(ev([{ publicationId: "o1", role: "contributor" }]))).toEqual({ publisherId: "ox", reason: "single_publisher" });
  });

  it("several → the most links (Skousen: Oxford 3, Paradigm 2, NxtWave 1)", () => {
    const e = ev(["o1", "o2", "o3", "p1", "p2", "n1"].map((publicationId) => ({ publicationId, role: "contributor" })));
    expect(e.map((x) => [x.publisherId, x.weight])).toEqual([["ox", 3], ["pa", 2], ["nx", 1]]);
    expect(decidePublisher(e)).toEqual({ publisherId: "ox", reason: "most_links" });
  });

  it("3 / 2 / 2 → the top one (no majority needed)", () => {
    const e = ev(["o1", "o2", "o3", "p1", "p2"].map((publicationId) => ({ publicationId, role: "contributor" })).concat([{ publicationId: "n1", role: "editor" }]));
    expect(e.map((x) => [x.publisherId, x.weight])).toEqual([["ox", 3], ["pa", 2], ["nx", 2]]);
    expect(decidePublisher(e)).toEqual({ publisherId: "ox", reason: "most_links" });
  });

  it("a true tie goes to review; an editor link breaks it (counts double)", () => {
    const tie = ev([{ publicationId: "o1", role: "contributor" }, { publicationId: "o2", role: "contributor" }, { publicationId: "p1", role: "contributor" }, { publicationId: "p2", role: "contributor" }]);
    expect(decidePublisher(tie)).toEqual({ reason: "tie" });
    const weighted = ev([{ publicationId: "o1", role: "contributor" }, { publicationId: "o2", role: "contributor" }, { publicationId: "p1", role: "editor" }, { publicationId: "p2", role: "contributor" }]);
    expect(decidePublisher(weighted)).toEqual({ publisherId: "pa", reason: "most_links" });
  });

  it("a top publisher with fewer than 2 links goes to review", () => {
    // Paradigm: one editor link (weight 2) beats Oxford's one contributor link, but it is one link.
    expect(decidePublisher(ev([{ publicationId: "p1", role: "editor" }, { publicationId: "o1", role: "contributor" }]))).toEqual({ reason: "too_few_links" });
    expect(decidePublisher([])).toEqual({ reason: "no_links" });
  });
});

describe("role rule", () => {
  it("finds the guru's name in a publication name", () => {
    expect(nameInPublication({ name: "Ian King", aliases: [] }, ["Ian King's Profits Reserve"], [])).toBe(true);
    expect(nameInPublication({ name: "Mark Skousen", aliases: [] }, ["The Skousen Report"], [])).toBe(true);
    expect(nameInPublication({ name: "Mark Skousen", aliases: [] }, ["Skousen's Five Star Trader"], [])).toBe(true);
    // A common-word surname alone is not enough; nor a surname another guru on the publication shares.
    expect(nameInPublication({ name: "Alexander Green", aliases: [] }, ["Green Energy Report"], [])).toBe(false);
    expect(nameInPublication({ name: "Mark Skousen", aliases: [] }, ["The Skousen Report"], ["Jo Skousen"])).toBe(false);
    // Only as the first word or in the possessive.
    expect(nameInPublication({ name: "Ray Blanco", aliases: [] }, ["Daily Blanco Alerts"], [])).toBe(false);
  });

  it("upgrades auto contributor links (Setup editor, name, only guru) and never staff ones or downgrades", () => {
    const pubs = [pub("a", "ox", { name: "Alpha Letter" }), pub("b", "ox", { name: "The Skousen Report" }), pub("c", "ox", { name: "Solo Letter" }), pub("d", "ox", { name: "Staff Letter" }), pub("e", "ox", { name: "Busy Letter" })];
    const plan = planAutoMap(
      snap({
        gurus: [guru("g", "Mark Skousen", { publisherId: "ox" }), guru("h", "Other Person", { publisherId: "ox" }), guru("crowd", "Crowd Person", { publisherId: "ox" })],
        publications: pubs,
        links: [link("g", "a"), link("g", "b"), link("h", "c"), link("h", "d", "contributor", "staff"), link("h", "e", "editor"), ...crowd(["a", "b", "e"])],
        setupEditors: [{ guruId: "g", publicationId: "a", role: "co-editor" }],
      }),
    );
    expect(plan.roles.map((r) => [r.guruId, r.publicationId, r.reason]).sort()).toEqual([
      ["g", "a", "setup_editor"],
      ["g", "b", "name_in_publication"],
      ["h", "c", "only_guru"],
    ]);
  });

  it("a Setup contributor does not make the guru an editor", () => {
    const plan = planAutoMap(snap({ gurus: [guru("g", "Pat Doe", { publisherId: "ox" }), guru("crowd", "Crowd")], publications: [pub("a", "ox")], links: [link("g", "a"), ...crowd(["a"])], setupEditors: [{ guruId: "g", publicationId: "a", role: "contributor" }] }));
    expect(plan.roles).toEqual([]);
  });
});

describe("planAutoMap: publishers and curated", () => {
  const pubs = [pub("o1", "ox"), pub("o2", "ox"), pub("p1", "pa"), pub("p2", "pa")];

  it("never touches a guru with a publisher, one a person cleared, or an ignored one", () => {
    const plan = planAutoMap(
      snap({
        gurus: [guru("set", "A A", { publisherId: "pa" }), guru("cleared", "B B", { publisherSource: "staff" }), guru("ignored", "C C", { isIgnored: true }), guru("open", "D D")],
        publications: pubs,
        links: ["set", "cleared", "ignored", "open"].map((g) => link(g, "o1")).concat(crowd(["o1"])),
      }),
    );
    expect(plan.publishers.map((p) => p.guruId)).toEqual(["open"]);
    expect(plan.publishers[0]).toMatchObject({ publisherId: "ox", source: "auto", reason: "single_publisher" });
  });

  it("uses an upgraded role when weighing publishers", () => {
    // Only guru on p1 → editor (weight 2) + p2 contributor = 3 vs Oxford 2.
    const plan = planAutoMap(snap({ gurus: [guru("g", "Pat Doe"), guru("crowd", "Crowd", { publisherId: "ox" })], publications: pubs, links: [link("g", "o1"), link("g", "o2"), link("g", "p1"), link("g", "p2"), ...crowd(["o1", "o2", "p2"])] }));
    expect(plan.publishers[0]).toMatchObject({ guruId: "g", publisherId: "pa", reason: "most_links" });
  });

  it("applies a curated publisher only when uncontradicted and the publisher exists", () => {
    const curated = [
      { name: "Joel Litman", publisher: "Altimetry" },
      { name: "Tie Person", publisher: "Altimetry" },
      { name: "Weak Person", publisher: "Paradigm Press" },
      { name: "Nobody Here", aliases: ["N. Here"], publisher: "Missing House" },
    ];
    const plan = planAutoMap(
      snap({
        gurus: [guru("joel", "Joel Litman"), guru("tie", "Tie Person"), guru("weak", "Weak Person"), guru("nobody", "N. Here"), guru("crowd", "Crowd", { publisherId: "ox" })],
        publications: pubs,
        links: [
          // tie: Oxford 2 vs Paradigm 2 → no majority for anyone → curated Altimetry applies.
          link("tie", "o1"), link("tie", "o2"), link("tie", "p1"), link("tie", "p2"),
          // weak: one editor link at Oxford (weight 2) + one Paradigm contributor (1): too few links, Oxford holds the
          // majority, so curated Paradigm is contradicted.
          link("weak", "o1", "editor"), link("weak", "p1"),
          ...crowd(["o1", "o2", "p1", "p2"]),
        ],
      }),
      curated,
    );
    expect(plan.publishers.map((p) => [p.guruId, p.publisherId, p.source]).sort()).toEqual([["joel", "al", "curated"], ["tie", "al", "curated"]]);
    expect(plan.reviewGurus.map((r) => [r.guruId, r.reason]).sort()).toEqual([["crowd", "no_links"], ["nobody", "curated_publisher_missing"], ["weak", "curated_contradicted"]].filter(([g]) => g !== "crowd"));
    expect(plan.reviewGurus.find((r) => r.guruId === "weak")?.suggestion).toMatchObject({ publisherId: "pa", source: "curated" });
  });

  it("links win over a curated suggestion that disagrees (counted, not applied)", () => {
    const plan = planAutoMap(snap({ gurus: [guru("g", "Joel Litman"), guru("crowd", "Crowd", { publisherId: "ox" })], publications: pubs, links: [link("g", "o1"), ...crowd(["o1"])] }), [{ name: "Joel Litman", publisher: "Altimetry" }]);
    expect(plan.publishers[0]).toMatchObject({ publisherId: "ox", source: "auto" });
    expect(plan.curatedOverridden).toBe(1);
  });
});

describe("planAutoMap: pub codes", () => {
  it("sets the one list code; leaves several, none, Setup-linked and clashes for review", () => {
    const plan = planAutoMap(
      snap({
        publications: [
          pub("one", "ox", { listCodes: ["xai", "XAI "] }),
          pub("two", "ox", { listCodes: ["AAA", "BBB"] }),
          pub("none", "ox"),
          pub("setup", "ox", { listCodes: ["SET"], linkedCalendarPublicationId: "cal" }),
          pub("taken", "ox", { listCodes: ["TPU"] }),
          pub("has", "ox", { code: "TPU" }),
          pub("twinA", "pa", { listCodes: ["DUP"] }),
          pub("twinB", "pa", { listCodes: ["DUP"] }),
          pub("otherPublisher", "nx", { listCodes: ["TPU"] }),
        ],
      }),
    );
    expect(plan.codes.map((c) => [c.publicationId, c.code]).sort()).toEqual([["one", "XAI"], ["otherPublisher", "TPU"]]);
    expect(Object.fromEntries(plan.reviewPublications.map((r) => [r.publicationId, r.reason]))).toEqual({
      two: "several_codes", none: "no_list_codes", setup: "setup_linked", taken: "code_clash", twinA: "code_clash", twinB: "code_clash",
    });
  });
});
