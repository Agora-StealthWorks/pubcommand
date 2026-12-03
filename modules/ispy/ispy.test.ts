import { describe, expect, it } from "vitest";
import {
  nameSimilarity,
  suggestMatches,
  findExistingPublication,
  pickSurvivor,
  type ExistingPublication,
  allHabits,
  correctionsPromptBlock,
  habitType,
  pickPromptCorrections,
  canonicalKey,
  contentKey,
  copyNote,
  describeConditions,
  facetOptions,
  feedForNiche,
  feedsForOrg,
  findTranscriptLink,
  fingerprintCopy,
  firstMatchingRule,
  kindForViewer,
  liftType,
  matchCopy,
  matchPublisher,
  normalizeCopyExtraction,
  parseConditions,
  pageKeys,
  declaredUrls,
  previewRule,
  priceBucket,
  regexError,
  resolveUrl,
  senderFacts,
  sendKindFor,
  suggestListCategory,
  videoIds,
  type RoutingFacts,
  type RoutingRule,
} from "./index";

const BODY = Array.from({ length: 60 }, (_, i) => `sentence number ${i} talks about the ai wildcard company and its government contract`).join(". ");

describe("copy fingerprints", () => {
  it("matches the same body with a new subject, greeting, tracking links and footer", () => {
    const a = fingerprintCopy(`Dear Stephen,\n${BODY}\nhttps://click.example.com/abc?u=1\nTo unsubscribe click here. © 2026 Paradigm`);
    const b = fingerprintCopy(`Hi Jane,\n${BODY}\nhttps://click.example.com/xyz?u=2\nYou are receiving this because you signed up.`);
    expect(a.hash).toBe(b.hash);
    expect(matchCopy(b, [{ id: "c1", copyHash: a.hash, simhash: a.simhash, normalized: a.normalized }])).toEqual({ id: "c1", how: "exact", similarity: 1 });
  });

  it("matches the same body with an editor's note on top", () => {
    const a = fingerprintCopy(BODY);
    const b = fingerprintCopy(`Editor's note: my friend Jim has something important for you today. ${BODY}`);
    expect(a.hash).not.toBe(b.hash);
    expect(matchCopy(b, [{ id: "c1", copyHash: a.hash, simhash: a.simhash, normalized: a.normalized }])?.how).toBe("near");
  });

  it("does not match a genuinely different email", () => {
    const a = fingerprintCopy(BODY);
    const b = fingerprintCopy(Array.from({ length: 60 }, (_, i) => `paragraph ${i} explains why gold miners are cheap versus bullion right now`).join(". "));
    expect(matchCopy(b, [{ id: "c1", copyHash: a.hash, simhash: a.simhash, normalized: a.normalized }])).toBeNull();
  });

  it("uses the campaign id only when the bodies are alike, never on the id alone", () => {
    const a = fingerprintCopy(BODY);
    const cand = { id: "c9", copyHash: a.hash, simhash: a.simhash, normalized: a.normalized };
    // An edited re-send (about half the body changed) in the same campaign: same copy.
    const edited = fingerprintCopy(BODY.split(". ").map((x, i) => (i % 6 === 0 ? `rewritten line ${i} with fresh words about rates and bonds` : x)).join(". "));
    expect(matchCopy(edited, [cand], "c9")?.how).toMatch(/near|campaign/);
    // A different email that happens to carry the same campaign / sender id: not the same copy.
    const other = fingerprintCopy(Array.from({ length: 60 }, (_, i) => `paragraph ${i} explains why gold miners are cheap versus bullion right now`).join(". "));
    expect(matchCopy(other, [cand], "c9")).toBeNull();
  });

  it("never matches a short or empty body, so empty emails do not become one copy", () => {
    const empty = fingerprintCopy("");
    const tiny = fingerprintCopy("View this email in your browser");
    expect(matchCopy(empty, [{ id: "e", copyHash: empty.hash, simhash: empty.simhash, normalized: empty.normalized }])).toBeNull();
    expect(matchCopy(tiny, [{ id: "t", copyHash: tiny.hash, simhash: tiny.simhash, normalized: tiny.normalized }])).toBeNull();
  });

  it("does not treat Feedback-ID or shared ESP headers as a campaign", () => {
    expect(senderFacts({ "feedback-id": "1:123456:SFMC:abc", "x-sfmc-stack": "11", "x-ses-configuration-set": "marketing" }).campaignId).toBeNull();
    expect(senderFacts({ "x-job": "7330310_5668384" }).campaignId).toBe("7330310_5668384");
  });
});

describe("landing pages", () => {
  it("drops per-send noise from canonical keys", () => {
    expect(canonicalKey("https://www.brownstoneresearch.com/ai5/?utm_source=x&email=a@b.com&caid=7")).toBe("brownstoneresearch.com/ai5?caid=7");
  });

  it("finds a transcript link in the footer", () => {
    const html = `<html><body><h1>Big</h1><footer><a href="/privacy">Privacy</a> <a href="https://click.x.com/r?url=https%3A%2F%2Fpromo.com%2Fai5%2Ftranscript">Prefer to read? Click here for the transcript</a></footer></body></html>`;
    expect(findTranscriptLink(html, "https://promo.com/ai5")).toEqual({ url: "https://promo.com/ai5/transcript", text: "Prefer to read? Click here for the transcript" });
  });

  it("returns null when no transcript is linked", () => {
    expect(findTranscriptLink(`<a href="/order">Order now</a><a href="/terms">Terms</a>`, "https://promo.com/")).toBeNull();
  });

  it("reads canonical urls and video ids", () => {
    const html = `<link rel="canonical" href="https://promo.com/ai5"><meta property="og:url" content="/ai5?x=1"><iframe src="https://fast.wistia.net/embed/iframe/abc12345"></iframe>`;
    const declared = declaredUrls(html, "https://promo.com/ai5/X2996AFL");
    expect(declared.relCanonical).toBe("https://promo.com/ai5");
    expect(pageKeys("https://promo.com/ai5/X2996AFL", declared)).toContain("promo.com/ai5");
    expect(videoIds(html, "https://promo.com/ai5")).toContain("wistia:abc12345");
  });

  it("content key joins per-send URLs that carry the same headline", () => {
    const k = (host: string) => contentKey({ rootDomain: "oxfordclub.com", host, headline: "The Retirement Income Secret Wall Street Hides", headlineSource: "PAGE_H1", siteName: null, isPlatform: false });
    expect(k("signup.oxfordclub.com")).toBe(k("www.oxfordclub.com"));
  });

  it("follows client-side redirects through the injected fetch", async () => {
    const pages: Record<string, { finalUrl: string; status: number; html: string | null; hops: number }> = {
      "https://t.co/1": { finalUrl: "https://mid.com/", status: 200, html: `<meta http-equiv="refresh" content="0;url=https://promo.com/ai5">`, hops: 2 },
      "https://promo.com/ai5": { finalUrl: "https://promo.com/ai5", status: 200, html: "<h1>Hello there world</h1>", hops: 0 },
    };
    const res = await resolveUrl("https://t.co/1", async (url) => pages[url] ?? { finalUrl: url, status: 404, html: null, hops: 0 });
    expect(res.finalUrl).toBe("https://promo.com/ai5");
    expect(res.hops).toBe(3);
  });
});

describe("routing rules", () => {
  const facts: RoutingFacts = {
    fromAddress: "vip@tradeoftheday.com",
    fromName: "Trade of the Day VIP",
    subject: "[TOTD VIP] Tuesday trade",
    masthead: "Trade of the Day",
    listIdHeader: "totd-vip.tradeoftheday.com",
    headers: { "x-campaign": "TOTD-1" },
    body: "hello",
    inboxAddress: "totd@spy.pubcommand.com",
    campaignId: "TOTD-1",
  };
  const rule = (id: string, priority: number, conditions: RoutingRule["conditions"], listId: string): RoutingRule => ({ id, priority, enabled: true, conditions, action: "ROUTE", listId, publisherId: null, publicationId: null });

  it("first match by priority wins", () => {
    const rules = [
      rule("b", 20, [{ field: "masthead", op: "contains", value: "trade of the day" }], "free"),
      rule("a", 10, [{ field: "subject", op: "matches", value: "^\\[TOTD VIP\\]" }], "vip"),
    ];
    expect(firstMatchingRule(facts, rules)?.listId).toBe("vip");
  });

  it("domain equals covers subdomains; bad regex never matches", () => {
    expect(firstMatchingRule(facts, [rule("a", 1, [{ field: "fromDomain", op: "equals", value: "tradeoftheday.com" }], "x")])).not.toBeNull();
    expect(regexError("([")).not.toBeNull();
    expect(firstMatchingRule(facts, [rule("a", 1, [{ field: "subject", op: "matches", value: "([" }], "x")])).toBeNull();
  });

  it("parses and describes conditions, and previews without changing anything", () => {
    const conditions = parseConditions([{ field: "fromAddress", op: "equals", value: " vip@tradeoftheday.com " }, { field: "nope", op: "equals", value: "x" }]);
    expect(conditions).toHaveLength(1);
    expect(describeConditions(conditions)).toBe("From address is “vip@tradeoftheday.com”");
    const emails = [{ id: "1", listId: "free", facts }, { id: "2", listId: "vip", facts }, { id: "3", listId: null, facts: { ...facts, fromAddress: "x@y.com" } }];
    const preview = previewRule({ conditions, listId: "vip", action: "ROUTE" }, emails);
    expect(preview.matched.map((e) => e.id)).toEqual(["1", "2"]);
    expect(preview.wouldMove.map((e) => e.id)).toEqual(["1"]);
  });
});

describe("classification", () => {
  it("matches publishers by address then longest domain", () => {
    const pubs = [
      { id: "a", fromAddresses: [], domains: ["example.com"], type: "COMPETITOR" },
      { id: "b", fromAddresses: [], domains: ["mb.example.com"], type: "COMPETITOR" },
      { id: "c", fromAddresses: ["x@mb.example.com"], domains: [], type: "INTERNAL" },
    ];
    expect(matchPublisher("y@news.mb.example.com", pubs)?.publisher.id).toBe("b");
    expect(matchPublisher("x@mb.example.com", pubs)?.publisher.id).toBe("c");
  });

  it("splits lifts into internal and external", () => {
    const totd = { publicationId: "totd", publisherId: "mta", groupId: "oxford" };
    expect(liftType(totd, { publicationId: "totd", publisherId: "mta", groupId: "oxford" })).toBe("PROMO");
    expect(liftType(totd, { publicationId: "communique", publisherId: "oxfordclub", groupId: "oxford" })).toBe("INTERNAL_LIFT");
    expect(liftType(totd, { publicationId: null, publisherId: "paradigm", groupId: "paradigm-group" })).toBe("EXTERNAL_LIFT");
    expect(liftType(totd, null)).toBeNull();
  });

  it("affiliate seeds and affiliate publishers are affiliate sends", () => {
    expect(sendKindFor({ affiliateSeed: true, publisherType: "COMPETITOR" })).toBe("AFFILIATE");
    expect(sendKindFor({ affiliateSeed: false, publisherType: "AFFILIATE" })).toBe("AFFILIATE");
    expect(sendKindFor({ affiliateSeed: false, publisherType: "INTERNAL" })).toBe("INTERNAL");
    expect(suggestListCategory("Elon's AI Summit", "x@y.com", "COMPETITOR")).toBe("HOTLIST");
    expect(suggestListCategory("MarketBeat", "x@y.com", "AFFILIATE")).toBe("MARKETING_FILE");
  });
});

describe("access", () => {
  it("feeds follow niche with overrides", () => {
    expect(feedForNiche("health")).toBe("HEALTH");
    expect(feedForNiche("general")).toBe("FINPUB");
    expect(feedsForOrg(["finance"], [{ feed: "HEALTH", mode: "ALLOWED" }])).toEqual(["FINPUB", "HEALTH"]);
    expect(feedsForOrg(["finance"], [{ feed: "FINPUB", mode: "BLOCKED" }])).toEqual([]);
  });

  it("an org's own publication is internal for it and external for others", () => {
    const email = { sendKind: "EXTERNAL", publisherLinkedOrgId: null, publicationLinkedOrgId: "mta" };
    expect(kindForViewer(email, "mta")).toBe("INTERNAL");
    expect(kindForViewer(email, "other")).toBe("EXTERNAL");
  });
});

describe("linked filters", () => {
  const reg = {
    publishers: [{ id: "mta", name: "MTA" }, { id: "st", name: "Stansberry" }],
    publications: [{ id: "totd", name: "Trade of the Day", publisherId: "mta" }, { id: "sd", name: "Stansberry Digest", publisherId: "st" }],
    lists: [
      { id: "free", name: "TOTD Free", publisherId: "mta", publicationId: "totd" },
      { id: "vip", name: "TOTD VIP", publisherId: "mta", publicationId: "totd" },
      { id: "sdl", name: "Digest", publisherId: "st", publicationId: "sd" },
    ],
    gurus: [
      { id: "karim", name: "Karim", publicationIds: ["totd"], listIds: ["free"], publisherId: "mta" },
      { id: "porter", name: "Porter", publicationIds: ["sd"], listIds: ["sdl"], publisherId: "st" },
    ],
  };
  it("a guru narrows lists and publications; a list narrows gurus", () => {
    const byGuru = facetOptions(reg, { guruId: "porter" });
    expect(byGuru.lists.map((l) => l.id)).toEqual(["sdl"]);
    expect(byGuru.publications.map((p) => p.id)).toEqual(["sd"]);
    expect(facetOptions(reg, { listId: "vip" }).gurus.map((g) => g.id)).toEqual(["karim"]);
    expect(facetOptions(reg, { publicationId: "totd" }).lists.map((l) => l.id)).toEqual(["free", "vip"]);
  });
});

describe("notes and headers", () => {
  it("writes a copy note with takeaways, offer, topics and sends", () => {
    const x = normalizeCopyExtraction({ typeHint: "lift", headline: "AI", takeaways: ["One", "Two", "Three"], offer: { product: "Strategic Intelligence", priceText: "$49 a year", discount: null, guarantee: null, cta: null }, topics: ["AI Stocks"], gurus: ["Jim"], promotedBrand: "Paradigm", promotedGuru: "Jim", hasEdNote: true, listName: null });
    const note = copyNote({ title: "AI", feed: "FINPUB", emailType: "EXTERNAL_LIFT", publisher: "Stansberry", advertiser: "Paradigm", extraction: x, sends: [{ date: new Date("2026-11-03"), list: "Pressroom", kind: "INTERNAL", subject: "Urgent" }, { date: new Date("2026-11-20"), list: "MarketBeat", kind: "AFFILIATE", subject: "AI | now" }], text: "Body" });
    expect(note.body).toContain("## Key takeaways");
    expect(note.body).toContain("“$49 a year” (as stated)");
    expect(note.body).toContain("ai stocks");
    expect(note.body).toContain("affiliates: MarketBeat");
    expect(note.body).toContain("| 2026-11-20 | MarketBeat | affiliate | AI / now |");
    expect(note.body).not.toContain("## Agora send results");
    const withResults = copyNote({ title: "AI", feed: "FINPUB", emailType: "INTERNAL", publisher: "Oxford", advertiser: null, extraction: x, sends: [], text: "Body", results: [{ date: "2026-11-03", list: "Oxford Wealth", mailed: 20_000, opens: 6_000, clicks: 400, revenueCents: 1_000_000 }] });
    expect(withResults.body).toContain("## Agora send results");
    expect(withResults.body).toContain("| 2026-11-03 | Oxford Wealth | 20,000 | 30.0% | 2.0% | $10,000 | $500 |");
    // The brand Brain copy leaves revenue out.
    const forBrand = copyNote({ title: "AI", feed: "FINPUB", emailType: "INTERNAL", publisher: "Oxford", advertiser: null, extraction: x, sends: [], text: "Body", results: [{ date: "2026-11-03", list: "Oxford Wealth", mailed: 20_000, opens: 6_000, clicks: 400, revenueCents: null }] });
    expect(forBrand.body).toContain("| 2026-11-03 | Oxford Wealth | 20,000 | 30.0% | 2.0% |");
    expect(forBrand.body).not.toContain("revenue");
  });

  it("reads sender facts from headers and buckets prices", () => {
    const facts = senderFacts({ "list-id": "TOTD <totd-free.tradeoftheday.com>", "authentication-results": "mx; spf=pass; dkim=pass; dmarc=fail", "x-mailer": "SparkPost", "x-campaign": "TOTD-1", received: "from [192.0.2.41]" });
    expect(facts).toEqual({ espName: "SparkPost", campaignId: "TOTD-1", listIdHeader: "totd-free.tradeoftheday.com", authResults: { spf: "pass", dkim: "pass", dmarc: "fail" }, sendingIp: "192.0.2.41" });
    expect(priceBucket("$49 for your first year")).toBe("$20–$99 front-end");
    expect(priceBucket("FREE report")).toBe("Free report / lead-gen");
  });
});

describe("auto-link to PubCommand", () => {
  it("links MTA by name and its publications by pub code or name; skips affiliates", async () => {
    const { planAutoLinks } = await import("./autolink");
    const brands = [
      { id: "b-mta", organizationId: "o-mta", name: "Monument Traders Alliance", orgName: "MTA", publications: [{ id: "cp-totd", code: "TOD", name: "Trade of the Day" }, { id: "cp-vip", code: "VIP", name: "Bryan Bottarelli VIP" }], listLabels: [] },
      { id: "b-x", organizationId: "o-x", name: "Other Co", orgName: "Other", publications: [], listLabels: [] },
    ];
    const publishers = [
      { id: "p-mta", name: "Monument Traders Alliance", type: "INTERNAL", linkedBrandId: null, publications: [
        { id: "ip-totd", name: "Trade of the Day", linkedCalendarPublicationId: null, lists: [{ name: "Trade of the Day Wakeup Watchlist", codes: [] }] },
        { id: "ip-vip", name: "War Room", linkedCalendarPublicationId: null, lists: [{ name: "War Room", codes: ["VIP"] }] },
      ] },
      { id: "p-mb", name: "MarketBeat", type: "AFFILIATE", linkedBrandId: null, publications: [] },
    ];
    const plan = planAutoLinks(brands, publishers);
    expect(plan.publishers).toEqual([{ publisherId: "p-mta", brandId: "b-mta", organizationId: "o-mta", why: "name" }]);
    expect(plan.publications.map((p) => [p.publicationId, p.calendarPublicationId, p.why])).toEqual([["ip-totd", "cp-totd", "name"], ["ip-vip", "cp-vip", "pub code"]]);
  });
});

describe("type corrections", () => {
  const fix = (fromAddress: string, wasType: string, correctType: string, listId: string | null = null, note: string | null = null) => ({ fromAddress, listId, subject: "s", excerpt: "e", wasType, correctType, note, createdAt: new Date("2026-11-20") });

  it("learns a habit after two agreeing fixes for the same sender, and not after one", () => {
    const one = [fix("alerts@totd.com", "PROMO", "EDITORIAL")];
    expect(habitType(one, { fromAddress: "alerts@totd.com", listId: null }, "PROMO")).toBeNull();
    const two = [...one, fix("Alerts@TOTD.com", "PROMO", "EDITORIAL")];
    expect(habitType(two, { fromAddress: "alerts@totd.com", listId: null }, "PROMO")).toBe("EDITORIAL");
    // Only for the type staff were fixing.
    expect(habitType(two, { fromAddress: "alerts@totd.com", listId: null }, "WELCOME")).toBeNull();
    // Not for another sender.
    expect(habitType(two, { fromAddress: "news@other.com", listId: null }, "PROMO")).toBeNull();
  });

  it("drops a habit when the record is mixed, and learns by list too", () => {
    const mixed = [fix("a@x.com", "PROMO", "EDITORIAL"), fix("a@x.com", "PROMO", "EDITORIAL"), fix("a@x.com", "EDITORIAL", "PROMO")];
    expect(habitType(mixed, { fromAddress: "a@x.com", listId: null }, "PROMO")).toBeNull();
    const split = [fix("a@x.com", "PROMO", "EDITORIAL"), fix("a@x.com", "PROMO", "EXTERNAL_LIFT")];
    expect(habitType(split, { fromAddress: "a@x.com", listId: null }, "PROMO")).toBeNull();
    const byList = [fix("a@x.com", "OTHER", "WELCOME", "L1"), fix("b@x.com", "OTHER", "WELCOME", "L1")];
    expect(habitType(byList, { fromAddress: "c@x.com", listId: "L1" }, "OTHER")).toBe("WELCOME");
    expect(allHabits(byList, new Map([["L1", "TOTD Free"]]))).toEqual([{ scope: "list TOTD Free", from: "OTHER", to: "WELCOME", fixes: 2 }]);
  });

  it("shows the AI the sender's own fixes first, with the reason", () => {
    const list = [fix("x@far.com", "PROMO", "EDITORIAL"), fix("b@totd.com", "PROMO", "EXTERNAL_LIFT"), fix("a@totd.com", "PROMO", "EDITORIAL", null, "free daily column, the ad is a sidebar")];
    const picked = pickPromptCorrections(list, "a@totd.com", 2);
    expect(picked.map((c) => c.fromAddress)).toEqual(["a@totd.com", "b@totd.com"]);
    const block = correctionsPromptBlock(picked);
    expect(block).toContain("looked like promo, staff say editorial. Why: free daily column");
    expect(block).toContain("looked like promo, staff say lift.");
    expect(correctionsPromptBlock([])).toBe("");
  });
});

describe("set-up never duplicates a known publication", () => {
  const brand = { name: "Banyan Hill", orgName: "Banyan Hill Publishing" };
  const rec = { code: "BHD", name: "Banyan Hill Daily", brandId: "b-bh" };
  const cand = (over: Partial<ExistingPublication>): ExistingPublication => ({ id: "x", name: "Banyan Hill Daily", aliases: [], codes: [], publisherName: "Banyan Hill Publishing", publisherBrandId: null, emails: 10, ...over });

  it("finds the imported publication by name under the brand's publisher", () => {
    expect(findExistingPublication(rec, brand, [cand({ id: "old" })])).toBe("old");
    // Another company's publication with the same name is not ours.
    expect(findExistingPublication(rec, brand, [cand({ id: "other", publisherName: "Stansberry Research" })])).toBeNull();
    expect(findExistingPublication(rec, brand, [cand({ id: "linked-elsewhere", publisherBrandId: "b-other" })])).toBeNull();
  });

  it("prefers pub code, then exact name, then the one with more mail", () => {
    const list = [cand({ id: "prefix", name: "Banyan Hill Daily Alerts", emails: 900 }), cand({ id: "exact", emails: 5 }), cand({ id: "code", name: "BH Daily", codes: ["bhd"], publisherName: "Weiss", emails: 1 })];
    expect(findExistingPublication(rec, brand, list)).toBe("code");
    expect(findExistingPublication(rec, brand, list.slice(0, 2))).toBe("exact");
    expect(findExistingPublication(rec, brand, [cand({ id: "a", emails: 3 }), cand({ id: "b", emails: 30 })])).toBe("b");
    // The dedicated list code identifies its lists too.
    expect(findExistingPublication({ ...rec, name: "Something else", dedicatedCode: "BHDD" }, brand, [cand({ id: "ded", name: "BH Partners", codes: ["BHDD"] })])).toBe("ded");
  });

  it("matches a set-up name inside a longer imported name, and suggests matches for review", () => {
    expect(nameSimilarity("Strategic Fortunes", "Ian King's Strategic Fortunes")).toBe(0.75);
    expect(nameSimilarity("Strategic Fortunes", "Extreme Fortunes")).toBeLessThan(0.5);
    // Automatic matching needs every word: these two are different publications.
    expect(findExistingPublication({ code: "OIP", name: "Oxford Income Pro", brandId: "b-bh" }, brand, [cand({ id: "oil", name: "Oxford Income Letter" })])).toBeNull();
    expect(findExistingPublication({ code: "SF", name: "Strategic Fortunes", brandId: "b-bh" }, brand, [cand({ id: "ik", name: "Ian King's Strategic Fortunes" }), cand({ id: "ef", name: "Extreme Fortunes" })])).toBe("ik");
    const s = suggestMatches({ code: "SF", name: "Strategic Fortunes" }, [
      { id: "ik", name: "Ian King's Strategic Fortunes", aliases: [], codes: [], emails: 40, sameFamily: false },
      { id: "sfp", name: "Strategic Fortunes Pro", aliases: [], codes: [], emails: 3, sameFamily: true },
      { id: "x", name: "Profits Unlimited", aliases: [], codes: [], emails: 99, sameFamily: true },
    ]);
    expect(s.map((m) => m.id)).toEqual(["sfp", "ik"]);
  });

  it("keeps the record with the mail history", () => {
    const d = new Date("2026-11-28");
    const old = new Date("2025-01-01");
    expect(pickSurvivor([{ id: "new", emails: 0, imported: false, createdAt: d }, { id: "imported", emails: 412, imported: true, createdAt: old }])!.id).toBe("imported");
    expect(pickSurvivor([{ id: "a", emails: 0, imported: false, createdAt: d }, { id: "b", emails: 0, imported: true, createdAt: d }])!.id).toBe("b");
  });
});
