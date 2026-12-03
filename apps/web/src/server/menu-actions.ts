"use server";

import { PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { appendPlatformAudit } from "@pubcommand/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { applyAdminMenuOrder, applyOrgMenuOrder, menuItem, resetAdminMenuOrderAs, resetOrgMenuOrder, setNavIcon } from "@/features/app-cards/menu-admin";
import { APP_ICON_MAX_BYTES, loadAdminMenuLayout, saveAdminMenuLayout, saveAppCard, sniffCardImage } from "@/features/app-cards/store";
import { ADMIN_MENU_SETTING_KEY } from "@/features/navigation/admin-nav";
import { readSession, readStaff, staffReady } from "@/lib/auth";

/** Console → Apps → Menu & icons: the organization sidebar's order and its round icons. */

async function menuStaff() {
  const auth = await readSession();
  if (!auth.user || !auth.session) redirect("/login");
  const staff = await readStaff(auth.user.id);
  if (!staff || !staffReady(staff, auth.session) || !platformCan(staff.role, PLATFORM_PERMISSIONS.manageModules)) {
    redirect("/?error=You do not have permission.");
  }
  return { userId: auth.user.id };
}

function back(flash: { error?: string; notice?: string }, anchor?: string, menu?: "console"): never {
  const params = new URLSearchParams();
  if (menu) params.set("menu", menu);
  if (flash.error) params.set("error", flash.error);
  if (flash.notice) params.set("notice", flash.notice);
  const qs = params.toString();
  redirect(`/apps/menu${qs ? `?${qs}` : ""}${anchor ? `#${anchor}` : ""}`);
}

/**
 * Saves the drag-and-drop order, the section names and the app names. Unknown sections and apps are
 * dropped. An app name is the app's one name everywhere (its app_cards row, also the dashboard card);
 * a name equal to the built-in one, or empty, goes back to the built-in name.
 */
export async function saveMenuOrder(input: {
  sections: { id: string; apps: string[]; label?: string }[];
  names?: Record<string, string>;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { userId } = await menuStaff();
  const saved = await applyOrgMenuOrder({
    sections: Array.isArray(input?.sections) ? input.sections : [],
    ...(input?.names && typeof input.names === "object" ? { names: input.names } : {}),
    actorId: userId,
  });
  if (!saved.ok) return saved;
  revalidatePath("/apps/menu");
  return { ok: true };
}

export async function resetMenuOrder() {
  const { userId } = await menuStaff();
  await resetOrgMenuOrder({ actorId: userId });
  back({ notice: "The menu is back to the built-in order and section names. App names stay as they are." });
}

/** Saves the console sidebar's drag-and-drop order. Pages stay in their own group; unknown keys are dropped. */
export async function saveAdminMenuOrder(input: { order: string[]; children: Record<string, string[]>; labels?: Record<string, string> }): Promise<{ ok: true } | { ok: false; error: string }> {
  const { userId } = await menuStaff();
  const saved = await applyAdminMenuOrder({ order: input?.order, children: input?.children, ...(input?.labels ? { labels: input.labels } : {}), actorId: userId });
  if (!saved.ok) return saved;
  revalidatePath("/apps/menu");
  return { ok: true };
}

/** Admin console menu → Show icons: turns the console menu's round icons on or off (off by default). */
export async function setAdminMenuIcons(formData: FormData) {
  const { userId } = await menuStaff();
  const showIcons = formData.get("showIcons") === "on";
  const current = (await loadAdminMenuLayout()) ?? { order: [], children: {} };
  const rest = { ...current };
  delete rest.showIcons;
  await saveAdminMenuLayout({ layout: showIcons ? { ...rest, showIcons: true } : rest, actorId: userId });
  await appendPlatformAudit({ actorId: userId, action: "admin_menu.icons_toggled", targetType: "platform_setting", targetId: ADMIN_MENU_SETTING_KEY, metadata: { showIcons } });
  back({ notice: showIcons ? "Icons are on in the console menu." : "Icons are off in the console menu." }, "console-icons", "console");
}

export async function resetAdminMenuOrder() {
  const { userId } = await menuStaff();
  await resetAdminMenuOrderAs({ actorId: userId });
  back({ notice: "The console menu is back to the built-in order and names." }, undefined, "console");
}

/** An organization menu item (app, Dashboard, AI Agents MCP, Settings) or a console menu entry/page ("admin-…"). */
function readItem(formData: FormData) {
  const moduleId = String(formData.get("moduleId") ?? "");
  const item = menuItem(moduleId);
  if (!item) back({ error: "Unknown menu item." });
  const theme = formData.get("theme") === "dark" ? "dark" : "light";
  const menu = "console" in item ? ("console" as const) : undefined;
  return { item, theme, menu } as const;
}

/** Saves the light and/or dark icon chosen for one menu item (either may be left empty). */
export async function uploadNavIcons(formData: FormData) {
  const { userId } = await menuStaff();
  const { item, menu } = readItem(formData);
  const anchor = `icon-${item.moduleId}`;
  const files = (["light", "dark"] as const).flatMap((theme) => {
    const file = formData.get(theme);
    return file instanceof File && file.size > 0 ? [{ theme, file }] : [];
  });
  if (!files.length) back({ error: "Choose a light or dark icon to upload." }, anchor, menu);
  const data: Parameters<typeof saveAppCard>[0]["data"] = {};
  const saved: { theme: string; mime: string; bytes: number }[] = [];
  for (const { theme, file } of files) {
    if (file.size > APP_ICON_MAX_BYTES) back({ error: "Icons can be 512 KB at most." }, anchor, menu);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = sniffCardImage(bytes);
    if (!mime) back({ error: "Upload a PNG, JPEG or WebP image." }, anchor, menu);
    if (theme === "dark") Object.assign(data, { iconDarkMime: mime, iconDarkData: bytes });
    else Object.assign(data, { iconLightMime: mime, iconLightData: bytes });
    saved.push({ theme, mime, bytes: bytes.length });
  }
  await saveAppCard({ moduleId: item.moduleId, actorId: userId, data });
  for (const entry of saved) {
    await appendPlatformAudit({ actorId: userId, action: "app_card.icon_uploaded", targetType: "app_card", targetId: item.moduleId, metadata: entry });
  }
  back({ notice: `New icon${saved.length > 1 ? "s" : ""} for ${item.name} saved.` }, anchor, menu);
}

export async function removeNavIcon(formData: FormData) {
  const { userId } = await menuStaff();
  const { item, theme, menu } = readItem(formData);
  await setNavIcon({ moduleId: item.moduleId, theme, bytes: null, actorId: userId });
  back({ notice: `${item.name}'s ${theme} icon removed.` }, `icon-${item.moduleId}`, menu);
}
