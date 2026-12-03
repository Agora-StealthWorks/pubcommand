import { customEffects, parseCustomAccess, TOOL_EFFECTS, type AgentLevel, type ToolEffect } from "@pubcommand/core";
import { moduleRegistry } from "@pubcommand/modules";
import { levelGets, toolCatalog, type CatalogTool } from "./catalog";

/**
 * Plain "Can do / Can't do" lists for an agent page, worked out from the tool catalog: per area
 * (app), which kinds of change its level reaches. Short on purpose: one line per area.
 */

type FixedOrgLevel = "org_viewer" | "org_editor" | "org_admin";
export type CanDoLine = { area: string; what: string };

const EFFECT_WORDS: Record<ToolEffect, string> = {
  read: "read",
  write: "create and edit",
  delete: "delete or merge (undoable, with a reason)",
  admin: "admin changes",
};

export function areaName(area: string): string {
  if (area === "general") return "Everywhere";
  if (area === "platform") return "Platform";
  return moduleRegistry.all().find((manifest) => manifest.id === area)?.name ?? area.charAt(0).toUpperCase() + area.slice(1);
}

function words(effects: ToolEffect[]): string {
  const list = TOOL_EFFECTS.filter((effect) => effects.includes(effect)).map((effect) => EFFECT_WORDS[effect]);
  if (list.length <= 1) return list[0] ?? "";
  return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}

const APP_TO_LEVEL = { VIEW: "org_viewer", EDIT: "org_editor", MANAGE: "org_admin" } as const;

/**
 * The org level a tool area gets: a fixed level everywhere, or for Custom the area's app level
 * (areas that are not apps follow the highest effect the custom access reaches).
 */
function areaLevel(level: AgentLevel, area: string, customAccess: unknown): FixedOrgLevel | null {
  if (level === "org_viewer" || level === "org_editor" || level === "org_admin") return level;
  if (level !== "custom") return null;
  const custom = parseCustomAccess(customAccess);
  const app = custom.apps?.[area];
  if (app && app !== "NONE") return APP_TO_LEVEL[app];
  if (moduleRegistry.all().some((manifest) => manifest.id === area)) return null;
  const effects = customEffects("organization", custom);
  return effects.includes("admin") ? "org_admin" : effects.includes("write") ? "org_editor" : "org_viewer";
}

/**
 * Can do / Can't do for an organization agent at `level` (org levels or Custom). `entitled`: the
 * organization's apps (areas of apps it does not have are left out).
 */
export function orgCanDo(input: { level: AgentLevel; customAccess?: unknown; entitled?: readonly string[]; catalog?: CatalogTool[] }): { can: CanDoLine[]; cannot: CanDoLine[] } {
  const catalog = (input.catalog ?? toolCatalog()).filter((tool) => tool.organization);
  const appIds = new Set(moduleRegistry.all().map((manifest) => manifest.id));
  const areas = new Map<string, CatalogTool[]>();
  for (const tool of catalog) {
    if (input.entitled && appIds.has(tool.area) && !input.entitled.includes(tool.area)) continue;
    areas.set(tool.area, [...(areas.get(tool.area) ?? []), tool]);
  }
  const can: CanDoLine[] = [];
  const cannot: CanDoLine[] = [];
  const order = [...areas.keys()].sort((a, b) => (a === "general" ? -1 : b === "general" ? 1 : areaName(a).localeCompare(areaName(b))));
  for (const area of order) {
    const tools = areas.get(area)!;
    const level = areaLevel(input.level, area, input.customAccess);
    const got = new Set<ToolEffect>();
    const missing = new Set<ToolEffect>();
    for (const tool of tools) (level && levelGets(tool, level) ? got : missing).add(tool.effect);
    for (const effect of got) missing.delete(effect);
    if (got.size) can.push({ area: areaName(area), what: words([...got]) });
    if (missing.size) cannot.push({ area: areaName(area), what: words([...missing]) });
  }
  return { can, cannot };
}
