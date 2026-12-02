import { listChangelog } from "../changelog/load";
import { getArticle, listArticles, listAudiences, searchArticles, type ReadFilter } from "../platform-support/data";
import { loadUserContext } from "../platform-support/user-context";
import type { AgentContext } from "./context";
import { ToolError, limit, str, type Tool } from "./tool-kit";
import { AGENTS_ONLY, KB_CATEGORIES } from "../../../../../modules/support/platform-kb";
import { createArticle, editArticle, retireArticle, type ArticleEdit } from "../platform-support/editing";

/**
 * Platform Support and the changelog for every agent (read-only): how to use PubCommand,
 * in plain language, and what changed lately. Platform agents read every audience; an organization's
 * agent reads the audiences its agent user qualifies for and only tutorials for apps its organization has.
 * Platform agents with "Can make admin changes" can also edit guides and take them down (audited,
 * like a super admin's edit in the console).
 */

function editor(ctx: AgentContext): void {
  if (ctx.scope !== "platform" || !ctx.allowAdminActions) throw new ToolError('Only a platform agent with "Can make admin changes" can edit Platform Support guides. A super admin turns it on in the console (AI Agents).');
}

/** Platform agents read every audience; an organization's agent reads what its own user qualifies for, limited to the apps of its organizations. */
async function readFilter(ctx: AgentContext): Promise<ReadFilter> {
  if (ctx.scope === "platform") return { audiences: (await listAudiences()).map((a) => a.slug) };
  const context = await loadUserContext(ctx.agent.userId);
  return { audiences: [...(context?.audiences ?? ["platform-wide"]), AGENTS_ONLY], orgApps: context?.orgApps ?? new Set(ctx.subject.entitledModuleIds) };
}

export const SUPPORT_TOOLS: Tool[] = [
  {
    name: "support_tutorials_search",
    title: "Search Platform Support tutorials",
    description:
      "Search PubCommand's own how-to tutorials (one per app and feature, written for non-technical people): what it is, when to use it, numbered steps, tips. Use it to answer 'how do I … in PubCommand'. Returns slugs; read one with support_tutorial_get. Call with no query to list them all.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", description: "The question, in plain words. Leave out to list every tutorial." }, limit: { type: "integer", minimum: 1, maximum: 100 } },
      additionalProperties: false,
    },
    readOnly: true,
    available: () => true,
    run: async (ctx, args) => {
      const query = str(args, "query", 300)?.trim();
      if (!query) {
        const all = await listArticles(await readFilter(ctx));
        return { data: { tutorials: all.slice(0, limit(args, 100)).map((a) => ({ slug: a.slug, title: a.title, summary: a.summary, app: a.moduleId, section: a.category })) } };
      }
      const hits = await searchArticles(query, await readFilter(ctx), { limit: limit(args, 5), gapSource: "mcp" });
      if (!hits.length) return { data: { found: false, results: [], message: "No tutorial covers that yet. Say so plainly; it has been noted for PubCommand staff." } };
      return { data: { found: true, results: hits.map((hit) => ({ slug: hit.slug, title: hit.title, summary: hit.summary, app: hit.moduleId, section: hit.category, snippet: hit.snippet })) } };
    },
  },
  {
    name: "support_tutorial_get",
    title: "Read a Platform Support tutorial",
    description: "One Platform Support tutorial in full (Markdown), by slug from support_tutorials_search.",
    inputSchema: { type: "object", properties: { slug: { type: "string", description: "The tutorial's slug, e.g. forms or signing-in." } }, required: ["slug"], additionalProperties: false },
    readOnly: true,
    available: () => true,
    run: async (ctx, args) => {
      const slug = str(args, "slug", 120)?.trim().toLowerCase();
      if (!slug) throw new ToolError("slug is required. Call support_tutorials_search first.");
      const article = await getArticle(slug, await readFilter(ctx));
      if (!article) throw new ToolError("No tutorial with that slug. Call support_tutorials_search.");
      return {
        data: { slug: article.slug, title: article.title, summary: article.summary, app: article.moduleId, section: article.category, audience: article.audience, order: article.order, text: article.body, updated: article.updatedAt.toISOString().slice(0, 10) },
        targetType: "platform_support_article",
        targetId: article.id,
      };
    },
  },
  {
    name: "support_tutorial_create",
    title: "Publish a new Platform Support tutorial",
    description:
      'Platform agents with "Can make admin changes": publish a NEW Platform Support tutorial, live at once for its audience (the same as Console → Platform Support → New tutorial). Check support_tutorials_search first so there is never a second guide for the same thing (edit that one with support_tutorial_update instead). Write for non-technical people: what it is, when to use it, numbered steps with the exact button names, tips, common questions. Audited.',
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", maxLength: 80, description: "Link name: lowercase words joined by hyphens, e.g. exporting-form-results. Must be new." },
        title: { type: "string", maxLength: 200 },
        summary: { type: "string", maxLength: 400, description: "One plain sentence." },
        text: { type: "string", description: "The whole tutorial body in Markdown." },
        audience: { type: "string", description: "Who can read it: platform-wide (everyday users, the default), org-admin, platform-admin, agents-only (or another existing audience)." },
        app: { type: "string", description: "Module id or feature key (e.g. forms, account, dashboard). Leave out for none." },
        section: { type: "string", enum: [...KB_CATEGORIES], description: "Default Apps." },
        order: { type: "integer", description: "Sort order in its section, lowest first (default 100)." },
      },
      required: ["slug", "title", "summary", "text"],
      additionalProperties: false,
    },
    readOnly: false,
    available: (ctx) => ctx.scope === "platform" && ctx.allowAdminActions,
    run: async (ctx, args) => {
      editor(ctx);
      const article: ArticleEdit = {
        title: str(args, "title", 200) ?? "",
        summary: str(args, "summary", 400) ?? "",
        body: str(args, "text", 100_000) ?? "",
        audience: str(args, "audience", 60)?.trim() || "platform-wide",
        app: str(args, "app", 60)?.trim() || null,
        category: str(args, "section", 40) || "Apps",
        order: typeof args.order === "number" ? args.order : 100,
      };
      const created = await createArticle({ slug: str(args, "slug", 120) ?? "", article, actorId: ctx.agent.userId, via: { agentId: ctx.agent.id } });
      if (!created.ok) throw new ToolError(created.error);
      return { data: { slug: created.slug, published: true, message: "Published and live for its audience. Read it back with support_tutorial_get." }, targetType: "platform_support_article", targetId: created.id };
    },
  },
  {
    name: "support_tutorial_update",
    title: "Edit a Platform Support tutorial",
    description:
      'Platform agents with "Can make admin changes": rewrite a Platform Support tutorial. Send the slug and only the fields to change (title, summary, text as Markdown, audience, app, section, order). The edit is live at once, is kept when the repository syncs, and is audited. Write for non-technical people: what it is, when to use it, numbered steps with the exact button names, tips. Generated articles cannot be edited.',
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "The tutorial's slug (from support_tutorials_search)." },
        title: { type: "string", maxLength: 200 },
        summary: { type: "string", maxLength: 400, description: "One plain sentence." },
        text: { type: "string", description: "The whole tutorial body in Markdown (replaces the current text)." },
        audience: { type: "string", description: "platform-wide, org-admin, platform-admin or agents-only (or another existing audience)." },
        app: { type: "string", description: "Module id or feature key (e.g. forms, account, dashboard). Empty string for none." },
        section: { type: "string", enum: [...KB_CATEGORIES] },
        order: { type: "integer" },
      },
      required: ["slug"],
      additionalProperties: false,
    },
    readOnly: false,
    available: (ctx) => ctx.scope === "platform" && ctx.allowAdminActions,
    run: async (ctx, args) => {
      editor(ctx);
      const slug = str(args, "slug", 120)?.trim().toLowerCase();
      if (!slug) throw new ToolError("slug is required.");
      const changes: Partial<ArticleEdit> = {};
      const title = str(args, "title", 200);
      const summary = str(args, "summary", 400);
      const text = str(args, "text", 100_000);
      const audience = str(args, "audience", 60);
      const app = str(args, "app", 60);
      const section = str(args, "section", 40);
      if (title !== undefined) changes.title = title;
      if (summary !== undefined) changes.summary = summary;
      if (text !== undefined) changes.body = text;
      if (audience !== undefined) changes.audience = audience.trim();
      if (app !== undefined) changes.app = app.trim() || null;
      if (section !== undefined) changes.category = section;
      if (typeof args.order === "number") changes.order = args.order;
      if (!Object.keys(changes).length) throw new ToolError("Send at least one field to change.");
      const saved = await editArticle({ slug, changes, actorId: ctx.agent.userId, via: { agentId: ctx.agent.id } });
      if (!saved.ok) throw new ToolError(saved.error);
      return { data: { slug: saved.slug, saved: true, message: "Saved and live. It is kept when the repository syncs." }, targetType: "platform_support_article", targetId: saved.id };
    },
  },
  {
    name: "support_tutorial_retire",
    title: "Take a Platform Support tutorial down or restore it",
    description:
      'Platform agents with "Can make admin changes": take a tutorial down (hidden from people and support agents; the repository sync leaves it down) or, with restore=true, bring it back. Audited.',
    inputSchema: { type: "object", properties: { slug: { type: "string" }, restore: { type: "boolean" } }, required: ["slug"], additionalProperties: false },
    readOnly: false,
    available: (ctx) => ctx.scope === "platform" && ctx.allowAdminActions,
    run: async (ctx, args) => {
      editor(ctx);
      const slug = str(args, "slug", 120)?.trim().toLowerCase();
      if (!slug) throw new ToolError("slug is required.");
      const restore = args.restore === true;
      const done = await retireArticle({ slug, retire: !restore, actorId: ctx.agent.userId, via: { agentId: ctx.agent.id } });
      if (!done.ok) throw new ToolError(done.error);
      return { data: { slug: done.slug, taken_down: !restore, message: restore ? "Restored." : "Taken down." }, targetType: "platform_support_article", targetId: done.id };
    },
  },
  {
    name: "changelog_list",
    title: "What changed in PubCommand",
    description:
      "PubCommand's running changelog, newest first: date, title, a plain-language summary, the apps touched and (with details=true) the technical 'read more'. Use it to answer 'what's new' or 'when did X change'.",
    inputSchema: {
      type: "object",
      properties: {
        app: { type: "string", description: "Only changes to this app (module id such as forms, funnels, promo-studio)." },
        limit: { type: "integer", minimum: 1, maximum: 100, description: "How many entries (default 20)." },
        details: { type: "boolean", description: "Include the technical detail of each entry." },
      },
      additionalProperties: false,
    },
    readOnly: true,
    available: () => true,
    run: async (_ctx, args) => {
      const app = str(args, "app", 60)?.trim().toLowerCase() || undefined;
      const entries = await listChangelog({ app, limit: limit(args, 20) });
      const details = args.details === true;
      return { data: { entries: entries.map((entry) => ({ slug: entry.slug, date: entry.date, title: entry.title, summary: entry.summary, apps: entry.apps, ...(details ? { details: entry.body } : {}) })) } };
    },
  },
];
