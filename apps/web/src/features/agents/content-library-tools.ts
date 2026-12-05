import { searchContentLibrary, type LibraryKind } from "../aggregator/library";
import type { AgentContext } from "./context";
import { ToolError, oneOf, str, type Tool } from "./tool-kit";

/**
 * The Content Library (Console → Master Brain → Aggregator content) for platform agents: what Content Aggregator
 * feeds learned, kept apart from every organization and brand, for content-generation work. Read-only, and only for
 * platform agents (a super admin's agent on the admin host): organization agents never see it, because its notes come
 * from every organization's feeds.
 */

const KINDS = ["article", "voice", "digest", "chart"] as const satisfies readonly LibraryKind[];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const platform = (ctx: AgentContext) => ctx.scope === "platform";

function day(args: Record<string, unknown>, key: string): string | null {
  const value = str(args, key, 10)?.trim();
  if (!value) return null;
  if (!DAY.test(value)) throw new ToolError(`${key} must be a date as YYYY-MM-DD.`);
  return value;
}

export const CONTENT_LIBRARY_TOOLS: Tool[] = [
  {
    name: "search_content_library",
    title: "Search the Content Library",
    description:
      "Search the Content Library: short notes on articles collected by Content Aggregator feeds (big idea and summary), writing-voice notes for sources with Learn voice on, daily summaries and chart descriptions. Not attributed to any organization. Words are matched by full-text search (and exact topics or sites); with no words, newest first. Filter by kind, ticker and dates (when the note was last written). Page with offset.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Words to find, a topic (e.g. \"uranium supply\") or a site (e.g. \"reuters.com\", \"@handle\"). Optional." },
        kind: { type: "string", enum: [...KINDS] },
        ticker: { type: "string", description: "Only notes that mention this ticker, e.g. CCJ." },
        since: { type: "string", description: "YYYY-MM-DD" },
        until: { type: "string", description: "YYYY-MM-DD" },
        limit: { type: "integer", minimum: 1, maximum: 50 },
        offset: { type: "integer", minimum: 0, maximum: 5000 },
      },
      additionalProperties: false,
    },
    effect: "read",
    area: "platform",
    available: platform,
    run: async (ctx, args) => {
      if (!platform(ctx)) throw new ToolError("Only platform agents can read the Content Library.");
      const ticker = str(args, "ticker", 10)?.trim().toUpperCase() || null;
      if (ticker && !/^[A-Z0-9.]{1,10}$/.test(ticker)) throw new ToolError("ticker must be 1-10 letters, digits or dots, e.g. CCJ or 7203.T.");
      const limit = typeof args.limit === "number" && Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), 50) : 20;
      const offset = typeof args.offset === "number" && Number.isInteger(args.offset) ? Math.min(Math.max(args.offset, 0), 5000) : 0;
      const { notes, more } = await searchContentLibrary({
        query: str(args, "query", 200) ?? "",
        kind: oneOf(args, "kind", KINDS) ?? null,
        ticker,
        since: day(args, "since"),
        until: day(args, "until"),
        limit,
        offset,
      });
      return {
        data: {
          results: notes.map((note) => ({
            kind: note.kind,
            title: note.title,
            body: note.body.length > 2000 ? `${note.body.slice(0, 2000)}…` : note.body,
            topics: note.topics,
            tickers: note.tickers,
            source: note.sourceKey,
            source_url: note.sourceUrl,
            updated_at: note.updatedAt.toISOString(),
          })),
          next_offset: more ? offset + notes.length : null,
        },
      };
    },
  },
];
