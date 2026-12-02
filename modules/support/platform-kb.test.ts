import { describe, expect, it } from "vitest";
import {
  appFeatureOptions,
  articleDocs,
  agentReadAudiences,
  fitsApps,
  linksArticle,
  orgAppsArticle,
  parseChangelog,
  parseTutorial,
  CONSOLE_SOURCE,
  planArticleSync,
  planCounts,
  platformSupportGuide,
  platformSupportTools,
  platformWebhookToolConfig,
  rankArticles,
  visibleAudiences,
  type ArticleRow,
  type Tutorial,
} from "./platform-kb";
import { signUserToken, verifyUserToken } from "./user-token";

const TUTORIAL = `---
title: Forms
app: forms
audience: platform-wide
order: 10
summary: Make surveys and sign-up forms, share a link, and see the answers.
---

# Forms

## What it is
Forms lets you build a survey or a sign-up form.

## Steps
1. Open **Forms** in the left menu.
2. Click **New form**.
`;

function tutorial(slug: string, hash: string): Tutorial {
  return { slug, title: slug, summary: "s", body: "b".repeat(50), moduleId: null, category: "Getting started", audience: "platform-wide", order: 1, sourcePath: `docs/tutorials/${slug}.md`, hash };
}

function row(slug: string, sourceHash: string, extra: Partial<ArticleRow> = {}): ArticleRow {
  return { id: `id-${slug}`, slug, sourceHash, editedAt: null, pendingHash: null, archivedAt: null, ...extra };
}

describe("parseTutorial", () => {
  it("reads the front matter and drops the leading heading", () => {
    const parsed = parseTutorial("forms.md", TUTORIAL);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value).toMatchObject({ slug: "forms", title: "Forms", moduleId: "forms", category: "Apps", audience: "platform-wide", order: 10, sourcePath: "docs/tutorials/forms.md" });
    expect(parsed.value.body.startsWith("## What it is")).toBe(true);
    expect(parsed.value.hash).toHaveLength(32);
  });

  it("puts a tutorial with no app under Getting started and defaults the audience", () => {
    const parsed = parseTutorial("signing-in.md", TUTORIAL.replace("app: forms\n", "").replace("audience: platform-wide\n", ""));
    expect(parsed.ok && parsed.value.category).toBe("Getting started");
    expect(parsed.ok && parsed.value.audience).toBe("platform-wide");
    const feature = parseTutorial("signing-in.md", TUTORIAL.replace("app: forms", "app: account"));
    expect(feature.ok && feature.value.category).toBe("Getting started");
  });

  it("refuses a bad audience, a missing summary and a bad file name", () => {
    const parsed = parseTutorial("Bad Name.md", TUTORIAL.replace("audience: platform-wide", "audience: customers").replace(/summary:.*\n/, ""));
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.errors.join(" ")).toMatch(/file name/);
    expect(parsed.errors.join(" ")).toMatch(/audience/);
    expect(parsed.errors.join(" ")).toMatch(/summary/);
  });

  it("refuses a file without front matter", () => {
    expect(parseTutorial("x.md", "# Just a heading\n\nSome text that is long enough to be a body for sure.").ok).toBe(false);
  });
});

describe("parseChangelog", () => {
  const entry = `---
title: Support knowledge base
date: 2026-11-29
summary: Everyone can now read simple guides for every app.
apps: [support, settings]
---

The technical detail.
`;
  it("reads title, date, summary, apps and the read-more body", () => {
    const parsed = parseChangelog("2026-11-29-support-kb.md", entry);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value).toMatchObject({ slug: "2026-11-29-support-kb", date: "2026-11-29", apps: ["support", "settings"], body: "The technical detail." });
  });

  it("needs a dated file name and a real date", () => {
    expect(parseChangelog("support-kb.md", entry).ok).toBe(false);
    expect(parseChangelog("2026-11-29-x.md", entry.replace("2026-11-29", "2026-02-31")).ok).toBe(false);
  });
});

describe("planArticleSync", () => {
  it("creates new, updates unedited, keeps unchanged and archives removed files", () => {
    const actions = planArticleSync([tutorial("a", "h1"), tutorial("b", "h2"), tutorial("c", "h3")], [row("b", "old"), row("c", "h3"), row("gone", "x")]);
    expect(Object.fromEntries(actions.map((a) => [a.kind === "create" ? a.tutorial.slug : a.row.slug, a.kind]))).toEqual({ a: "create", b: "update", c: "keep", gone: "archive" });
  });

  it("follows the file again once an edit is committed back to the repository (no review)", () => {
    const t = tutorial("a", "h2");
    const edited = row("a", "h1", { editedAt: new Date(), pendingHash: "h-old", title: t.title, summary: t.summary, body: t.body, audience: t.audience, moduleId: t.moduleId, category: t.category, order: t.order });
    expect(planArticleSync([t], [edited])[0]!.kind).toBe("update");
    // A different file still waits for review.
    expect(planArticleSync([t], [{ ...edited, body: "something else entirely, long enough" }])[0]!.kind).toBe("flag");
  });

  it("leaves a guide staff took down down, even when its file changes", () => {
    const retired = row("a", "h1", { archivedAt: new Date(), retiredAt: new Date() });
    expect(planArticleSync([tutorial("a", "h2")], [retired])[0]!.kind).toBe("keep");
    expect(planArticleSync([tutorial("a", "h1")], [{ ...retired, editedAt: new Date() }])[0]!.kind).toBe("keep");
  });

  it("never overwrites a console edit: a changed file is flagged for review, once", () => {
    const edited = row("a", "h1", { editedAt: new Date() });
    expect(planArticleSync([tutorial("a", "h1")], [edited])[0]!.kind).toBe("keep");
    expect(planArticleSync([tutorial("a", "h2")], [edited])[0]!.kind).toBe("flag");
    expect(planArticleSync([tutorial("a", "h2")], [{ ...edited, pendingHash: "h2" }])[0]!.kind).toBe("keep");
  });

  it("keeps a guide written in PubCommand (no file), and reviews a file that later takes its slug", () => {
    const written = row("a", "", { sourcePath: CONSOLE_SOURCE, editedAt: new Date() });
    expect(planArticleSync([], [written])[0]!.kind).toBe("keep");
    expect(planArticleSync([tutorial("a", "h1")], [written])[0]!.kind).toBe("flag");
  });

  it("brings back an archived article when its file returns", () => {
    expect(planArticleSync([tutorial("a", "h1")], [row("a", "h1", { archivedAt: new Date() })])[0]!.kind).toBe("update");
    expect(planArticleSync([tutorial("a", "h1")], [row("a", "h1", { archivedAt: new Date(), editedAt: new Date() })])[0]!.kind).toBe("restore");
    expect(planArticleSync([], [row("a", "h1", { archivedAt: new Date() })])[0]!.kind).toBe("keep");
  });

  it("counts actions", () => {
    expect(planCounts(planArticleSync([tutorial("a", "1")], []))).toMatchObject({ create: 1, update: 0 });
  });
});

describe("rankArticles", () => {
  const articles = [
    { slug: "forms", title: "Forms", summary: "Make surveys and sign-up forms.", body: "Click New form. Share the link.", moduleId: "forms", category: "Apps" },
    { slug: "funnels", title: "Funnels", summary: "Launch funnels with videos.", body: "Share the funnel link with readers.", moduleId: "funnels", category: "Apps" },
    { slug: "signing-in", title: "Signing in and your account", summary: "Sign in, reset your password.", body: "Use the sign-in link in your email.", moduleId: null, category: "Getting started" },
  ];
  it("ranks the title match first and returns a snippet", () => {
    const hits = rankArticles("how do I make a survey form", articles);
    expect(hits[0]!.article.slug).toBe("forms");
    expect(hits[0]!.snippet.length).toBeGreaterThan(0);
  });
  it("finds nothing for unrelated words, and nothing for an empty question", () => {
    expect(rankArticles("cryptocurrency mining rig", articles)).toEqual([]);
    expect(rankArticles("   ", articles)).toEqual([]);
  });
  it("matches the password question", () => {
    expect(rankArticles("reset password", articles)[0]!.article.slug).toBe("signing-in");
  });
});

describe("audiences, apps and agent documents", () => {
  it("everyone gets platform-wide, org admins also org-admin, staff every audience", () => {
    expect(visibleAudiences({ staff: true, orgAdmin: false }, ["platform-wide", "editors"])).toEqual(["platform-wide", "org-admin", "platform-admin", "editors"]);
    expect(visibleAudiences({ staff: false, orgAdmin: true }, ["editors"])).toEqual(["platform-wide", "org-admin"]);
    expect(visibleAudiences({ staff: false, orgAdmin: false })).toEqual(["platform-wide"]);
  });

  it("hides an app tutorial when none of the person's organizations has the app; features always fit", () => {
    const apps = new Set(["forms"]);
    expect(fitsApps("forms", apps)).toBe(true);
    expect(fitsApps("funnels", apps)).toBe(false);
    expect(fitsApps("account", apps)).toBe(true);
    expect(fitsApps(null, apps)).toBe(true);
    expect(fitsApps("funnels", null)).toBe(true);
  });

  it("offers every app (not the example stub) and the features in the App / feature field", () => {
    const options = appFeatureOptions([{ id: "forms", name: "Forms" }, { id: "example", name: "Example" }]);
    expect(options.map((o) => o.key)).toEqual(["forms", "account", "dashboard", "getting-help", "ai-agents", "extension", "console"]);
  });

  it("builds one document per tutorial, only in the profile's audiences", () => {
    const articles = [
      { slug: "forms", title: "Forms", summary: "S", body: "B", category: "Apps", audience: "platform-wide", moduleId: "forms" },
      { slug: "console", title: "Console", summary: "S", body: "B", category: "Platform staff", audience: "platform-admin", moduleId: "console" },
    ];
    const docs = articleDocs(articles, ["platform-wide", "org-admin"], { "platform-wide": "Platform Wide" });
    expect(docs.map((d) => d.docKey)).toEqual(["tutorial:forms"]);
    expect(docs[0]!.text).toContain("Audience: Platform Wide");
    expect(articleDocs(articles, ["platform-admin"]).map((d) => d.docKey)).toEqual(["tutorial:console"]);
  });

  it("writes the organization apps article in plain words", () => {
    const article = orgAppsArticle([{ name: "Oxford", slug: "oxford", apps: [{ id: "forms", name: "Forms", description: "Surveys." }] }, { name: "Acme", slug: "acme", apps: [] }]);
    expect(article.slug).toBe("organization-apps");
    expect(article.body.indexOf("## Acme")).toBeLessThan(article.body.indexOf("## Oxford"));
    expect(article.body).toContain("- **Forms**: Surveys.");
    expect(article.body).toContain("isn't enabled for their organization");
  });

  it("fills the token tool parameter from the conversation's dynamic variable", () => {
    const tools = platformSupportTools();
    expect(tools.map((t) => t.name)).toEqual(["get_user_context", "search_tutorials", "get_tutorial"]);
    const config = platformWebhookToolConfig(tools[1]!, { apiBase: "https://app.example.com/", secretId: "sec_1" });
    expect(config.api_schema.url).toBe("https://app.example.com/api/v1/platform-support/search");
    expect(config.api_schema.query_params_schema!.properties.token).toMatchObject({ dynamic_variable: "user_context_token" });
    // ElevenLabs refuses a property with both (422 "Can only set one of: description, dynamic_variable").
    expect(config.api_schema.query_params_schema!.properties.token).not.toHaveProperty("description");
    expect(config.api_schema.query_params_schema!.required).toEqual(["q", "token"]);
    expect(config.api_schema.request_headers).toEqual({ Authorization: { secret_id: "sec_1" } });
  });

  it("writes a guide that answers only from the person's articles", () => {
    const guide = platformSupportGuide({ apiBase: "https://app.example.com/" });
    expect(guide).toMatch(/get_user_context/);
    expect(guide).toMatch(/Answer only from tutorials/);
    expect(guide).toContain("That app isn't enabled for your organization.");
    expect(guide).toMatch(/passwords/);
    expect(platformSupportGuide({ withTools: false })).not.toMatch(/get_user_context/);
  });
});

describe("user context token", () => {
  const secret = "a-test-secret-of-enough-length";
  const user = "6f1e2d3c-4b5a-4978-8a6b-1c2d3e4f5a6b";
  it("round-trips the user id and expires", () => {
    const token = signUserToken(user, secret, 1000, 60);
    expect(verifyUserToken(token, secret, 1030)).toEqual({ ok: true, userId: user, expiresAt: 1060 });
    expect(verifyUserToken(token, secret, 1061)).toEqual({ ok: false, reason: "expired" });
  });
  it("refuses a token signed with another secret or edited", () => {
    const token = signUserToken(user, secret, 1000, 60);
    expect(verifyUserToken(token, "another-secret-of-enough-len", 1001).ok).toBe(false);
    const [prefix, , signature] = token.split(".");
    const forged = `${prefix}.${Buffer.from(JSON.stringify({ u: user, exp: 99999 })).toString("base64url")}.${signature}`;
    expect(verifyUserToken(forged, secret, 1001)).toEqual({ ok: false, reason: "signature" });
    expect(verifyUserToken("", secret).ok).toBe(false);
    expect(verifyUserToken("pcu.x", secret).ok).toBe(false);
  });
});

describe("linksArticle", () => {
  const article = linksArticle({
    root: "pubcommand.com",
    apps: [
      { id: "forms", name: "Forms", description: "Surveys.", pages: [{ label: "Forms", href: "/forms" }] },
      { id: "settings", name: "Settings", description: "Admin.", pages: [{ label: "Settings", href: "/settings" }, { label: "Users", href: "/settings/users" }] },
      { id: "empty", name: "Empty", description: "No pages.", pages: [] },
    ],
  });

  it("explains the addresses and gives the link to every app page", () => {
    expect(article.slug).toBe("pubcommand-links");
    expect(article.body).toContain("https://app.pubcommand.com/account");
    expect(article.body).toContain("https://app.pubcommand.com/support");
    expect(article.body).toContain("https://<organization>.pubcommand.com/forms");
    expect(article.body).toContain("- Users: https://<organization>.pubcommand.com/settings/users");
    expect(article.body).toContain("How to give someone a link");
    expect(article.body).not.toContain("## Empty");
  });

  it("is told to the agent: links only from the list, built with the person's organization address", () => {
    const guide = platformSupportGuide({ apiBase: "https://pubcommand.com" });
    expect(guide).toContain("## Links");
    expect(guide).toContain("pubcommand-links");
    expect(guide).toContain("Never make up a link.");
  });
});

describe("agents only and agent context", () => {
  it("never shows Agents only to people, not even staff, but lets an agent read it for anyone", () => {
    expect(visibleAudiences({ staff: true, orgAdmin: false }, ["platform-wide", "org-admin", "platform-admin", "agents-only"])).not.toContain("agents-only");
    expect(agentReadAudiences(["platform-wide", "org-admin", "agents-only"], ["platform-wide"])).toEqual(["platform-wide", "agents-only"]);
    // A profile without it does not get it.
    expect(agentReadAudiences(["platform-wide"], ["platform-wide", "org-admin"])).toEqual(["platform-wide"]);
  });

  it("puts the staff's agent context in the guide, before the rules that always win", () => {
    const guide = platformSupportGuide({ agentContext: "Keep answers short." });
    expect(guide).toContain("## Context from PubCommand");
    expect(guide).toContain("Keep answers short.");
    expect(guide.indexOf("Keep answers short.")).toBeLessThan(guide.indexOf("## Rules you never break"));
    expect(platformSupportGuide({})).not.toContain("## Context from PubCommand");
  });
});
