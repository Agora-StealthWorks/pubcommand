import { PLATFORM_PERMISSIONS, platformCan, type PlatformRole } from "@pubcommand/core";
import type { ChatTool } from "@pubcommand/ai";
import { loadSuperAdminSubject } from "@pubcommand/db";
import { moduleRegistry } from "@pubcommand/modules";
import { CONSOLE_ORG_NAME, CONSOLE_ORG_SLUG, ensureConsoleOrganization } from "@/lib/console-workspace";
import type { AgentContext } from "./context";
import { SALES_TOOL_NAMES } from "./insight-tools";
import { ToolError, type Tool } from "./tool-kit";
import { findTool } from "./tools";

/**
 * The agent tools (features/agents) that console BrainChat may use: read-only, and nothing that
 * opens app pages for an agent token (open_page, submit_form) or duplicates BrainChat's own Master
 * Brain tools. New read-only data tools are added here by name, so BrainChat never gains a tool
 * by accident (e.g. users or audit logs).
 */
export const BRAINCHAT_AGENT_TOOLS = [
  "list_organizations",
  "publication_fields",
  "list_publications",
  "get_publication",
  "list_gurus",
  "get_guru",
  "ispy_feed",
  "ispy_email",
  "ispy_copy",
  "ispy_promo",
  "ispy_promos",
  "ispy_trends",
  "ispy_registry",
  "ispy_routing",
  "ispy_alerts",
  "ispy_unsorted",
  "ispy_list_candidates",
  "ticker_lookup",
  "track_record_publications",
  "track_record_trades",
  "promo_search",
  "promo_get",
  "promo_results",
  "promo_best_performers",
  "promo_lessons",
  "promo_model_get",
  "sales_report",
  "sales_breakdown",
  "mailings_report",
  "mailing_send",
  "support_tutorials_search",
  "support_tutorial_get",
  "changelog_list",
] as const;

/**
 * A read-only platform agent context for a console staff member using BrainChat: the console
 * organization with super-admin grants (like a platform agent), and no admin changes. Tool calls
 * act as the staff member (`agent.userId`).
 */
export async function staffChatContext(staff: { userId: string; email: string }): Promise<AgentContext | null> {
  const organizationId = await ensureConsoleOrganization();
  const subject = await loadSuperAdminSubject(organizationId, staff.userId, moduleRegistry.permissionModules());
  if (!subject) return null;
  return {
    scope: "platform",
    // Reads only: BrainChat never changes anything.
    level: "platform_viewer",
    effects: ["read"],
    organization: { id: organizationId, slug: CONSOLE_ORG_SLUG, name: CONSOLE_ORG_NAME },
    origin: "",
    host: "",
    agent: { id: "brainchat", name: "BrainChat", platform: "brainchat", userId: staff.userId, ownerUserId: staff.userId },
    tokenId: "brainchat",
    subject,
    // Platform tools name the organization and brand they read; the console's own brands are not used.
    brands: [],
  };
}

type Schema = { type?: unknown; properties?: Record<string, Record<string, unknown>>; required?: string[] };

/**
 * One agent tool as a BrainChat tool. BrainChat's tools are strict, so every property becomes
 * required but nullable, and nulls are dropped before the call (the tool sees only what the
 * model filled in). runChat removes value limits (minimum…) the strict mode does not accept.
 */
export function toChatTool(tool: Tool, ctx: AgentContext): ChatTool {
  const schema = tool.inputSchema as Schema;
  const properties = Object.fromEntries(
    Object.entries(schema.properties ?? {}).map(([key, value]) => [key, { anyOf: [value, { type: "null" }], ...(typeof value.description === "string" ? { description: value.description } : {}) }]),
  );
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: { type: "object", additionalProperties: false, required: Object.keys(properties), properties },
    // Many tools: strict mode's per-request limits; inputs are still checked against the schema.
    strict: false,
    async run(input) {
      const args = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== null && value !== undefined));
      try {
        const result = await tool.run(ctx, args);
        return JSON.stringify(result.data).slice(0, 40_000);
      } catch (error) {
        return { error: error instanceof ToolError || error instanceof Error ? error.message : "The tool failed." };
      }
    },
  };
}

/**
 * The agent tools BrainChat may use for this staff member, as chat tools. Agora sales need the
 * Reporting permission (platform.reporting.view), like the Reporting pages.
 */
export function agentChatTools(ctx: AgentContext, options: { staffRole: PlatformRole; names?: readonly string[] }): ChatTool[] {
  const sales = platformCan(options.staffRole, PLATFORM_PERMISSIONS.viewReporting);
  return (options.names ?? BRAINCHAT_AGENT_TOOLS).flatMap((name) => {
    if (!sales && SALES_TOOL_NAMES.includes(name)) return [];
    const tool = findTool(ctx, name);
    return tool && tool.effect === "read" ? [toChatTool(tool, ctx)] : [];
  });
}
