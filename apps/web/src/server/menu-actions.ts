"use server";

import { PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { appendPlatformAudit } from "@pubcommand/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { APP_ICON_MAX_BYTES, saveAdminMenuLayout, saveAppCard, saveMenuLayout, sniffCardImage } from "@/features/app-cards/store";
import { ADMIN_MENU_SETTING_KEY, ADMIN_NAV, adminEntryKey, isAdminNavGroup, parseAdminMenuLayout } from "@/features/navigation/admin-nav";
import { MENU_LAYOUT_SETTING_KEY, parseMenuLayout } from "@/features/navigation/menu-layout";
import { CATEGORY_ORDER, cardableApps, FIXED_NAV_ITEMS } from "@/lib/apps";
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

/** Saves the drag-and-drop order. Unknown sections and apps are dropped; every known one is kept. */
export async function saveMenuOrder(input: { sections: { id: string; apps: string[] }[] }): Promise<{ ok: true } | { ok: false; error: string }> {
  const { userId } = await menuStaff();
  const parsed = parseMenuLayout(input);
  if (!parsed) return { ok: false, error: "That menu order could not be read. Reload the page and try again." };
  const appIds = new Set(cardableApps().map((app) => app.moduleId));
  const sections = parsed.sections
    .filter((section) => (CATEGORY_ORDER as readonly string[]).includes(section.id))
    .map((section) => ({ id: section.id, apps: section.apps.filter((app) => appIds.has(app)) }));
  await saveMenuLayout({ layout: { sections }, actorId: userId });
  await appendPlatformAudit({
    actorId: userId,
    action: "sidebar_menu.reordered",
    targetType: "platform_setting",
    targetId: MENU_LAYOUT_SETTING_KEY,
    metadata: { sections: sections.map((section) => section.id).join(", ") },
  });
  revalidatePath("/apps/menu");
  return { ok: true };
}

export async function resetMenuOrder() {
  const { userId } = await menuStaff();
  await saveMenuLayout({ layout: null, actorId: userId });
  await appendPlatformAudit({ actorId: userId, action: "sidebar_menu.reset", targetType: "platform_setting", targetId: MENU_LAYOUT_SETTING_KEY });
  back({ notice: "The menu is back to the built-in order." });
}

/** Saves the console sidebar's drag-and-drop order. Pages stay in their own group; unknown keys are dropped. */
export async function saveAdminMenuOrder(input: { order: string[]; children: Record<string, string[]> }): Promise<{ ok: true } | { ok: false; error: string }> {
  const { userId } = await menuStaff();
  const parsed = parseAdminMenuLayout(input);
  if (!parsed) return { ok: false, error: "That menu order could not be read. Reload the page and try again." };
  const keys = new Set(ADMIN_NAV.map(adminEntryKey));
  const children: Record<string, string[]> = {};
  for (const entry of ADMIN_NAV) {
    if (!isAdminNavGroup(entry)) continue;
    const hrefs = new Set(entry.children.map((child) => child.href));
    const list = (parsed.children[entry.id] ?? []).filter((href) => hrefs.has(href));
    if (list.length) children[entry.id] = list;
  }
  const layout = { order: parsed.order.filter((key) => keys.has(key)), children };
  await saveAdminMenuLayout({ layout, actorId: userId });
  await appendPlatformAudit({ actorId: userId, action: "admin_menu.reordered", targetType: "platform_setting", targetId: ADMIN_MENU_SETTING_KEY });
  revalidatePath("/apps/menu");
  return { ok: true };
}

export async function resetAdminMenuOrder() {
  const { userId } = await menuStaff();
  await saveAdminMenuLayout({ layout: null, actorId: userId });
  await appendPlatformAudit({ actorId: userId, action: "admin_menu.reset", targetType: "platform_setting", targetId: ADMIN_MENU_SETTING_KEY });
  back({ notice: "The console menu is back to the built-in order." }, undefined, "console");
}

function readItem(formData: FormData) {
  const moduleId = String(formData.get("moduleId") ?? "");
  const item = [...cardableApps(), ...FIXED_NAV_ITEMS].find((entry) => entry.moduleId === moduleId);
  if (!item) back({ error: "Unknown menu item." });
  const theme = formData.get("theme") === "dark" ? "dark" : "light";
  return { item, theme } as const;
}

/** Saves the light and/or dark icon chosen for one menu item (either may be left empty). */
export async function uploadNavIcons(formData: FormData) {
  const { userId } = await menuStaff();
  const { item } = readItem(formData);
  const anchor = `icon-${item.moduleId}`;
  const files = (["light", "dark"] as const).flatMap((theme) => {
    const file = formData.get(theme);
    return file instanceof File && file.size > 0 ? [{ theme, file }] : [];
  });
  if (!files.length) back({ error: "Choose a light or dark icon to upload." }, anchor);
  const data: Parameters<typeof saveAppCard>[0]["data"] = {};
  const saved: { theme: string; mime: string; bytes: number }[] = [];
  for (const { theme, file } of files) {
    if (file.size > APP_ICON_MAX_BYTES) back({ error: "Icons can be 512 KB at most." }, anchor);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = sniffCardImage(bytes);
    if (!mime) back({ error: "Upload a PNG, JPEG or WebP image." }, anchor);
    if (theme === "dark") Object.assign(data, { iconDarkMime: mime, iconDarkData: bytes });
    else Object.assign(data, { iconLightMime: mime, iconLightData: bytes });
    saved.push({ theme, mime, bytes: bytes.length });
  }
  await saveAppCard({ moduleId: item.moduleId, actorId: userId, data });
  for (const entry of saved) {
    await appendPlatformAudit({ actorId: userId, action: "app_card.icon_uploaded", targetType: "app_card", targetId: item.moduleId, metadata: entry });
  }
  back({ notice: `New icon${saved.length > 1 ? "s" : ""} for ${item.name} saved.` }, anchor);
}

export async function removeNavIcon(formData: FormData) {
  const { userId } = await menuStaff();
  const { item, theme } = readItem(formData);
  await saveAppCard({
    moduleId: item.moduleId,
    actorId: userId,
    data: theme === "dark" ? { iconDarkMime: null, iconDarkData: null } : { iconLightMime: null, iconLightData: null },
  });
  await appendPlatformAudit({ actorId: userId, action: "app_card.icon_removed", targetType: "app_card", targetId: item.moduleId, metadata: { theme } });
  back({ notice: `${item.name}'s ${theme} icon removed.` }, `icon-${item.moduleId}`);
}
