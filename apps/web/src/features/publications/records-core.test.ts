import { describe, expect, it } from "vitest";
import { canonSearch, countMap, filterRecords, guruNames, mainEditorId, parseRecordFilters, promoHref, recordsHref, sumOver, type PublisherRow } from "./records-core";

const row = (over: Partial<PublisherRow>): PublisherRow => ({
  niches: [over.feed ?? "FINPUB"],
  kind: "publisher", id: "a", name: "X", aliases: [], codes: [], feed: "FINPUB", type: "INTERNAL", types: ["INTERNAL"], publisherIds: ["a"], org: null,
  parent: null, domains: [], counts: { emails: 0, promos: 0 }, ...over,
});

describe("publication records (pure)", () => {
  it("lists a group with several niches under each feed filter", () => {
    const agora = row({ id: "g", name: "Agora", type: "GROUP", niches: ["FINPUB", "HEALTH"] });
    const health = parseRecordFilters({ feed: "HEALTH" });
    expect(filterRecords([agora, row({})], health).map((r) => r.id)).toEqual(["g"]);
    expect(filterRecords([agora], parseRecordFilters({ feed: "FINPUB" })).map((r) => r.id)).toEqual(["g"]);
  });

  it("picks a publication's main editor: the Setup lead, else an editor, never a contributor", () => {
    const zoe = { guruId: "z", name: "Zoe", role: "editor" as const };
    const amy = { guruId: "a", name: "Amy", role: "contributor" as const };
    const bob = { guruId: "b", name: "Bob", role: "editor" as const };
    expect(mainEditorId([])).toBeNull();
    // Contributors never count as gurus: only contributors → none ("—"), even when named lead.
    expect(mainEditorId([amy])).toBeNull();
    expect(mainEditorId([amy], ["a"])).toBeNull();
    expect(mainEditorId([amy, zoe], ["a"])).toBe("z");
    expect(mainEditorId([zoe, amy, bob])).toBe("b");
    expect(mainEditorId([zoe, amy, bob], ["z"])).toBe("z");
    // A lead who is not linked to the publication is ignored.
    expect(mainEditorId([amy, bob], ["z"])).toBe("b");
  });

  it("parses filters: all feeds by default, unknown values dropped", () => {
    expect(parseRecordFilters({})).toEqual({ q: "", feed: "", publisher: "", type: "", linked: "" });
    expect(parseRecordFilters({ q: " oxford ", feed: "health", type: "competitor", linked: "yes", publisher: "nope" })).toEqual({ q: "oxford", feed: "HEALTH", publisher: "", type: "COMPETITOR", linked: "yes" });
    expect(parseRecordFilters({ linked: "maybe" }).linked).toBe("");
  });

  it("filters by search (name, alias, code), feed, publisher, type and link; sorts by name", () => {
    const rows = [
      row({ id: "1", name: "The Oxford Club", codes: ["OXC"], org: { id: "o", name: "Oxford", slug: "ox" } }),
      row({ id: "2", name: "Banyan Hill", aliases: ["banyanhill.com"], feed: "HEALTH", type: "COMPETITOR", types: ["COMPETITOR"], publisherIds: ["2"] }),
      row({ id: "3", name: "agora financial", publisherIds: ["3"] }),
    ];
    const f = parseRecordFilters({});
    expect(filterRecords(rows, f).map((r) => r.id)).toEqual(["3", "2", "1"]);
    expect(filterRecords(rows, { ...f, q: "oxford club" }).map((r) => r.id)).toEqual(["1"]);
    expect(filterRecords(rows, { ...f, q: "oxc" }).map((r) => r.id)).toEqual(["1"]);
    expect(filterRecords(rows, { ...f, q: "banyanhill" }).map((r) => r.id)).toEqual(["2"]);
    expect(filterRecords(rows, { ...f, feed: "HEALTH" }).map((r) => r.id)).toEqual(["2"]);
    expect(filterRecords(rows, { ...f, type: "COMPETITOR" }).map((r) => r.id)).toEqual(["2"]);
    expect(filterRecords(rows, { ...f, linked: "yes" }).map((r) => r.id)).toEqual(["1"]);
    expect(filterRecords(rows, { ...f, linked: "no" }).map((r) => r.id).sort()).toEqual(["2", "3"]);
    expect(filterRecords(rows, { ...f, publisher: "3" }).map((r) => r.id)).toEqual(["3"]);
  });

  it("builds links, counts and the guru name rule", () => {
    expect(recordsHref("/publications/gurus", { ...parseRecordFilters({}), q: "a b" }, { feed: "FINPUB" })).toBe("/publications/gurus?q=a+b&feed=FINPUB");
    expect(canonSearch("The A&B, Report")).toBe("aandbreport");
    const m = countMap([{ key: "a", n: 2 }, { key: null, n: 9 }, { key: "a", n: 1 }, { key: "b", n: 4 }]);
    expect(m.get("a")).toBe(3);
    expect(sumOver(m, ["a", "b", "a", "c"])).toBe(7);
    expect(guruNames({ name: " Joe ", aliases: ["Joe", "", "J. Smith"] })).toEqual(["Joe", "J. Smith"]);
  });

  it("opens a promo in the console, the market view, or its organization's app", () => {
    const org = (slug: string, path: string) => `https://${slug}.example.com${path}`;
    expect(promoHref({ id: "p", organization: { slug: "pubcommand-console" }, ownership: "internal" }, "pubcommand-console", org)).toBe("/promo-studio/p");
    expect(promoHref({ id: "p", organization: { slug: "ox" }, ownership: "external" }, "pubcommand-console", org)).toBe("/promo-studio/market/p");
    expect(promoHref({ id: "p", organization: { slug: "ox" }, ownership: "internal" }, "pubcommand-console", org)).toBe("https://ox.example.com/promo-studio/p");
  });
});
