import {
  adjustableModule,
  classifyPermissions,
  groupAppChangeBlocked,
  groupLevelOptions,
  parseGroupAppChoice,
  type GroupAppLevel,
} from "@pubcommand/core";
import { moduleRegistry } from "@pubcommand/modules";
import { roleAccessSections } from "@/lib/role-access";

export type GroupAppSection = { id: string; name: string; icon: string; levels: GroupAppLevel[] };

/** Apps a group can give access to: the listed (entitled) catalog apps that have read or write permissions. */
export function groupAppSections(entitledModuleIds: readonly string[]): GroupAppSection[] {
  const classified = classifyPermissions(moduleRegistry.all());
  return roleAccessSections(entitledModuleIds)
    .included.filter((section) => section.levels.length > 0 && adjustableModule(section.id, classified))
    .map((section) => ({ id: section.id, name: section.name, icon: section.icon, levels: groupLevelOptions(section.id, classified) }));
}

/** Every app id, for the console (platform groups and roles are not limited to one organization's plan). */
export function allModuleIds(): string[] {
  return [...new Set(moduleRegistry.all().map((manifest) => manifest.planEntitlement))];
}

/**
 * Reads the `app:<moduleId>` selects of a group's access form. Only apps in `sections` are read,
 * so an app the organization does not have can never be set (it is not offered, and a forged
 * field is ignored). Returns an error message for a level the app does not have.
 */
export function readGroupAppForm(formData: FormData, sections: readonly GroupAppSection[]): { desired: Record<string, GroupAppLevel | "NONE"> } | { error: string } {
  const classified = classifyPermissions(moduleRegistry.all());
  const desired: Record<string, GroupAppLevel | "NONE"> = {};
  for (const section of sections) {
    const raw = formData.get(`app:${section.id}`);
    if (raw === null) continue;
    const level = parseGroupAppChoice(String(raw));
    if (!level) return { error: `Choose a level for ${section.name}.` };
    const blocked = groupAppChangeBlocked({ moduleId: section.id, level, moduleEntitled: true, classified });
    if (blocked) return { error: `${section.name}: ${blocked}` };
    desired[section.id] = level;
  }
  return { desired };
}
