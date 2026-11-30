import {
  DEFAULT_APPS_SETTING_KEY,
  DISABLED_APPS_SETTING_KEY,
  isNiche,
  NICHES,
  parseDefaultAppsByNiche,
  parseDisabledApps,
  withAppDisabled,
  type Niche,
} from "@pubcommand/core";
import type { Prisma } from "@prisma/client";
import { rawPrisma } from "./client";
import { appendPlatformAudit } from "./platform";

type SettingsClient = Pick<Prisma.TransactionClient, "platformSetting">;

/**
 * The saved default apps for every niche (Admin → Apps → Defaults by niche). A niche never saved
 * uses the General list; null means not set at all (every plan app starts on). Stored value:
 * { byNiche: { finance?, health?, general? } }; an older { enabled } counts as General.
 */
export async function readDefaultAppsByNiche(client: SettingsClient = rawPrisma()): Promise<Record<Niche, string[] | null>> {
  const row = await client.platformSetting.findUnique({ where: { key: DEFAULT_APPS_SETTING_KEY } });
  return parseDefaultAppsByNiche(row?.value);
}

/** The raw stored value, for showing which niches have their own list. */
export async function readDefaultAppsSetting(client: SettingsClient = rawPrisma()): Promise<unknown> {
  return (await client.platformSetting.findUnique({ where: { key: DEFAULT_APPS_SETTING_KEY } }))?.value ?? null;
}

/**
 * The apps a new organization of this niche starts with switched on.
 * Null when staff never set it: then every app on the plan starts on.
 * Apps on the plan but not in this list start switched off; the org can turn them on.
 */
export async function readDefaultAppIds(client: SettingsClient = rawPrisma(), niche: Niche = "general"): Promise<string[] | null> {
  return (await readDefaultAppsByNiche(client))[niche];
}

/** Saves one niche's list. `moduleIds: null` removes the niche's own list (it then uses General). */
export async function saveDefaultAppIds(input: {
  actorId: string;
  niche: string;
  moduleIds: readonly string[] | null;
  allowedModuleIds: readonly string[];
}): Promise<string[] | null> {
  if (!isNiche(input.niche)) throw new Error("Unknown niche.");
  const allowed = new Set(input.allowedModuleIds);
  const enabled = input.moduleIds ? [...new Set(input.moduleIds)].filter((id) => allowed.has(id)).sort() : null;
  const row = await rawPrisma().platformSetting.findUnique({ where: { key: DEFAULT_APPS_SETTING_KEY } });
  const stored = (row?.value ?? {}) as { byNiche?: Record<string, unknown>; enabled?: unknown };
  const byNiche: Record<string, string[]> = {};
  for (const niche of NICHES) {
    const own = stored.byNiche?.[niche] ?? (niche === "general" ? stored.enabled : undefined);
    const list = niche === input.niche ? enabled : Array.isArray(own) ? own.filter((id): id is string => typeof id === "string") : null;
    if (list) byNiche[niche] = list;
  }
  await rawPrisma().platformSetting.upsert({
    where: { key: DEFAULT_APPS_SETTING_KEY },
    create: { key: DEFAULT_APPS_SETTING_KEY, value: { byNiche }, updatedById: input.actorId },
    update: { value: { byNiche }, updatedById: input.actorId },
  });
  await appendPlatformAudit({
    actorId: input.actorId,
    action: enabled ? "platform.default_apps.changed" : "platform.default_apps.cleared",
    targetType: "platform_setting",
    targetId: `${DEFAULT_APPS_SETTING_KEY}:${input.niche}`,
    metadata: { niche: input.niche, enabled: enabled ? enabled.join(",") : "general fallback" },
  });
  return enabled;
}

/** Apps switched off for every organization (Admin → Apps). Never throws: unreadable means none. */
export async function readDisabledApps(client: SettingsClient = rawPrisma()): Promise<string[]> {
  try {
    const row = await client.platformSetting.findUnique({ where: { key: DISABLED_APPS_SETTING_KEY } });
    return parseDisabledApps(row?.value);
  } catch (error) {
    console.error(`[apps] could not read disabled apps: ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
}

/** Switches one app off (or back on) for every organization. Returns the new list. */
export async function setAppDisabledGlobally(input: {
  actorId: string;
  moduleId: string;
  disabled: boolean;
  allowedModuleIds: readonly string[];
}): Promise<string[]> {
  if (!input.allowedModuleIds.includes(input.moduleId)) throw new Error("Unknown app.");
  const current = await readDisabledApps();
  const disabled = withAppDisabled(current, input.moduleId, input.disabled);
  await rawPrisma().platformSetting.upsert({
    where: { key: DISABLED_APPS_SETTING_KEY },
    create: { key: DISABLED_APPS_SETTING_KEY, value: { disabled }, updatedById: input.actorId },
    update: { value: { disabled }, updatedById: input.actorId },
  });
  await appendPlatformAudit({
    actorId: input.actorId,
    action: input.disabled ? "platform.app.disabled" : "platform.app.enabled",
    targetType: "platform_setting",
    targetId: `${DISABLED_APPS_SETTING_KEY}:${input.moduleId}`,
    metadata: { moduleId: input.moduleId },
  });
  return disabled;
}
