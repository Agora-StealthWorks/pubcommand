import { listChangelog } from "../changelog/load";
import { getArticle, listArticles, listAudiences, searchArticles, type ReadFilter } from "../platform-support/data";
import { loadUserContext } from "../platform-support/user-context";
import type { AgentContext } from "./context";
import { ToolError, limit, str, type Tool } from "./tool-kit";
import { AGENTS_ONLY } from "../../../../../modules/support/platform-kb";

/**
 * Platform Support and the changelog for every agent (read-only): how to use PubCommand,
 * in plain language, and what changed lately. Platform agents read every audience; an organization's
 * agent reads the audiences its agent user qualifies for and only tutorials for apps its organization has.
 */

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
        data: { slug: article.slug, title: article.title, summary: article.summary, app: article.moduleId, section: article.category, audience: article.audience, text: article.body, updated: article.updatedAt.toISOString().slice(0, 10) },
        targetType: "platform_support_article",
        targetId: article.id,
      };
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
