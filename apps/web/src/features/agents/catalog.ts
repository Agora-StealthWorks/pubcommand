import type { AccessSubject } from "@pubcommand/core";
import { moduleRegistry } from "@pubcommand/modules";
import type { AgentContext } from "./context";
import { BLOCKED_PAGES } from "./page-bridge";
import type { Tool } from "./tool-kit";
import { allTools } from "./tools";

/**
 * The permission levels of AI agents (Console → AI Agents → Permissions), built from the tool
 * registry itself so it never goes stale: every tool's `available(ctx)` is asked with three made-up
 * agents (an organization agent whose role has every permission in every app, a read-only platform
 * agent, and a platform agent with "Can make admin changes"). The app permission an organization
 * agent needs is what `available` checked (recorded while it ran), plus the tool's own `permission`
 * (e.g. websites.write) for changes.
 */

export type CatalogTool = {
  name: string;
  title: string;
  description: string;
  readOnly: boolean;
  /** Organization agents get it; with the app permissions it needs (empty: every organization agent). */
  organization: { permissions: string[] } | null;
  /** Platform agents: "read" (every platform agent), "admin" (only with "Can make admin changes"), or null. */
  platform: "read" | "admin" | null;
};

const ORG_ID = "00000000-0000-4000-8000-000000000001";
const BRAND_ID = "00000000-0000-4000-8000-000000000002";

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

function context(scope: AgentContext["scope"], allowAdminActions: boolean, seen?: Set<string>): AgentContext {
  return {
    scope,
    allowAdminActions,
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

/** Every tool with the agents that get it, in registry order. `tools` is for tests. */
export function toolCatalog(tools: Tool[] = allTools()): CatalogTool[] {
  const platformRead = context("platform", false);
  const platformAdmin = context("platform", true);
  const seenNames = new Set<string>();
  const out: CatalogTool[] = [];
  for (const tool of tools) {
    if (seenNames.has(tool.name)) continue;
    seenNames.add(tool.name);
    const seen = new Set<string>();
    const forOrg = offered(tool, context("organization", false, seen));
    const permissions = forOrg ? [...new Set([...[...seen].filter((permission) => permission in moduleRegistry.permissionModules()), ...(tool.permission ? [tool.permission] : [])])] : [];
    const read = offered(tool, platformRead);
    out.push({
      name: tool.name,
      title: tool.title,
      description: tool.description,
      readOnly: tool.readOnly,
      organization: forOrg ? { permissions } : null,
      platform: read ? "read" : offered(tool, platformAdmin) ? "admin" : null,
    });
  }
  return out;
}

/** Plain-language summaries of each level, for the Permissions page. */
export const PERMISSION_LEVELS = {
  organization: {
    title: "Organization agent",
    can: "Works only in its own organization and only in the brands its user can open. Each app's tools appear only when the organization has the app and the agent's role can read it; changing or publishing needs the same permission a person would need (shown next to each tool). Publishing waits for approval unless the organization lets agents publish. It can also use the apps through their own pages (open_page, submit_form) with the same rules.",
    cannot: "It never sees another organization, never names an organization, and cannot open these pages:",
  },
  platformRead: {
    title: "Platform agent (read only)",
    can: "Belongs to a super admin and reads the whole platform: the Master Brain, every organization's Brain, organizations, users, audit logs, jobs, AI usage, reports and reviews. Secrets, password hashes and session data are never returned.",
    cannot: "It makes no admin changes: tools that change things are not offered (or are refused) until a super admin turns on \"Can make admin changes\".",
  },
  platformAdmin: {
    title: "Platform agent with \"Can make admin changes\"",
    can: "Everything a read-only platform agent can do, plus the changes below. Each change needs a reason and is written to the platform audit log, like a super admin's change in the console.",
    cannot: "Deliberately left out: deleting or purging organizations and users, deleting a brand that has content, passwords, 2FA, impersonation, staff changes and domains.",
  },
} as const;

export { BLOCKED_PAGES };
