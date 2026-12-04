import type { ClassifiedPermission } from "./member-access";
import { isRoleAppLevel, roleAppLevelPermissions, SELF_LOCKOUT_PERMISSIONS, type RoleAppLevel } from "./role-access";

/**
 * AI agent levels: the one definition of what an AI agent may do (AI Agents MCP).
 *
 * Every MCP tool declares an effect (read, write, delete or admin) and every level allows a set
 * of effects. Inside an organization a level also stands for a set of app permissions, built
 * with the same per-app levels as roles (VIEW / EDIT / MANAGE, role-access.ts), so `can()` stays
 * the only permission check. Pure data and helpers only: the subject is built in
 * packages/db (loadAgentSubject) and the tool gate in apps/web (features/agents/tools.ts).
 */

/** What a tool does. Viewers: read. Editors: read and write. Admins: all four. */
export type ToolEffect = "read" | "write" | "delete" | "admin";

export const TOOL_EFFECTS: readonly ToolEffect[] = ["read", "write", "delete", "admin"];

export const TOOL_EFFECT_LABELS: Record<ToolEffect, string> = {
  read: "Reads",
  write: "Creates and edits",
  delete: "Deletes or merges (undoable)",
  admin: "Admin change",
};

export function isToolEffect(value: unknown): value is ToolEffect {
  return typeof value === "string" && (TOOL_EFFECTS as readonly string[]).includes(value);
}

export type AgentLevelAudience = "org" | "platform";

export const AGENT_LEVEL_IDS = ["org_viewer", "org_editor", "org_admin", "platform_viewer", "platform_editor", "platform_admin", "custom"] as const;
export type AgentLevel = (typeof AGENT_LEVEL_IDS)[number];

export type AgentLevelDefinition = {
  id: AgentLevel;
  label: string;
  /** One or two plain sentences: what an agent at this level can do. */
  description: string;
  /** org: set by organization admins and shown in organizations. platform: console only. Custom is both. */
  audience: AgentLevelAudience | "both";
  /** The effects its tools may have. Custom: worked out from its custom access (customEffects). */
  effects: readonly ToolEffect[];
  /** The per-app level it stands for inside an organization (null for Custom). */
  appLevel: Exclude<RoleAppLevel, "NONE"> | null;
};

export const AGENT_LEVELS: readonly AgentLevelDefinition[] = [
  {
    id: "org_viewer",
    label: "Org Viewer",
    description: "Reads every app the organization has (Brain, calendar, track record, reporting, funnels and the rest). Makes no changes.",
    audience: "org",
    effects: ["read"],
    appLevel: "VIEW",
  },
  {
    id: "org_editor",
    label: "Org Editor",
    description: "Everything a Viewer can do, plus create, edit and publish content (publishing still follows \"Allow publishing by AI agents\"). No deletes, merges, settings or admin.",
    audience: "org",
    effects: ["read", "write"],
    appLevel: "EDIT",
  },
  {
    id: "org_admin",
    label: "Org Admin",
    description: "Everything an Editor can do, plus the organization's admin functions, including deletes and merges through undoable tools that need a reason. Never manages agents, people, domains, billing or passwords.",
    audience: "org",
    effects: ["read", "write", "delete", "admin"],
    appLevel: "MANAGE",
  },
  {
    id: "platform_viewer",
    label: "Platform Viewer",
    description: "Reads any organization's Brain, calendar, track record and reporting, plus platform monitoring, usage and the Master Brain. Makes no changes.",
    audience: "platform",
    effects: ["read"],
    appLevel: "VIEW",
  },
  {
    id: "platform_editor",
    label: "Platform Editor",
    description: "Everything a Platform Viewer can do, plus content changes in any organization (the same things an Org Editor can do).",
    audience: "platform",
    effects: ["read", "write"],
    appLevel: "EDIT",
  },
  {
    id: "platform_admin",
    label: "Platform Admin",
    description: "Platform-wide admin changes (each needs a reason and is audited), with undoable deletes and merges. Never manages agents.",
    audience: "platform",
    effects: ["read", "write", "delete", "admin"],
    appLevel: "MANAGE",
  },
  {
    id: "custom",
    label: "Custom",
    description: "Hand-picked access. In an organization: None, View, Edit or Manage per app, set by its admins. On the platform: the platform permissions a platform admin turns on.",
    audience: "both",
    effects: ["read", "write", "delete", "admin"],
    appLevel: null,
  },
];

const BY_ID = new Map(AGENT_LEVELS.map((level) => [level.id, level]));

export function isAgentLevel(value: unknown): value is AgentLevel {
  return typeof value === "string" && BY_ID.has(value as AgentLevel);
}

export function agentLevel(level: AgentLevel): AgentLevelDefinition {
  return BY_ID.get(level)!;
}

export function agentLevelLabel(level: string): string {
  return isAgentLevel(level) ? agentLevel(level).label : "Custom";
}

export function isPlatformLevel(level: AgentLevel): boolean {
  return agentLevel(level).audience === "platform";
}

/** The levels organization people may ever see or pick (never a platform level). */
export const ORG_LEVELS: readonly AgentLevel[] = ["org_viewer", "org_editor", "org_admin", "custom"];

/** The levels for platform agents (console only). */
export const PLATFORM_LEVELS: readonly AgentLevel[] = ["platform_viewer", "platform_editor", "platform_admin", "custom"];

/** The levels an agent of this scope can have. */
export function levelsForScope(scope: "organization" | "platform"): readonly AgentLevel[] {
  return scope === "platform" ? PLATFORM_LEVELS : ORG_LEVELS;
}

/** The per-app level a (non-custom) level stands for inside an organization. */
export function orgAppLevelFor(level: AgentLevel): Exclude<RoleAppLevel, "NONE"> | null {
  return agentLevel(level).appLevel;
}

/**
 * Custom access, stored on ai_agents.custom_access.
 *   apps:     per-app level inside the organization (never above MANAGE). Missing app = NONE.
 *   platform: platform agents only, the platform effects a platform admin turned on (read is always on).
 */
export type CustomAgentAccess = {
  apps?: Record<string, RoleAppLevel>;
  platform?: ToolEffect[];
};

/** A stored custom_access value, cleaned: unknown apps levels and effects are dropped. */
export function parseCustomAccess(value: unknown): CustomAgentAccess {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>;
  const apps: Record<string, RoleAppLevel> = {};
  if (raw.apps && typeof raw.apps === "object" && !Array.isArray(raw.apps)) {
    for (const [moduleId, level] of Object.entries(raw.apps as Record<string, unknown>)) {
      if (typeof level === "string" && isRoleAppLevel(level) && /^[a-z0-9-]{1,60}$/.test(moduleId)) apps[moduleId] = level;
    }
  }
  const platform = Array.isArray(raw.platform) ? [...new Set(raw.platform.filter(isToolEffect))] : [];
  return { ...(Object.keys(apps).length ? { apps } : {}), ...(platform.length ? { platform } : {}) };
}

/**
 * The effects a Custom agent gets from its custom access (read is always allowed). For an
 * organization Custom agent, delete and admin here only mean "on some app": each delete or admin
 * tool and server action also needs MANAGE on its own app (agentAllowsIn).
 */
export function customEffects(scope: "organization" | "platform", custom: CustomAgentAccess | null | undefined): ToolEffect[] {
  const out = new Set<ToolEffect>(["read"]);
  if (scope === "platform") {
    for (const effect of custom?.platform ?? []) out.add(effect);
    return TOOL_EFFECTS.filter((effect) => out.has(effect));
  }
  const levels = Object.values(custom?.apps ?? {});
  if (levels.some((level) => level === "EDIT" || level === "MANAGE")) out.add("write");
  if (levels.includes("MANAGE")) {
    out.add("delete");
    out.add("admin");
  }
  return TOOL_EFFECTS.filter((effect) => out.has(effect));
}

/**
 * The effects an agent may use. Agents migrated from the old role-based setup (access_from_role)
 * keep exactly their role: every effect, and the role's permissions decide.
 */
export function agentEffects(input: { level: AgentLevel; scope: "organization" | "platform"; customAccess?: CustomAgentAccess | null; accessFromRole?: boolean }): ToolEffect[] {
  if (input.level === "custom") return input.accessFromRole ? [...TOOL_EFFECTS] : customEffects(input.scope, input.customAccess);
  return [...agentLevel(input.level).effects];
}

/** True when a level allows a tool effect. For Custom, pass its custom access (and scope). */
export function levelAllows(level: AgentLevel, effect: ToolEffect, custom?: { scope: "organization" | "platform"; access?: CustomAgentAccess | null; accessFromRole?: boolean }): boolean {
  if (level !== "custom") return agentLevel(level).effects.includes(effect);
  return agentEffects({ level, scope: custom?.scope ?? "organization", customAccess: custom?.access, accessFromRole: custom?.accessFromRole }).includes(effect);
}

/** What agentAllowsIn needs to know of an agent. */
export type AgentEffectInput = { level: AgentLevel; scope: "organization" | "platform"; customAccess?: CustomAgentAccess | null; accessFromRole?: boolean };

/**
 * True when an agent may use an effect on one app (moduleId). Same as its effects for every
 * level, except an organization Custom agent (not kept from its role): delete and admin need
 * MANAGE on that app, so MANAGE on Charts never lets it delete in the calendar. A delete or admin
 * with no known app is refused for such an agent.
 */
export function agentAllowsIn(input: AgentEffectInput, effect: ToolEffect, moduleId: string | null | undefined): boolean {
  if (!agentEffects(input).includes(effect)) return false;
  if (input.level !== "custom" || input.scope !== "organization" || input.accessFromRole) return true;
  if (effect !== "delete" && effect !== "admin") return true;
  return Boolean(moduleId) && input.customAccess?.apps?.[moduleId!] === "MANAGE";
}

/** The lowest level of each audience that allows an effect (for the Permissions page). */
export function minimumLevel(effect: ToolEffect, audience: AgentLevelAudience): AgentLevel {
  const order: AgentLevel[] = audience === "org" ? ["org_viewer", "org_editor", "org_admin"] : ["platform_viewer", "platform_editor", "platform_admin"];
  return order.find((level) => agentLevel(level).effects.includes(effect)) ?? order[order.length - 1]!;
}

/**
 * Things no AI agent ever does, whatever its level: change people's passwords, 2FA or sign-ins;
 * change people's roles or remove people; impersonate; manage platform staff, agents or agent
 * users, domains or billing; purge organizations or users. Inviting a person into an
 * organization is a Platform Admin tool only (audited, needs a reason); no organization agent
 * manages people. The permission keys in AGENT_NEVER_PERMISSIONS are taken out of every agent's
 * subject, including agents kept from their role (loadAgentSubject), and the page bridge keeps
 * every agent off the people, roles, groups, agents, billing and domains pages.
 */
export const AGENT_NEVER: readonly { key: string; what: string }[] = [
  { key: "agents.manage", what: "Manage AI agents, their levels and their users" },
  { key: "settings.users.manage", what: "Change people's roles or remove people (inviting someone into an organization is a Platform Admin tool only, audited and with a reason)" },
  { key: "settings.roles.manage", what: "Change what roles can do" },
  { key: "domains.manage", what: "Buy, connect or remove domains" },
  { key: "billing", what: "Billing and plan payments" },
  { key: "passwords", what: "Set or reset people's passwords" },
  { key: "two-factor", what: "Change people's two-factor sign-in or how they sign in" },
  { key: "impersonation", what: "Sign in as someone else" },
  { key: "platform.staff", what: "Manage platform staff" },
  { key: "purge", what: "Purge organizations or users" },
  { key: "promo-drafts", what: "Read other people's promo drafts (View promo drafts)" },
];

/** Organization permission keys no agent level ever gets. */
export const AGENT_NEVER_PERMISSIONS: readonly string[] = [
  ...new Set([
    "agents.manage",
    "settings.users.manage",
    "settings.roles.manage",
    "domains.manage",
    // Agents never read other people's promo drafts (draft copy before the project opens it).
    "editorial.drafts.view_all",
    ...SELF_LOCKOUT_PERMISSIONS,
  ]),
].sort();

/** True for permissions an Editor never gets even when an app classifies them as write: anything named *.manage. */
function adminClass(permission: ClassifiedPermission): boolean {
  return permission.access === "admin" || /\.manage$/.test(permission.key);
}

/**
 * The exact organization permission keys an agent level stands for, over the given apps
 * (normally the organization's entitled apps; can() checks entitlement again). Never includes
 * AGENT_NEVER_PERMISSIONS. Editors never get admin-class keys. Custom: per-app levels from
 * custom.apps (MANAGE at most); platform Custom maps its platform effects to VIEW / EDIT / MANAGE.
 */
export function agentLevelPermissions(input: {
  level: AgentLevel;
  scope: "organization" | "platform";
  customAccess?: CustomAgentAccess | null;
  classified: readonly ClassifiedPermission[];
  moduleIds?: readonly string[];
}): string[] {
  const modules = [...new Set(input.moduleIds ?? input.classified.map((permission) => permission.moduleId))];
  const levelOf = (moduleId: string): RoleAppLevel => {
    if (input.level !== "custom") return orgAppLevelFor(input.level) ?? "NONE";
    if (input.scope === "platform") {
      const effects = customEffects("platform", input.customAccess);
      return effects.includes("admin") ? "MANAGE" : effects.includes("write") ? "EDIT" : "VIEW";
    }
    return input.customAccess?.apps?.[moduleId] ?? "NONE";
  };
  const never = new Set(AGENT_NEVER_PERMISSIONS);
  const out = new Set<string>();
  for (const moduleId of modules) {
    const level = levelOf(moduleId);
    if (level === "NONE") continue;
    const keys = new Set(roleAppLevelPermissions(moduleId, level, input.classified));
    for (const permission of input.classified) {
      if (permission.moduleId !== moduleId || !keys.has(permission.key) || never.has(permission.key)) continue;
      if (level !== "MANAGE" && adminClass(permission)) continue;
      out.add(permission.key);
    }
  }
  return [...out].sort();
}
