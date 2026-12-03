import { askJev, type AiEffort, type ChatActivity, type JevQuestion } from "@pubcommand/ai";

/**
 * Jev turn router: before Claude answers, one quick Jev call (≈0.2 s) decides how much thinking the
 * message needs and which data the answer needs. Claude then gets only those tools, so simple
 * messages start faster and cost less. With Jev off or failing, every permitted tool is sent at
 * medium effort (the behaviour before the router).
 */

/** Data tools by group. BrainChat's own Brain tools and list_organizations are always sent. */
export const TOOL_GROUPS = {
  track_record: { label: "Track Record", tools: ["track_record_publications", "track_record_trades"], question: "Does answering need stock picks or recommendations (who recommended, bought, sold or holds a stock or ticker), trades, open positions, win rates, returns or track records of publications or editors?" },
  promos: { label: "Promos", tools: ["promo_search", "promo_get", "promo_results", "promo_best_performers", "promo_lessons", "promo_model_get"], question: "Does answering need promos, sales letters, promo copy, how promos actually sold (same-list results tier), the best promos, copy lessons (Promo Analyzer) or a Promo Model prediction (band, breakdown, copy factors)?" },
  sales: { label: "Sales", tools: ["sales_report", "sales_breakdown", "mailings_report", "mailing_send"], question: "Does answering need sales, orders, revenue or average order value figures, or how email sends did (mailed, open or click rates, subject lines, list or offer results)?" },
  ispy: {
    label: "iSpy",
    tools: ["ispy_feed", "ispy_email", "ispy_copy", "ispy_promo", "ispy_promos", "ispy_trends", "ispy_registry", "ispy_routing", "ispy_alerts", "ispy_unsorted", "ispy_list_candidates"],
    question: "Does answering need emails or promos from the market or competitors, trending or hot topics, email angles or the iSpy feed?",
  },
  publications: { label: "Publications", tools: ["publication_fields", "list_publications", "get_publication", "list_gurus", "get_guru"], question: "Does answering need details about publications, newsletters, pub codes, brands, editors or gurus?" },
  support: { label: "Support", tools: ["support_tutorials_search", "support_tutorial_get", "changelog_list"], question: "Is this a question about how to use PubCommand, its features, tutorials or recent changes?" },
} as const;

export type ToolGroup = keyof typeof TOOL_GROUPS;
export const ALWAYS_TOOLS = ["search_brain", "read_note", "list_brain", "save_note", "list_organizations", "ticker_lookup"] as const;

/** Below this probability a group is left out; low on purpose: a missing tool hurts more than an extra one. */
export const GROUP_THRESHOLD = 0.35;
const EFFORT: Record<string, AiEffort> = { quick: "low", normal: "medium", deep: "high" };

export type TurnRoute = { effort: AiEffort; groups: ToolGroup[]; activity: ChatActivity | null };

const questions = {
  effort: {
    type: "choice",
    instructions: "How much work does answering the latest message take?",
    criteria: {
      quick: "A greeting, thanks, a yes/no, or one simple fact",
      normal: "One or two lookups and a short explanation",
      deep: "Comparing several sources, analysis, strategy, recommendations or writing copy",
    },
  },
  ...Object.fromEntries(Object.entries(TOOL_GROUPS).map(([key, group]) => [key, { type: "noul", instructions: group.question }])),
} as Record<string, JevQuestion>;

/** The route for a message. `previous` is the earlier user message, for follow-ups like "and last month?". */
export async function routeTurn(message: string, previous?: string): Promise<TurnRoute> {
  const all: TurnRoute = { effort: "medium", groups: Object.keys(TOOL_GROUPS) as ToolGroup[], activity: null };
  const state = previous ? `Earlier message: ${previous.slice(0, 2000)}\n\nLatest message: ${message}` : message;
  const result = await askJev(state.slice(0, 8000), questions, { timeoutMs: 2500 });
  if (!result) return all;
  const effortAnswer = result.answers.effort;
  const effort = effortAnswer?.type === "choice" ? (EFFORT[effortAnswer.choice] ?? "medium") : "medium";
  const scores = Object.fromEntries(
    (Object.keys(TOOL_GROUPS) as ToolGroup[]).map((key) => {
      const answer = result.answers[key];
      return [key, answer?.type === "noul" ? answer.noul : 1];
    }),
  ) as Record<ToolGroup, number>;
  const groups = (Object.keys(TOOL_GROUPS) as ToolGroup[]).filter((key) => scores[key] >= GROUP_THRESHOLD);
  return {
    effort,
    groups,
    activity: {
      tool: "jev_router",
      input: { effort, groups, scores, ms: result.ms, model: result.model },
      ok: true,
      result: `${effort} effort · ${groups.map((g) => TOOL_GROUPS[g].label).join(", ") || "Brain only"}`,
    },
  };
}

/** Tool names to send for a route: the always-on tools plus each chosen group's. */
export function toolsForRoute(groups: readonly ToolGroup[]): Set<string> {
  return new Set<string>([...ALWAYS_TOOLS, ...groups.flatMap((g) => TOOL_GROUPS[g].tools)]);
}
