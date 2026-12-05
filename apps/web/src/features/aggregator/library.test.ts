import { randomBytes } from "node:crypto";
import { rawPrisma } from "@pubcommand/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contentLibrary, libraryRef, retireArticleNotes, retireVoiceNote, searchContentLibrary, writeLibraryNote } from "./library";

/**
 * Content Library (database): full-text search, paging, and taking notes back when an article is deleted everywhere
 * or a source is muted. Creates everything it needs (no seed data).
 */
describe("Content Library (database)", () => {
  const suffix = randomBytes(4).toString("hex");
  const word = `zq${suffix}`; // a word no other note has
  const hash = `hash-${suffix}`;
  const ids = { org: "", plan: "", user: "" };

  beforeAll(async () => {
    const db = rawPrisma();
    ids.plan = (await db.plan.create({ data: { key: `lib-${suffix}`, name: "Lib", seatLimit: 2 } })).id;
    ids.org = (await db.organization.create({ data: { name: "Lib org", slug: `lib-${suffix}`, planId: ids.plan, seatLimit: 2 } })).id;
    ids.user = (await db.user.create({ data: { email: `lib-${suffix}@example.com` } })).id;
  });

  afterAll(async () => {
    const db = rawPrisma();
    await contentLibrary((tx) => tx.contentLibraryNote.deleteMany({ where: { title: { contains: word } } }));
    await db.organization.deleteMany({ where: { id: ids.org } });
    await db.user.deleteMany({ where: { id: ids.user } });
    await db.plan.deleteMany({ where: { id: ids.plan } });
  });

  it("finds notes by words, topic and ticker, newest first, a page at a time", async () => {
    for (const n of [1, 2, 3]) {
      await writeLibraryNote({ kind: "article", ref: libraryRef("article", `${hash}-${n}`), title: `Story ${n} ${word}`, body: `Reactor restarts lift uranium miners ${word}.`, topics: ["Uranium Supply"], tickers: ["CCJ"] });
    }
    const byWords = await searchContentLibrary({ query: `${word} reactor`, limit: 2 });
    expect(byWords.notes).toHaveLength(2);
    expect(byWords.more).toBe(true);
    const next = await searchContentLibrary({ query: `${word} reactor`, limit: 2, offset: 2 });
    expect(next.notes).toHaveLength(1);
    expect(next.more).toBe(false);
    expect(new Set([...byWords.notes, ...next.notes].map((n) => n.title))).toEqual(new Set([1, 2, 3].map((n) => `Story ${n} ${word}`)));
    // Topics are stored in lower case; the ticker filter narrows a word search.
    expect((await searchContentLibrary({ query: word, ticker: "ccj" })).notes.every((n) => n.topics.includes("uranium supply"))).toBe(true);
    expect((await searchContentLibrary({ query: word, ticker: "XYZ" })).notes).toHaveLength(0);
    // Without words: newest first.
    const latest = await searchContentLibrary({ kind: "article", limit: 200 });
    const mine = latest.notes.filter((n) => n.title.includes(word));
    expect(mine.map((n) => n.updatedAt.getTime())).toEqual([...mine.map((n) => n.updatedAt.getTime())].sort((a, b) => b - a));
  });

  it("takes an article note back only when no feed holds the story, and a rewrite brings it back", async () => {
    const key = `${hash}-held`;
    await writeLibraryNote({ kind: "article", ref: libraryRef("article", key), title: `Held ${word}`, body: `Body ${word}` });
    const brand = await rawPrisma().brand.create({ data: { organizationId: ids.org, name: "B", slug: `b-${suffix}` } });
    const article = await contentLibrary(async (tx) => {
      const feed = await tx.aggregatorFeed.create({ data: { organizationId: ids.org, brandId: brand.id, ownerId: ids.user, name: "F", topic: "t" } });
      return tx.aggregatorArticle.create({ data: { organizationId: ids.org, feedId: feed.id, url: `https://example.com/${suffix}`, title: "A", contentHash: key } });
    });
    const found = async () => (await searchContentLibrary({ query: `Held ${word}` })).notes.length;

    await retireArticleNotes({ id: article.id, url: article.url, contentHash: key, chartUrls: [] });
    expect(await found()).toBe(1); // another feed still holds the story

    await contentLibrary((tx) => tx.aggregatorArticle.deleteMany({ where: { id: article.id } }));
    await retireArticleNotes({ id: article.id, url: article.url, contentHash: key, chartUrls: [] });
    expect(await found()).toBe(0);

    await writeLibraryNote({ kind: "article", ref: libraryRef("article", key), title: `Held ${word}`, body: `Body ${word}` });
    expect(await found()).toBe(1);
  });

  it("filters word searches by the UTC day the note was saved, whatever the database time zone", async () => {
    await writeLibraryNote({ kind: "article", ref: libraryRef("article", `${hash}-dated`), title: `Dated ${word}`, body: `Dated ${word}` });
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    expect((await searchContentLibrary({ query: `Dated ${word}`, since: today, until: today })).notes).toHaveLength(1);
    expect((await searchContentLibrary({ query: `Dated ${word}`, since: tomorrow })).notes).toHaveLength(0);
    expect((await searchContentLibrary({ kind: "article", since: tomorrow })).notes.filter((n) => n.title.includes(word))).toHaveLength(0);
  });

  it("keeps a chart note while another feed holds the same image at another size, and retires id-keyed notes", async () => {
    const path = `https://cdn.example.com/${suffix}/chart.png`;
    await writeLibraryNote({ kind: "chart", ref: libraryRef("chart", path), title: `Chart ${word}`, body: `Chart ${word}` });
    const brand = await rawPrisma().brand.create({ data: { organizationId: ids.org, name: "C", slug: `c-${suffix}` } });
    const held = await contentLibrary(async (tx) => {
      const feed = await tx.aggregatorFeed.create({ data: { organizationId: ids.org, brandId: brand.id, ownerId: ids.user, name: "G", topic: "t" } });
      const article = await tx.aggregatorArticle.create({ data: { organizationId: ids.org, feedId: feed.id, url: `https://example.com/c-${suffix}`, title: "C" } });
      await tx.aggregatorAsset.create({ data: { organizationId: ids.org, feedId: feed.id, articleId: article.id, kind: "chart", originalUrl: `${path}?w=1200`, mimeType: "image/png", size: 1, data: new Uint8Array([1]) } });
      return article;
    });
    const charts = async () => (await searchContentLibrary({ query: `Chart ${word}` })).notes.length;

    await retireArticleNotes({ id: "gone", url: null, contentHash: null, chartUrls: [`${path}?w=800`] });
    expect(await charts()).toBe(1);
    await contentLibrary((tx) => tx.aggregatorArticle.deleteMany({ where: { id: held.id } }));
    await retireArticleNotes({ id: "gone", url: null, contentHash: null, chartUrls: [`${path}?w=800`] });
    expect(await charts()).toBe(0);

    // Short pasted text with no link is keyed by the article id; removing it takes the note back.
    await writeLibraryNote({ kind: "article", ref: libraryRef("article", `pasted-${suffix}`), title: `Pasted ${word}`, body: `Pasted ${word}` });
    await retireArticleNotes({ id: `pasted-${suffix}`, url: null, contentHash: null, chartUrls: [] });
    expect((await searchContentLibrary({ query: `Pasted ${word}` })).notes).toHaveLength(0);
  });

  it("takes a voice note back when no feed still learns from the source", async () => {
    const label = `voice-${suffix}.example.com`;
    await writeLibraryNote({ kind: "voice", ref: libraryRef("voice", label), title: `Writing voice ${word}`, body: "Short sentences.", sourceKey: label });
    await retireVoiceNote({ kind: "site", key: label }, label);
    expect((await searchContentLibrary({ query: `voice ${word}` })).notes).toHaveLength(0);
  });
});
