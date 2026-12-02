/**
 * The order of the organization sidebar: its sections and the apps in each, set by staff in
 * Console → Apps → Menu & icons (platform setting "sidebar_menu"). Pure, so it can be tested.
 *
 * Sections are the built-in app categories (CATEGORY_ORDER in lib/apps.ts); "Pinned" shows with no
 * heading, right under Dashboard. Apps and sections the saved layout does not mention keep their
 * built-in place, after the ones it does, so new apps appear without anyone saving the menu again.
 */

export const MENU_LAYOUT_SETTING_KEY = "sidebar_menu";

/** `label`: the section's name in the sidebar, when staff renamed it (else its built-in name). */
export type MenuLayout = { sections: { id: string; apps: string[]; label?: string }[] };

/** Section and app names staff can type: 40 characters at most, spaces collapsed. */
export const MENU_NAME_MAX = 40;
export function cleanMenuName(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, MENU_NAME_MAX) : "";
}

const ID = /^[A-Za-z0-9 &_-]{1,64}$/;

/** The saved layout, or null when it is missing or malformed (then the built-in order is used). */
export function parseMenuLayout(value: unknown): MenuLayout | null {
  if (!value || typeof value !== "object") return null;
  const sections = (value as { sections?: unknown }).sections;
  if (!Array.isArray(sections)) return null;
  const seenSections = new Set<string>();
  const seenApps = new Set<string>();
  const out: MenuLayout["sections"] = [];
  for (const section of sections) {
    if (!section || typeof section !== "object") continue;
    const id = (section as { id?: unknown }).id;
    const apps = (section as { apps?: unknown }).apps;
    if (typeof id !== "string" || !ID.test(id) || seenSections.has(id)) continue;
    seenSections.add(id);
    const list: string[] = [];
    for (const app of Array.isArray(apps) ? apps : []) {
      if (typeof app !== "string" || !ID.test(app) || seenApps.has(app)) continue;
      seenApps.add(app);
      list.push(app);
    }
    const label = cleanMenuName((section as { label?: unknown }).label);
    out.push(label && label !== id ? { id, apps: list, label } : { id, apps: list });
  }
  return { sections: out };
}

/** Section ids in order: the saved ones first (known ones only), then the rest in built-in order. */
function orderedSectionIds(categoryOrder: readonly string[], layout: MenuLayout | null): string[] {
  const saved = layout?.sections.map((section) => section.id).filter((id) => categoryOrder.includes(id)) ?? [];
  return [...saved, ...categoryOrder.filter((id) => !saved.includes(id))];
}

/**
 * The sidebar's sections in order, each with its apps in order. `apps` come in built-in order with
 * their built-in category. Sections with no apps are left out.
 */
export function applyMenuLayout<T extends { moduleId: string; category: string }>(
  apps: readonly T[],
  categoryOrder: readonly string[],
  layout: MenuLayout | null,
): { category: string; label: string; apps: T[] }[] {
  const known = new Set(categoryOrder);
  const sectionOrder = orderedSectionIds(categoryOrder, layout);
  const placed = new Map<string, { section: string; index: number }>();
  for (const section of layout?.sections ?? []) {
    if (!known.has(section.id)) continue;
    section.apps.forEach((moduleId, index) => placed.set(moduleId, { section: section.id, index }));
  }
  return sectionOrder
    .map((category) => {
      const listed = apps
        .filter((app) => placed.get(app.moduleId)?.section === category)
        .sort((a, b) => placed.get(a.moduleId)!.index - placed.get(b.moduleId)!.index);
      const rest = apps.filter((app) => !placed.has(app.moduleId) && app.category === category);
      const label = layout?.sections.find((section) => section.id === category)?.label ?? category;
      return { category, label, apps: [...listed, ...rest] };
    })
    .filter((section) => section.apps.length > 0);
}

/** Every section with every app (empty sections kept), for the editor in the console. */
export function menuEditorSections<T extends { moduleId: string; category: string }>(
  apps: readonly T[],
  categoryOrder: readonly string[],
  layout: MenuLayout | null,
): { category: string; label: string; apps: T[] }[] {
  const filled = applyMenuLayout(apps, categoryOrder, layout);
  return orderedSectionIds(categoryOrder, layout).map((category) => filled.find((section) => section.category === category) ?? {
        category,
        label: layout?.sections.find((section) => section.id === category)?.label ?? category,
        apps: [],
      });
}
