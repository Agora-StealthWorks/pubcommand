import { PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { Button } from "@pubcommand/ui";
import { SubTabs } from "@/components/sub-tabs";
import { Denied, Flash, PageHeader } from "@/components/ui";
import { MenuEditor, type MenuEditorApp } from "@/features/app-cards/menu-editor";
import { loadAppCardSettings, loadMenuLayout } from "@/features/app-cards/store";
import { menuEditorSections } from "@/features/navigation/menu-layout";
import { appEmoji, CATEGORY_ORDER, FIXED_NAV_ITEMS, menuApps, navIconImages } from "@/lib/apps";
import { readSession, readStaff } from "@/lib/auth";
import { removeNavIcon, resetMenuOrder, uploadNavIcon } from "@/server/menu-actions";

export const metadata = { title: "Menu & icons" };

/**
 * Console → Apps → Menu & icons. The order of the organization sidebar (drag sections and apps)
 * and each menu item's round icon, with a light and a dark theme version.
 */
export default async function MenuPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const query = await searchParams;
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.manageModules)) return <Denied title="Only staff who manage apps can open Menu & icons" />;
  const [settings, layout] = await Promise.all([loadAppCardSettings(), loadMenuLayout()]);
  const apps = menuApps(settings);
  const sections = menuEditorSections(apps, CATEGORY_ORDER, layout).map((section) => ({ id: section.category, apps: section.apps.map((app) => app.moduleId) }));
  const editorApps: Record<string, MenuEditorApp> = Object.fromEntries(
    apps.map((app) => [app.moduleId, { moduleId: app.moduleId, name: app.name, emoji: appEmoji(app.moduleId), ...navIconImages(app.moduleId, settings[app.moduleId]) }]),
  );
  const iconItems = [
    ...FIXED_NAV_ITEMS.map((item) => ({ moduleId: item.moduleId, name: item.name, emoji: item.icon as string })),
    ...apps.map((app) => ({ moduleId: app.moduleId, name: app.name, emoji: appEmoji(app.moduleId) })),
  ];

  return (
    <div>
      <PageHeader
        title="Menu & icons"
        description="The order of every organization's sidebar, and the icon for each item. People only see the apps their organization has and they may open."
      />
      <Flash error={query.error} notice={query.notice} />
      <SubTabs
        tabs={[
          { id: "apps", href: "/apps", label: "Apps" },
          { id: "defaults", href: "/apps?tab=defaults", label: "Defaults by niche" },
          { id: "menu", href: "/apps/menu", label: "Menu & icons" },
        ]}
        active="menu"
      />

      <section className="mb-8" aria-labelledby="menu-order">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h2 id="menu-order" className="text-base font-semibold">
              Menu order
            </h2>
            <p className="text-sm text-muted">
              Drag a section or an app by its ⋮⋮ handle. Apps can move between sections. Dashboard stays at the top, AI Agents and Settings at the bottom.
            </p>
          </div>
          {layout ? (
            <form action={resetMenuOrder}>
              <Button type="submit" variant="ghost">
                Back to the built-in order
              </Button>
            </form>
          ) : null}
        </div>
        <MenuEditor initial={sections} apps={editorApps} />
      </section>

      <section aria-labelledby="menu-icons">
        <h2 id="menu-icons" className="text-base font-semibold">
          Icons
        </h2>
        <p className="mb-3 text-sm text-muted">
          Upload a square image for each item; the menu shows it in a circle. Add a dark version for dark mode, or the light one is used for both. PNG, JPEG or WebP, 512 KB at most (256 × 256 is plenty). Without an icon the item keeps its emoji.
        </p>
        <ul className="divide-y divide-line rounded-xl border border-line bg-white">
          {iconItems.map((item) => {
            const images = navIconImages(item.moduleId, settings[item.moduleId]);
            return (
              <li key={item.moduleId} id={`icon-${item.moduleId}`} className="grid scroll-mt-4 gap-3 p-3 lg:grid-cols-[12rem_minmax(0,1fr)_minmax(0,1fr)] lg:items-center">
                <p className="flex min-w-0 items-center gap-2 text-sm font-semibold">
                  <span className="text-lg" aria-hidden>
                    {item.emoji}
                  </span>
                  <span className="truncate">{item.name}</span>
                </p>
                {(["light", "dark"] as const).map((theme) => {
                  const src = images[theme];
                  return (
                    <div key={theme} className="flex min-w-0 flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border ${theme === "dark" ? "border-[#2e3542] bg-[#171b24]" : "border-[#e1e4ea] bg-[#ffffff]"}`}
                        title={theme === "dark" ? "Dark mode" : "Light mode"}
                      >
                        {src ? <img src={src} alt={`${item.name} ${theme} icon`} className="h-7 w-7 rounded-full object-cover" /> : <span className="text-xs text-[#98a2b3]">{theme === "dark" ? "Dark" : "Light"}</span>}
                      </span>
                      <form action={uploadNavIcon} className="flex min-w-0 flex-wrap items-center gap-2">
                        <input type="hidden" name="moduleId" value={item.moduleId} />
                        <input type="hidden" name="theme" value={theme} />
                        <label className="sr-only" htmlFor={`icon-${theme}-${item.moduleId}`}>
                          {theme === "dark" ? "Dark mode" : "Light mode"} icon for {item.name}
                        </label>
                        <input
                          id={`icon-${theme}-${item.moduleId}`}
                          name="icon"
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          required
                          className="block min-w-0 max-w-[13rem] text-sm file:mr-2 file:min-h-9 file:rounded-md file:border-0 file:bg-canvas file:px-3 file:text-sm"
                        />
                        <Button type="submit" variant="secondary" size="sm">
                          Upload {theme}
                        </Button>
                      </form>
                      {src ? (
                        <form action={removeNavIcon}>
                          <input type="hidden" name="moduleId" value={item.moduleId} />
                          <input type="hidden" name="theme" value={theme} />
                          <Button type="submit" variant="ghost" size="sm">
                            Remove
                          </Button>
                        </form>
                      ) : null}
                    </div>
                  );
                })}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
