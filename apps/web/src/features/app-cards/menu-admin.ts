import { appendPlatformAudit } from "@pubcommand/db";
import { ADMIN_MENU_SETTING_KEY, ADMIN_NAV, adminEntryKey, applyAdminMenuLayout, isAdminNavGroup, parseAdminMenuLayout, type AdminMenuLayout } from "@/features/navigation/admin-nav";
import { MENU_LAYOUT_SETTING_KEY, menuEditorSections, parseMenuLayout, type MenuLayout } from "@/features/navigation/menu-layout";
import { appCardImage, appEmoji, CATEGORY_ORDER, cardableApps, cardOnDashboard, FIXED_NAV_ITEMS, menuApps, navIconImages, sortByCardPosition } from "@/lib/apps";
import {
  APP_CARD_IMAGE_MAX_BYTES,
  APP_ICON_MAX_BYTES,
  loadAdminMenuLayout,
  loadAppCardSettings,
  loadMenuLayout,
  saveAdminMenuLayout,
  saveAppCard,
  saveAppCardOrder,
  saveMenuLayout,
  sniffCardImage,
} from "./store";

/**
 * The menus and app artwork staff set in the console, shared by the console's server actions
 * (Console → Apps → App settings, Menu & icons) and platform AI agents with "Can make admin
 * changes" (features/agents/console-tools.ts). Every save validates the same way and writes the
 * same platform audit row; `via` (e.g. the agent and its reason) is added to the audit metadata.
 *
 * Three orders: the organization sidebar (every organization, platform setting "sidebar_menu"),
 * the admin console sidebar ("admin_menu") and the dashboard app cards (app_cards.position).
 * Artwork per app: the round sidebar icon (light and dark) and the dashboard card image.
 */

export type Via = Record<string, string>;
export type Saved = { ok: true } | { ok: false; error: string };

/** Saves the organization sidebar's order. Unknown sections and apps are dropped; every known one is kept. */
export async function applyOrgMenuOrder(input: { sections: { id: string; apps: string[] }[]; actorId: string; via?: Via }): Promise<Saved & { sections?: MenuLayout["sections"] }> {
  const parsed = parseMenuLayout({ sections: input.sections });
  if (!parsed) return { ok: false, error: "That menu order could not be read. Reload the page and try again." };
  const appIds = new Set(cardableApps().map((app) => app.moduleId));
  const sections = parsed.sections
    .filter((section) => (CATEGORY_ORDER as readonly string[]).includes(section.id))
    .map((section) => ({ id: section.id, apps: section.apps.filter((app) => appIds.has(app)) }));
  await saveMenuLayout({ layout: { sections }, actorId: input.actorId });
  await appendPlatformAudit({
    actorId: input.actorId,
    action: "sidebar_menu.reordered",
    targetType: "platform_setting",
    targetId: MENU_LAYOUT_SETTING_KEY,
    metadata: { sections: sections.map((section) => section.id).join(", "), ...(input.via ?? {}) },
  });
  return { ok: true, sections };
}

export async function resetOrgMenuOrder(input: { actorId: string; via?: Via }): Promise<void> {
  await saveMenuLayout({ layout: null, actorId: input.actorId });
  await appendPlatformAudit({ actorId: input.actorId, action: "sidebar_menu.reset", targetType: "platform_setting", targetId: MENU_LAYOUT_SETTING_KEY, ...(input.via ? { metadata: input.via } : {}) });
}

/** Saves the console sidebar's order. Pages stay in their own group; unknown keys are dropped. */
export async function applyAdminMenuOrder(input: { order: string[]; children: Record<string, string[]>; actorId: string; via?: Via }): Promise<Saved & { layout?: AdminMenuLayout }> {
  const parsed = parseAdminMenuLayout({ order: input.order, children: input.children });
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
  await saveAdminMenuLayout({ layout, actorId: input.actorId });
  await appendPlatformAudit({ actorId: input.actorId, action: "admin_menu.reordered", targetType: "platform_setting", targetId: ADMIN_MENU_SETTING_KEY, ...(input.via ? { metadata: input.via } : {}) });
  return { ok: true, layout };
}

export async function resetAdminMenuOrderAs(input: { actorId: string; via?: Via }): Promise<void> {
  await saveAdminMenuLayout({ layout: null, actorId: input.actorId });
  await appendPlatformAudit({ actorId: input.actorId, action: "admin_menu.reset", targetType: "platform_setting", targetId: ADMIN_MENU_SETTING_KEY, ...(input.via ? { metadata: input.via } : {}) });
}

/**
 * The dashboard app cards' order: the listed apps first, then every other app in its current
 * order (so nothing is lost). Unknown ids are refused.
 */
export async function applyCardOrder(input: { moduleIds: string[]; actorId: string; via?: Via }): Promise<Saved & { order?: string[] }> {
  const settings = await loadAppCardSettings();
  const current = sortByCardPosition(cardableApps(), settings).map((app) => app.moduleId);
  const unknown = input.moduleIds.filter((id) => !current.includes(id));
  if (unknown.length) return { ok: false, error: `Unknown apps: ${unknown.join(", ")}.` };
  const listed = [...new Set(input.moduleIds)];
  const order = [...listed, ...current.filter((id) => !listed.includes(id))];
  await saveAppCardOrder({ moduleIds: order, actorId: input.actorId });
  await appendPlatformAudit({ actorId: input.actorId, action: "app_card.reordered", targetType: "app_card", targetId: "all", metadata: { order: order.join(", "), ...(input.via ?? {}) } });
  return { ok: true, order };
}

/** An app or fixed sidebar item (Dashboard, AI Agents, Settings) that can get a round icon, or null. */
export function menuItem(moduleId: string): { moduleId: string; name: string } | null {
  return [...cardableApps(), ...FIXED_NAV_ITEMS].find((entry) => entry.moduleId === moduleId) ?? null;
}

/** An app that can have a dashboard card, or null. */
export function cardApp(moduleId: string): { moduleId: string; name: string } | null {
  return cardableApps().find((entry) => entry.moduleId === moduleId) ?? null;
}

/** Sets (bytes) or removes (null) one round sidebar icon. PNG, JPEG or WebP, up to 512 KB. */
export async function setNavIcon(input: { moduleId: string; theme: "light" | "dark"; bytes: Uint8Array | null; actorId: string; via?: Via }): Promise<Saved> {
  const item = menuItem(input.moduleId);
  if (!item) return { ok: false, error: "Unknown menu item." };
  if (!input.bytes) {
    await saveAppCard({ moduleId: item.moduleId, actorId: input.actorId, data: input.theme === "dark" ? { iconDarkMime: null, iconDarkData: null } : { iconLightMime: null, iconLightData: null } });
    await appendPlatformAudit({ actorId: input.actorId, action: "app_card.icon_removed", targetType: "app_card", targetId: item.moduleId, metadata: { theme: input.theme, ...(input.via ?? {}) } });
    return { ok: true };
  }
  if (input.bytes.length > APP_ICON_MAX_BYTES) return { ok: false, error: "Icons can be 512 KB at most." };
  const mime = sniffCardImage(input.bytes);
  if (!mime) return { ok: false, error: "Upload a PNG, JPEG or WebP image." };
  await saveAppCard({ moduleId: item.moduleId, actorId: input.actorId, data: input.theme === "dark" ? { iconDarkMime: mime, iconDarkData: input.bytes } : { iconLightMime: mime, iconLightData: input.bytes } });
  await appendPlatformAudit({ actorId: input.actorId, action: "app_card.icon_uploaded", targetType: "app_card", targetId: item.moduleId, metadata: { theme: input.theme, mime, bytes: input.bytes.length, ...(input.via ?? {}) } });
  return { ok: true };
}

/** Sets (bytes) or removes (null, back to the default artwork) an app's dashboard card image. PNG, JPEG or WebP, up to 2 MB. */
export async function setCardImage(input: { moduleId: string; bytes: Uint8Array | null; actorId: string; via?: Via }): Promise<Saved> {
  const app = cardApp(input.moduleId);
  if (!app) return { ok: false, error: "Unknown app." };
  if (!input.bytes) {
    await saveAppCard({ moduleId: app.moduleId, actorId: input.actorId, data: { imageMime: null, imageData: null } });
    await appendPlatformAudit({ actorId: input.actorId, action: "app_card.image_removed", targetType: "app_card", targetId: app.moduleId, ...(input.via ? { metadata: input.via } : {}) });
    return { ok: true };
  }
  if (input.bytes.length > APP_CARD_IMAGE_MAX_BYTES) return { ok: false, error: "Card images can be 2 MB at most." };
  const mime = sniffCardImage(input.bytes);
  if (!mime) return { ok: false, error: "Upload a PNG, JPEG or WebP image." };
  await saveAppCard({ moduleId: app.moduleId, actorId: input.actorId, data: { imageMime: mime, imageData: input.bytes } });
  await appendPlatformAudit({ actorId: input.actorId, action: "app_card.image_uploaded", targetType: "app_card", targetId: app.moduleId, metadata: { mime, bytes: input.bytes.length, ...(input.via ?? {}) } });
  return { ok: true };
}

/** An app card's name (null or the app's own name: back to the default) and whether it shows on dashboards. */
export async function setCardDetails(input: { moduleId: string; name?: string | null; onDashboard?: boolean; actorId: string; via?: Via }): Promise<Saved> {
  const app = cardApp(input.moduleId);
  if (!app) return { ok: false, error: "Unknown app." };
  const settings = await loadAppCardSettings();
  const typed = input.name === undefined ? undefined : (input.name ?? "").replace(/\s+/g, " ").trim();
  if (typed && typed.length > 60) return { ok: false, error: "Card names can be 60 characters at most." };
  const name = typed === undefined ? (settings[app.moduleId]?.name ?? null) : typed && typed !== app.name ? typed : null;
  const onDashboard = input.onDashboard ?? cardOnDashboard(app.moduleId, settings[app.moduleId]);
  await saveAppCard({ moduleId: app.moduleId, actorId: input.actorId, data: { name, onDashboard } });
  await appendPlatformAudit({ actorId: input.actorId, action: "app_card.updated", targetType: "app_card", targetId: app.moduleId, metadata: { onDashboard, renamed: Boolean(name), ...(input.via ?? {}) } });
  return { ok: true };
}

/** Everything the console's App settings and Menu & icons pages show (no image bytes): orders, names and artwork. */
export async function menuSnapshot() {
  const [settings, layout, adminLayout] = await Promise.all([loadAppCardSettings(), loadMenuLayout(), loadAdminMenuLayout()]);
  const apps = menuApps(settings);
  const artwork = (moduleId: string) => {
    const icons = navIconImages(moduleId, settings[moduleId]);
    return { emoji: appEmoji(moduleId), icon_light: icons.light, icon_dark: icons.dark };
  };
  return {
    organization_sidebar: {
      applies_to: "Every organization's sidebar. Dashboard stays at the top, AI Agents and Settings at the bottom.",
      customized: Boolean(layout),
      sections: menuEditorSections(apps, CATEGORY_ORDER, layout).map((section) => ({ id: section.category, apps: section.apps.map((app) => app.moduleId) })),
      section_ids: [...CATEGORY_ORDER],
    },
    console_sidebar: {
      customized: Boolean(adminLayout),
      entries: applyAdminMenuLayout(adminLayout).map((entry) =>
        isAdminNavGroup(entry) ? { key: adminEntryKey(entry), label: entry.label, pages: entry.children.map((child) => ({ key: child.href, label: child.label })) } : { key: adminEntryKey(entry), label: entry.label },
      ),
    },
    menu_items: [
      ...FIXED_NAV_ITEMS.map((item) => ({ id: item.moduleId, name: item.name, kind: "fixed", ...artwork(item.moduleId), emoji: item.icon as string })),
      ...cardableApps().map((app) => ({ id: app.moduleId, name: settings[app.moduleId]?.name?.trim() || app.name, kind: "app", in_sidebar: apps.some((a) => a.moduleId === app.moduleId), ...artwork(app.moduleId) })),
    ],
    app_cards: sortByCardPosition(cardableApps(), settings).map((app, index) => ({
      id: app.moduleId,
      position: index + 1,
      name: settings[app.moduleId]?.name?.trim() || app.name,
      default_name: app.name,
      on_dashboard: cardOnDashboard(app.moduleId, settings[app.moduleId]),
      image: appCardImage(app.moduleId, settings[app.moduleId]),
      image_uploaded: Boolean(settings[app.moduleId]?.imageVersion),
    })),
    image_rules: { formats: ["image/png", "image/jpeg", "image/webp"], icon_max_kb: APP_ICON_MAX_BYTES / 1024, card_image_max_kb: APP_CARD_IMAGE_MAX_BYTES / 1024 },
  };
}
