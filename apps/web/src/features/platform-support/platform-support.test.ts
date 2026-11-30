import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma } from "@pubcommand/db";
import { repoRoot } from "../usage/reference";
import { latestChangelog } from "../changelog/load";
import { getArticle, listArticles, searchArticles } from "./data";
import { editArticle, retireArticle } from "./editing";
import { syncPlatformSupport } from "./sync";
import { contextFromToken, loadUserContext, userContextToken } from "./user-context";

process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
process.env.AUTH_SECRET ??= "test-auth-secret-of-enough-length";

const suffix = randomBytes(4).toString("hex");
const root = repoRoot(new URL(".", import.meta.url).pathname);
let userId = "";

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  userId = (await rawPrisma().user.create({ data: { email: `kb-${suffix}@example.com`, name: "Kim Reader" } })).id;
});

afterAll(async () => {
  await platformTx((tx) => tx.platformSupportGap.deleteMany({ where: { question: { contains: suffix } } }));
  await rawPrisma().user.deleteMany({ where: { id: userId } });
});

describe("Platform Support sync", () => {
  it("syncs the repository tutorials and changelog, and a second sync changes nothing", async () => {
    const first = await syncPlatformSupport(root);
    expect(first.errors).toEqual([]);
    const second = await syncPlatformSupport(root);
    expect(second.tutorials.create + second.tutorials.update + second.tutorials.archive).toBe(0);
    expect(second.changelog.created + second.changelog.updated).toBe(0);
    expect(["created", "updated", "unchanged"]).toContain(second.orgApps);
    expect((await latestChangelog(3)).length).toBe(3);
  });

  it("keeps a console edit and flags a newer repository version for review", async () => {
    const row = await platformTx((tx) => tx.platformSupportArticle.findUniqueOrThrow({ where: { slug: "forms" } }));
    await platformTx((tx) => tx.platformSupportArticle.update({ where: { id: row.id }, data: { body: `${row.body}\n\nEdited ${suffix}`, editedAt: new Date(), sourceHash: "older-file" } }));
    const result = await syncPlatformSupport(root);
    expect(result.tutorials.flag).toBe(1);
    const flagged = await platformTx((tx) => tx.platformSupportArticle.findUniqueOrThrow({ where: { id: row.id } }));
    expect(flagged.body).toContain(`Edited ${suffix}`);
    expect(flagged.repoChangedAt).not.toBeNull();
    expect(flagged.pendingHash).toBe(row.sourceHash);
    // Put it back as it was.
    await platformTx((tx) => tx.platformSupportArticle.update({ where: { id: row.id }, data: { body: row.body, sourceHash: row.sourceHash, editedAt: null, repoChangedAt: null, pendingBody: null, pendingHash: null, pendingTitle: null, pendingSummary: null } }));
  });

  it("keeps the generated organization apps article out of the file sync", async () => {
    const generated = await platformTx((tx) => tx.platformSupportArticle.findUniqueOrThrow({ where: { slug: "organization-apps" } }));
    expect(generated).toMatchObject({ generated: true, audience: "platform-admin", archivedAt: null });
    // The links article is made with it, for agents only, with a link for every app page.
    const links = await platformTx((tx) => tx.platformSupportArticle.findUniqueOrThrow({ where: { slug: "pubcommand-links" } }));
    expect(links).toMatchObject({ generated: true, audience: "agents-only", archivedAt: null });
    expect(links.body).toContain("/forms");
  });
});

describe("editing guides (console and platform agents)", () => {
  it("keeps an edit and a take-down across syncs, refuses bad edits and generated articles, and restores", async () => {
    const slug = "forms";
    const before = await platformTx((tx) => tx.platformSupportArticle.findUniqueOrThrow({ where: { slug } }));
    try {
      const bad = await editArticle({ slug, actorId: userId, changes: { audience: "nobody" } });
      expect(bad.ok).toBe(false);
      expect((await editArticle({ slug: "organization-apps", actorId: userId, changes: { title: "x" } })).ok).toBe(false);
      const saved = await editArticle({ slug, actorId: userId, changes: { summary: `Rewritten ${suffix}` }, via: { agentId: "test" } });
      expect(saved.ok).toBe(true);
      await syncPlatformSupport(root);
      const edited = await platformTx((tx) => tx.platformSupportArticle.findUniqueOrThrow({ where: { slug } }));
      expect(edited.summary).toBe(`Rewritten ${suffix}`);
      expect(edited.title).toBe(before.title);

      expect((await retireArticle({ slug, retire: true, actorId: userId })).ok).toBe(true);
      await syncPlatformSupport(root);
      expect(await getArticle(slug, { audiences: ["platform-wide"] })).toBeNull();
      expect((await retireArticle({ slug, retire: false, actorId: userId })).ok).toBe(true);
      expect(await getArticle(slug, { audiences: ["platform-wide"] })).not.toBeNull();
    } finally {
      await platformTx((tx) =>
        tx.platformSupportArticle.update({ where: { id: before.id }, data: { summary: before.summary, editedAt: before.editedAt, editedById: before.editedById, retiredAt: null, retiredById: null, archivedAt: before.archivedAt } }),
      );
    }
  });
});

describe("who reads what", () => {
  it("shows a person only their audiences, and an agent answering them only their organizations' apps", async () => {
    const context = (await loadUserContext(userId))!;
    expect(context.audiences).toEqual(["platform-wide"]);
    const reader = await listArticles({ audiences: context.audiences });
    expect(reader.some((a) => a.slug === "forms")).toBe(true);
    expect(reader.some((a) => a.audience !== "platform-wide")).toBe(false);
    expect(await getArticle("settings", { audiences: context.audiences })).toBeNull();

    // No organization yet: app tutorials are hidden from an agent answering this person, features are not.
    const token = userContextToken(userId);
    const fromToken = await contextFromToken(token);
    expect(fromToken.ok).toBe(true);
    if (!fromToken.ok) return;
    const filter = { audiences: fromToken.context.audiences, orgApps: fromToken.context.orgApps };
    expect(await getArticle("forms", filter)).toBeNull();
    expect((await getArticle("signing-in", filter))?.slug).toBe("signing-in");
    expect((await searchArticles("reset my password", filter))[0]?.slug).toBe("signing-in");
    expect((await contextFromToken(`${token}x`)).ok).toBe(false);
  });

  it("records a search with no answer as a gap", async () => {
    expect(await searchArticles(`zebra quantum ${suffix}`, { audiences: ["platform-wide"] }, { gapSource: "reader" })).toEqual([]);
    const gap = await platformTx((tx) => tx.platformSupportGap.findFirst({ where: { question: { contains: suffix } } }));
    expect(gap?.source).toBe("reader");
  });
});
