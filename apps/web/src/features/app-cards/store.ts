import { rawPrisma } from "@pubcommand/db";
import type { AppCardSettings } from "@/lib/apps";
import { ADMIN_MENU_SETTING_KEY, parseAdminMenuLayout, type AdminMenuLayout } from "@/features/navigation/admin-nav";
import { MENU_LAYOUT_SETTING_KEY, parseMenuLayout, type MenuLayout } from "@/features/navigation/menu-layout";

/** Card artwork staff may upload. SVG is not accepted: uploads are served as-is. */
export const APP_CARD_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const APP_CARD_IMAGE_MAX_BYTES = 2 * 1024 * 1024;

/**
 * Staff settings for every app card (Admin → App cards), without the image bytes. Never throws:
 * if the table can't be read, dashboards fall back to the built-in cards.
 */
export async function loadAppCardSettings(): Promise<AppCardSettings> {
  try {
    const rows = await rawPrisma().appCard.findMany({
      select: { moduleId: true, name: true, onDashboard: true, position: true, imageMime: true, iconLightMime: true, iconDarkMime: true, updatedAt: true },
    });
    return Object.fromEntries(
      rows.map((row) => {
        const version = row.updatedAt.getTime();
        return [
          row.moduleId,
          {
            name: row.name,
            onDashboard: row.onDashboard,
            position: row.position,
            imageVersion: row.imageMime ? version : null,
            iconLightVersion: row.iconLightMime ? version : null,
            iconDarkVersion: row.iconDarkMime ? version : null,
          },
        ];
      }),
    );
  } catch (error) {
    console.error(`[app-cards] could not load card settings, using defaults: ${error instanceof Error ? error.message : String(error)}`);
    return {};
  }
}

export async function saveAppCard(input: {
  moduleId: string;
  actorId: string;
  data: {
    name?: string | null;
    onDashboard?: boolean | null;
    position?: number | null;
    imageMime?: string | null;
    imageData?: Uint8Array | null;
    iconLightMime?: string | null;
    iconLightData?: Uint8Array | null;
    iconDarkMime?: string | null;
    iconDarkData?: Uint8Array | null;
  };
}): Promise<void> {
  const { imageData, iconLightData, iconDarkData, ...fields } = input.data;
  const copy = (value: Uint8Array | null) => (value ? new Uint8Array(value) : null);
  const bytes = {
    ...(imageData === undefined ? {} : { imageData: copy(imageData) }),
    ...(iconLightData === undefined ? {} : { iconLightData: copy(iconLightData) }),
    ...(iconDarkData === undefined ? {} : { iconDarkData: copy(iconDarkData) }),
  };
  await rawPrisma().appCard.upsert({
    where: { moduleId: input.moduleId },
    create: { moduleId: input.moduleId, ...fields, ...bytes, updatedById: input.actorId },
    update: { ...fields, ...bytes, updatedById: input.actorId },
    // Not the whole row back: it can hold megabytes of artwork.
    select: { moduleId: true },
  });
}

/** Writes every listed app's position (0, 1, 2… in the given order) in one transaction. */
export async function saveAppCardOrder(input: { moduleIds: string[]; actorId: string }): Promise<void> {
  await rawPrisma().$transaction(
    input.moduleIds.map((moduleId, position) =>
      rawPrisma().appCard.upsert({
        where: { moduleId },
        create: { moduleId, position, updatedById: input.actorId },
        update: { position, updatedById: input.actorId },
        select: { moduleId: true },
      }),
    ),
  );
}

export async function readAppCardImage(moduleId: string): Promise<{ mime: string; data: Uint8Array } | null> {
  const row = await rawPrisma().appCard.findUnique({ where: { moduleId }, select: { imageMime: true, imageData: true } });
  return row?.imageMime && row.imageData ? { mime: row.imageMime, data: row.imageData } : null;
}

/** A round sidebar icon (Console → Apps → Menu & icons) for one theme. */
export async function readAppCardIcon(moduleId: string, theme: "light" | "dark"): Promise<{ mime: string; data: Uint8Array } | null> {
  const row = await rawPrisma().appCard.findUnique({
    where: { moduleId },
    select: { iconLightMime: true, iconLightData: true, iconDarkMime: true, iconDarkData: true },
  });
  if (!row) return null;
  if (theme === "dark") return row.iconDarkMime && row.iconDarkData ? { mime: row.iconDarkMime, data: row.iconDarkData } : null;
  return row.iconLightMime && row.iconLightData ? { mime: row.iconLightMime, data: row.iconLightData } : null;
}

/** Sidebar icons are small: 512 KB is plenty for a 256 × 256 image. */
export const APP_ICON_MAX_BYTES = 512 * 1024;

/** The organization sidebar's saved order (sections and apps), or null for the built-in order. Never throws. */
export async function loadMenuLayout(): Promise<MenuLayout | null> {
  try {
    const row = await rawPrisma().platformSetting.findUnique({ where: { key: MENU_LAYOUT_SETTING_KEY } });
    return parseMenuLayout(row?.value);
  } catch (error) {
    console.error(`[menu] could not load the sidebar order, using the built-in one: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/** Saves the sidebar order; null goes back to the built-in order. */
export async function saveMenuLayout(input: { layout: MenuLayout | null; actorId: string }): Promise<void> {
  if (!input.layout) {
    await rawPrisma().platformSetting.deleteMany({ where: { key: MENU_LAYOUT_SETTING_KEY } });
    return;
  }
  await rawPrisma().platformSetting.upsert({
    where: { key: MENU_LAYOUT_SETTING_KEY },
    create: { key: MENU_LAYOUT_SETTING_KEY, value: input.layout, updatedById: input.actorId },
    update: { value: input.layout, updatedById: input.actorId },
  });
}

/** The console sidebar's saved order, or null for the built-in order. Never throws. */
export async function loadAdminMenuLayout(): Promise<AdminMenuLayout | null> {
  try {
    const row = await rawPrisma().platformSetting.findUnique({ where: { key: ADMIN_MENU_SETTING_KEY } });
    return parseAdminMenuLayout(row?.value);
  } catch (error) {
    console.error(`[menu] could not load the console menu order, using the built-in one: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/** Saves the console sidebar's order; null goes back to the built-in order. */
export async function saveAdminMenuLayout(input: { layout: AdminMenuLayout | null; actorId: string }): Promise<void> {
  if (!input.layout) {
    await rawPrisma().platformSetting.deleteMany({ where: { key: ADMIN_MENU_SETTING_KEY } });
    return;
  }
  await rawPrisma().platformSetting.upsert({
    where: { key: ADMIN_MENU_SETTING_KEY },
    create: { key: ADMIN_MENU_SETTING_KEY, value: input.layout, updatedById: input.actorId },
    update: { value: input.layout, updatedById: input.actorId },
  });
}

/** The image type from the file's first bytes (not its name or the browser's claim), or null. */
export function sniffCardImage(bytes: Uint8Array): (typeof APP_CARD_IMAGE_TYPES)[number] | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}
