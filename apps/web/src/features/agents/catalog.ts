import { AGENT_LEVELS, AGENT_NEVER, AGENT_NEVER_PERMISSIONS, agentLevel, classifyPermissions, minimumLevel, type AccessSubject, type AgentLevel, type ToolEffect } from "@pubcommand/core";
import { moduleRegistry } from "@pubcommand/modules";
import type { AgentContext } from "./context";
import { BLOCKED_PAGES } from "./page-bridge";
import type { Tool } from "./tool-kit";
import { allTools, toolAnnotations } from "./tools";

/**
 * What every AI agent level can do (Console → AI Agents MCP → Permissions, the agent pages' "Can do"
 * lists), built from the tool registry itself so it never goes stale. Two facts decide a tool:
 *   - its effect (read, write, delete, admin): the lowest org and platform level that allows it
 *     (packages/core/src/agent-levels.ts);
 *   - its `available(ctx)`, asked once with a made-up organization agent whose subject has every
 *     permission (recording the permissions it checks), and once with a made-up platform agent.
 * The tool's own `permission` (e.g. websites.write) is added to what organization agents need.
 */

export type CatalogTool = {
  name: string;
  title: string;
  description: string;
  effect: ToolEffect;
  /** Group: the tool's `area`, else the app of the first permission it checks, else "platform" / "general". */
  area: string;
  /** Delete tools: how to undo them. */
  undo: string | null;
  /** True for read tools (kept for older screens). */
  readOnly: boolean;
  /** MCP annotations sent in tools/list. */
  annotations: ReturnType<typeof toolAnnotations>;
  /** Organization agents: the lowest org level that gets it, and the app permissions it needs (empty: none). */
  organization: { minLevel: AgentLevel; permissions: string[] } | null;
  /** Platform agents: the lowest platform level that gets it. */
  platform: { minLevel: AgentLevel } | null;
};

const ORG_ID = "00000000-0000-4000-8000-000000000001";
const BRAND_ID = "00000000-0000-4000-8000-000000000002";
const ALL_EFFECTS: ToolEffect[] = ["read", "write", "delete", "admin"];

/** A subject allowed everything in every app; `seen` collects the permissions asked about. */
function fullSubject(seen?: Set<string>): AccessSubject {
  const modules = moduleRegistry.permissionModules();
  const permissionModules = seen
    ? new Proxy(modules, {
        get(target, key) {
          if (typeof key === "string") seen.add(key);
          return Reflect.get(target, key);
        },
      })
    : modules;
  return {
    userId: "00000000-0000-4000-8000-000000000003",
    organizationId: ORG_ID,
    roleId: "catalog",
    membershipBrandId: null,
    membershipWorkspaceId: null,
    grants: Object.keys(modules).map((permission) => ({ permission, effect: "allow" as const, brandId: null, workspaceId: null, roleId: "catalog" })),
    exclusions: [],
    entitledModuleIds: [...new Set([...moduleRegistry.all().map((manifest) => manifest.id), ...Object.values(modules)])],
    permissionModules,
  };
}

function context(scope: AgentContext["scope"], seen?: Set<string>): AgentContext {
  return {
    scope,
    level: scope === "platform" ? "platform_admin" : "org_admin",
    effects: ALL_EFFECTS,
    allowAdminActions: scope === "platform",
    organization: { id: ORG_ID, slug: "catalog", name: "Catalog" },
    origin: "https://catalog.invalid",
    host: "catalog.invalid",
    agent: { id: "catalog", name: "Catalog", platform: "other", userId: "00000000-0000-4000-8000-000000000003", ownerUserId: "00000000-0000-4000-8000-000000000003" },
    tokenId: "catalog",
    subject: fullSubject(seen),
    brands: [{ id: BRAND_ID, name: "Brand", slug: "brand" }],
  };
}

function offered(tool: Tool, ctx: AgentContext): boolean {
  try {
    return tool.available(ctx) === true;
  } catch {
    return false;
  }
}

const ORG_ORDER: AgentLevel[] = ["org_viewer", "org_editor", "org_admin"];

/**
 * The lowest org level that gets a tool: its effect's level, raised to the level whose app
 * permissions include every permission it checks (read → Viewer, write → Editor, admin or
 * *.manage → Admin). Null when it needs a permission no agent level ever gets.
 */
function orgSide(effect: ToolEffect, permissions: string[]): CatalogTool["organization"] {
  const classified = new Map(classifyPermissions(moduleRegistry.all()).map((permission) => [permission.key, permission.access]));
  let rank = ORG_ORDER.indexOf(minimumLevel(effect, "org"));
  for (const permission of permissions) {
    if (AGENT_NEVER_PERMISSIONS.includes(permission)) return null;
    const access = classified.get(permission);
    const needed = access === "admin" || /\.manage$/.test(permission) ? 2 : access === "write" ? 1 : 0;
    rank = Math.max(rank, needed);
  }
  return { minLevel: ORG_ORDER[rank]!, permissions };
}

/** Every tool with the levels that get it, in registry order. `tools` is for tests. */
export function toolCatalog(tools: Tool[] = allTools()): CatalogTool[] {
  const platformCtx = context("platform");
  const modules = moduleRegistry.permissionModules();
  const seenNames = new Set<string>();
  const out: CatalogTool[] = [];
  for (const tool of tools) {
    if (seenNames.has(tool.name)) continue;
    seenNames.add(tool.name);
    const seen = new Set<string>();
    const forOrg = offered(tool, context("organization", seen));
    const permissions = forOrg ? [...new Set([...[...seen].filter((permission) => permission in modules), ...(tool.permission ? [tool.permission] : [])])] : [];
    const forPlatform = offered(tool, platformCtx);
    const firstApp = permissions[0] ? modules[permissions[0]] : undefined;
    out.push({
      name: tool.name,
      title: tool.title,
      description: tool.description,
      effect: tool.effect,
      area: tool.area ?? firstApp ?? (forOrg ? "general" : "platform"),
      undo: tool.undo ?? null,
      readOnly: tool.effect === "read",
      annotations: toolAnnotations(tool),
      organization: forOrg ? orgSide(tool.effect, permissions) : null,
      platform: forPlatform ? { minLevel: minimumLevel(tool.effect, "platform") } : null,
    });
  }
  return out;
}

/** True when an agent at `level` (not Custom) gets this tool (in an organization that has the app). */
export function levelGets(tool: CatalogTool, level: Exclude<AgentLevel, "custom">): boolean {
  const def = agentLevel(level);
  const side = def.audience === "platform" ? tool.platform : tool.organization;
  if (!side) return false;
  const order = def.audience === "platform" ? ["platform_viewer", "platform_editor", "platform_admin"] : ORG_ORDER;
  return order.indexOf(level) >= order.indexOf(side.minLevel);
}

/** The level × tool matrix: for each level (not Custom), the sorted names of the tools it gets. */
export function levelToolMatrix(catalog: CatalogTool[] = toolCatalog()): Record<Exclude<AgentLevel, "custom">, string[]> {
  const levels = AGENT_LEVELS.filter((level) => level.id !== "custom").map((level) => level.id as Exclude<AgentLevel, "custom">);
  return Object.fromEntries(levels.map((level) => [level, catalog.filter((tool) => levelGets(tool, level)).map((tool) => tool.name).sort()])) as Record<Exclude<AgentLevel, "custom">, string[]>;
}

/** Plain-language summaries for the Permissions page: each level, and what no agent ever does. */
export const PERMISSION_LEVELS = {
  levels: AGENT_LEVELS,
  organization: {
    title: "Organization agents",
    can: "Work only in their own organization and only in the brands their user can open. Each app's tools appear only when the organization has the app and the agent's level reaches it; publishing waits for approval unless the organization lets agents publish. They can also use the apps through their own pages (open_page, submit_form) with the same rules: below Admin, buttons that delete, remove, archive, merge or purge are refused.",
    cannot: "They never see another organization and cannot open these pages:",
  },
  platform: {
    title: "Platform agents",
    can: "Belong to a super admin and work across the platform. Every change needs a reason and is written to the platform audit log, like a super admin's change in the console. Secrets, password hashes and session data are never returned.",
  },
  never: AGENT_NEVER,
} as const;

export { BLOCKED_PAGES };
