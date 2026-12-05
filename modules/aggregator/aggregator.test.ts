import { describe, expect, it } from "vitest";
import {
  easternDay,
  endsAtFor,
  feedAccess,
  hasEnded,
  isDue,
  matchTypes,
  nextRunAfter,
  normalizeArticleUrl,
  normalizeTickers,
  obviousMerges,
  parseSourceInput,
  sourceKeyFor,
  typeKey,
} from "./feed";
import { contentHash } from "./hash";
import { articleLinks, imageCandidates, publishedDate } from "./html";
import { FALLBACK_QUESTIONS, normalizeCandidates, normalizePlan, normalizeQuestions, normalizeReading } from "./prompts";

const NOW = new Date("2026-12-05T15:00:00Z");
const DAY = 86_400_000;

describe("how long a feed runs", () => {
  it("defaults to two weeks, and indefinitely means no end", () => {
    expect(endsAtFor("2w", NOW)!.getTime() - NOW.getTime()).toBe(14 * DAY);
    expect(endsAtFor("forever", NOW)).toBeNull();
    expect(endsAtFor("1w", NOW)!.getTime() - NOW.getTime()).toBe(7 * DAY);
  });
  it("uses a chosen date, and falls back to two weeks for a past or bad date", () => {
    expect(endsAtFor("date", NOW, "2027-01-15")!.toISOString().slice(0, 10)).toBe("2027-01-16");
    expect(endsAtFor("date", NOW, "2020-01-01")!.getTime() - NOW.getTime()).toBe(14 * DAY);
    expect(endsAtFor("date", NOW, "soon")!.getTime() - NOW.getTime()).toBe(14 * DAY);
  });
  it("ends a feed once its date passes", () => {
    expect(hasEnded({ status: "ACTIVE", endsAt: new Date(NOW.getTime() - 1) }, NOW)).toBe(true);
    expect(hasEnded({ status: "ACTIVE", endsAt: null }, NOW)).toBe(false);
    expect(hasEnded({ status: "ENDED", endsAt: new Date(NOW.getTime() - 1) }, NOW)).toBe(false);
  });
});

describe("which feeds the collect job runs", () => {
  const feed = { status: "ACTIVE", frequency: "EVERY_6H", nextRunAt: new Date(NOW.getTime() - 1000), endsAt: null, engine: "PUBCOMMAND" };
  it("runs active, due feeds that PubCommand collects", () => {
    expect(isDue(feed, NOW)).toBe(true);
    expect(isDue({ ...feed, engine: "BOTH" }, NOW)).toBe(true);
    expect(isDue({ ...feed, nextRunAt: null }, NOW)).toBe(true);
  });
  it("skips paused, manual, GrokBot-only, ended, deleted and not-yet-due feeds", () => {
    expect(isDue({ ...feed, status: "PAUSED" }, NOW)).toBe(false);
    expect(isDue({ ...feed, frequency: "MANUAL" }, NOW)).toBe(false);
    expect(isDue({ ...feed, engine: "GROKBOT" }, NOW)).toBe(false);
    expect(isDue({ ...feed, endsAt: new Date(NOW.getTime() - 1) }, NOW)).toBe(false);
    expect(isDue({ ...feed, deletedAt: NOW }, NOW)).toBe(false);
    expect(isDue({ ...feed, nextRunAt: new Date(NOW.getTime() + 1000) }, NOW)).toBe(false);
  });
  it("schedules the next run by frequency", () => {
    expect(nextRunAfter("HOURLY", NOW)!.getTime() - NOW.getTime()).toBe(3_600_000);
    expect(nextRunAfter("MANUAL", NOW)).toBeNull();
  });
});

describe("who can see and change a feed", () => {
  const base = { ownerId: "o", visibility: "PRIVATE", viewerId: "v", viewerEmail: "V@x.com", isAdmin: false, canWrite: true, shares: [] as { email: string; permission: string }[] };
  it("keeps private feeds private", () => {
    expect(feedAccess(base)).toBe("none");
    expect(feedAccess({ ...base, viewerId: "o" })).toBe("owner");
  });
  it("lets the organization view a shared feed, and shares give view or edit", () => {
    expect(feedAccess({ ...base, visibility: "ORG" })).toBe("view");
    expect(feedAccess({ ...base, shares: [{ email: "v@x.com", permission: "edit" }] })).toBe("edit");
    expect(feedAccess({ ...base, shares: [{ email: "v@x.com", permission: "view" }] })).toBe("view");
  });
  it("gives admins every feed, and read-only people only view", () => {
    expect(feedAccess({ ...base, isAdmin: true })).toBe("admin");
    expect(feedAccess({ ...base, viewerId: "o", canWrite: false })).toBe("view");
  });
});

describe("URLs, sources and duplicates", () => {
  it("spells one article URL one way", () => {
    expect(normalizeArticleUrl("http://www.Example.com/a/story/?utm_source=x&b=2&a=1#top")).toBe("https://example.com/a/story?a=1&b=2");
    expect(normalizeArticleUrl("https://twitter.com/someone/status/123?s=20")).toBe("https://x.com/someone/status/123");
    expect(normalizeArticleUrl("javascript:alert(1)")).toBeNull();
  });
  it("finds the source of a URL and reads typed sources", () => {
    expect(sourceKeyFor("https://www.reuters.com/markets/x")).toEqual({ kind: "site", key: "reuters.com" });
    expect(sourceKeyFor("https://x.com/Jack/status/1")).toEqual({ kind: "x_account", key: "jack" });
    expect(parseSourceInput("@Some_Analyst")).toEqual({ kind: "x_account", key: "some_analyst" });
    expect(parseSourceInput("ft.com")).toEqual({ kind: "site", key: "ft.com" });
    expect(parseSourceInput("not a site")).toBeNull();
  });
  it("catches the same story at two addresses by its words", () => {
    const story = Array.from({ length: 120 }, (_, i) => `word${i}`).join(" ");
    expect(contentHash(story)).toBe(contentHash(`${story.toUpperCase()}!`));
    expect(contentHash("too short")).toBeNull();
  });
});

describe("tickers and data types", () => {
  it("keeps real tickers and drops common words", () => {
    expect(normalizeTickers(["$nvda", "BRK.B", "AI", "CEO", "NVDA", 42, "7203.T", "TOOLONGTICKER"])).toEqual(["NVDA", "BRK.B", "7203.T"]);
  });
  it("matches suggested types to existing ones, follows merges, drops turned-off ones, and limits new ones", () => {
    const types = [
      { id: "1", name: "Earnings", enabled: true, mergedIntoId: null },
      { id: "2", name: "Policy", enabled: false, mergedIntoId: null },
      { id: "3", name: "Earnings reports", enabled: true, mergedIntoId: "1" },
    ];
    expect(typeKey("Supply Chains")).toBe(typeKey("supply chain"));
    expect(matchTypes(["earnings", "Earnings Reports", "policy", "Supply chain", "Mergers", "Lawsuits"], types)).toEqual({ ids: ["1"], create: ["Supply chain", "Mergers"] });
  });
  it("finds obvious duplicate types for the nightly tidy", () => {
    const types = [
      { id: "a", name: "Supply chain", enabled: true, mergedIntoId: null },
      { id: "b", name: "Supply Chains", enabled: true, mergedIntoId: null },
      { id: "c", name: "Policy", enabled: true, mergedIntoId: null },
    ];
    expect(obviousMerges(types)).toEqual([{ from: "b", into: "a" }]);
  });
  it("dates summaries by the Eastern day", () => {
    expect(easternDay(new Date("2026-12-06T03:00:00Z"))).toEqual({ day: "2026-12-05", hour: 22 });
  });
});

describe("AI answers are cleaned before use", () => {
  it("falls back to the standard questions", () => {
    expect(normalizeQuestions({}).questions).toEqual(FALLBACK_QUESTIONS);
    expect(normalizeQuestions(null).questions.length).toBeGreaterThanOrEqual(5);
  });
  it("always has a plan, even from nothing", () => {
    const plan = normalizePlan({}, "uranium supply");
    expect(plan.queries.length).toBeGreaterThan(0);
    expect(plan.queries.join(" ")).toContain("uranium supply");
  });
  it("drops candidates that are not web links", () => {
    const rows = normalizeCandidates({ articles: [{ url: "https://a.com/x", title: "A" }, { url: "ftp://b.com/y", title: "B" }, { url: "nope" }] }, 10);
    expect(rows.map((r) => r.url)).toEqual(["https://a.com/x"]);
  });
  it("reads an article answer safely", () => {
    const reading = normalizeReading({ relevant: true, title: "T", bigIdea: "B", tickers: ["$tsla", "CEO"], charts: [{ index: 9 }, { index: 0 }] }, 1);
    expect(reading.tickers).toEqual(["TSLA"]);
    expect(reading.charts.every((c) => c < 1)).toBe(true);
  });
});

describe("reading article HTML", () => {
  const html = `<html><head><meta property="article:published_time" content="2026-11-30T10:00:00Z"></head><body>
    <header><img src="/logo.png"></header>
    <figure><img src="/charts/rates.png" alt="Rates" width="800"><figcaption>Rates since 2020</figcaption></figure>
    <img src="/img/author-headshot.jpg" width="600"><img src="/tiny.png" width="20">
    <a href="/2026/11/30/fed-holds-rates-steady">story</a><a href="/tag/fed">tag</a><a href="https://other.com/2026/11/30/x">other</a>
  </body></html>`;
  it("finds chart candidates and skips logos, headshots and tiny images", () => {
    expect(imageCandidates(html, "https://news.com/a")).toEqual([{ src: "https://news.com/charts/rates.png", alt: "Rates", caption: "Rates since 2020" }]);
  });
  it("reads the publish date and same-site article links", () => {
    expect(publishedDate(html)).toBe("2026-11-30");
    expect(articleLinks(html, "https://news.com/")).toEqual(["https://news.com/2026/11/30/fed-holds-rates-steady"]);
  });
});
