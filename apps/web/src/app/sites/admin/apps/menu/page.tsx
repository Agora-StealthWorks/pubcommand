import { PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { Button } from "@pubcommand/ui";
import Link from "next/link";
import { SubTabs } from "@/components/sub-tabs";
import { Denied, Flash, PageHeader } from "@/components/ui";
import {
  AdminMenuEditor,
  type AdminMenuItem,
} from "@/features/app-cards/admin-menu-editor";
import {
  MenuEditor,
  type MenuEditorApp,
} from "@/features/app-cards/menu-editor";
import {
  loadAdminMenuLayout,
  loadAppCardSettings,
  loadMenuLayout,
} from "@/features/app-cards/store";
import {
  ADMIN_NAV,
  adminEntryKey,
  adminIconItems,
  applyAdminMenuLayout,
  isAdminNavGroup,
} from "@/features/navigation/admin-nav";
import { menuEditorSections } from "@/features/navigation/menu-layout";
import {
  appEmoji,
  CATEGORY_ORDER,
  FIXED_NAV_ITEMS,
  menuApps,
  navIconImages,
  type AppCardSettings,
} from "@/lib/apps";
import { readSession, readStaff } from "@/lib/auth";
import {
  removeNavIcon,
  resetAdminMenuOrder,
  resetMenuOrder,
  setAdminMenuIcons,
  uploadNavIcons,
} from "@/server/menu-actions";

export const metadata = { title: "Menu & icons" };

type Menu = "org" | "console";

/**
 * Console → Apps → Menu & icons. Two tabs: the organization sidebar (drag sections and apps, and
 * each item's round light/dark icon) and the admin console sidebar (drag entries and the pages
 * inside each group).
 */
export default async function MenuPage({
  searchParams,
}: {
  searchParams: Promise<{ menu?: string; error?: string; notice?: string }>;
}) {
  const query = await searchParams;
  const menu: Menu = query.menu === "console" ? "console" : "org";
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.manageModules))
    return <Denied title="Only staff who manage apps can open Menu & icons" />;

  return (
    <div>
      <PageHeader
        title="Menu & icons"
        description="The order, names and icons of the organization and console sidebars."
      />
      <Flash error={query.error} notice={query.notice} />
      <SubTabs
        tabs={[
          { id: "apps", href: "/apps", label: "App settings" },
          {
            id: "defaults",
            href: "/apps?tab=defaults",
            label: "Defaults by niche",
          },
          { id: "menu", href: "/apps/menu", label: "Menu & icons" },
        ]}
        active="menu"
      />
      <nav className="mb-5 flex flex-wrap gap-1" aria-label="Which menu">
        {(
          [
            ["org", "/apps/menu", "Organizations menu"],
            ["console", "/apps/menu?menu=console", "Admin console menu"],
          ] as const
        ).map(([id, href, label]) => (
          <Link
            key={id}
            href={href}
            aria-current={menu === id ? "page" : undefined}
            className={`inline-flex min-h-10 items-center rounded-full border px-4 text-sm font-medium ${menu === id ? "border-accent bg-[#eef2ff] text-[#1e3a8a]" : "border-line bg-white text-ink hover:bg-canvas"}`}
          >
            {label}
          </Link>
        ))}
      </nav>
      {menu === "console" ? <ConsoleMenu /> : <OrgMenu />}
    </div>
  );
}

async function ConsoleMenu() {
  const [layout, settings] = await Promise.all([
    loadAdminMenuLayout(),
    loadAppCardSettings(),
  ]);
  const showIcons = layout?.showIcons === true;
  const iconItems = adminIconItems(applyAdminMenuLayout(layout)).map(
    (item) => ({
      moduleId: item.id,
      name: item.child ? `› ${item.label}` : item.label,
      emoji: "",
    }),
  );
  const builtIn = new Map<string, string>();
  for (const entry of ADMIN_NAV) {
    builtIn.set(adminEntryKey(entry), entry.label);
    if (isAdminNavGroup(entry))
      for (const child of entry.children) builtIn.set(child.href, child.label);
  }
  const items: AdminMenuItem[] = applyAdminMenuLayout(layout).map((entry) =>
    isAdminNavGroup(entry)
      ? {
          key: adminEntryKey(entry),
          label: entry.label,
          builtIn: builtIn.get(adminEntryKey(entry)) ?? entry.label,
          children: entry.children.map((child) => ({
            key: child.href,
            label: child.label,
            builtIn: builtIn.get(child.href) ?? child.label,
          })),
        }
      : {
          key: adminEntryKey(entry),
          label: entry.label,
          builtIn: builtIn.get(adminEntryKey(entry)) ?? entry.label,
        },
  );
  return (
    <>
      <section className="mb-8" aria-labelledby="console-order">
        <h2 id="console-order" className="text-base font-semibold">
          Admin console menu
        </h2>
        <p className="mb-3 text-sm text-muted">
          Drag an entry, or a page inside a group, by its ⋮⋮ handle. Pages stay
          in their group. Click the pencil to rename one. Each staff member
          still sees only the pages they may open.
        </p>
        <AdminMenuEditor
          initial={items}
          reset={
            layout ? (
              <form action={resetAdminMenuOrder}>
                <Button type="submit" variant="ghost">
                  Back to the built-in order
                </Button>
              </form>
            ) : null
          }
        />
      </section>

      <section
        id="console-icons"
        className="scroll-mt-4"
        aria-labelledby="console-icons-title"
      >
        <h2 id="console-icons-title" className="text-base font-semibold">
          Icons
        </h2>
        <form
          action={setAdminMenuIcons}
          className="mb-3 mt-2 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-white p-3"
        >
          <label
            className="inline-flex min-h-11 items-center gap-2 text-sm font-medium"
            htmlFor="show-console-icons"
          >
            <input
              id="show-console-icons"
              type="checkbox"
              name="showIcons"
              defaultChecked={showIcons}
              className="h-5 w-5"
            />
            Show icons in the console menu
          </label>
          <Button type="submit" variant="secondary" size="sm">
            Save
          </Button>
          <span className="text-xs text-muted">
            {showIcons
              ? "On: entries show their icon, or two letters until one is uploaded."
              : "Off: the console menu shows names only (two letters when collapsed)."}
          </span>
        </form>
        <p className="mb-3 text-sm text-muted">
          Square PNG, JPEG or WebP, up to 512 KB, shown in a circle. The dark
          version is optional. Icons you upload show once the switch is on.
        </p>
        <IconRows items={iconItems} settings={settings} />
      </section>
    </>
  );
}

async function OrgMenu() {
  const [settings, layout] = await Promise.all([
    loadAppCardSettings(),
    loadMenuLayout(),
  ]);
  const apps = menuApps(settings);
  const sections = menuEditorSections(apps, CATEGORY_ORDER, layout).map(
    (section) => ({
      id: section.category,
      label: section.label,
      apps: section.apps.map((app) => app.moduleId),
    }),
  );
  const editorApps: Record<string, MenuEditorApp> = Object.fromEntries(
    apps.map((app) => [
      app.moduleId,
      {
        moduleId: app.moduleId,
        name: app.name,
        builtInName: app.builtInName,
        emoji: appEmoji(app.moduleId),
        ...navIconImages(app.moduleId, settings[app.moduleId]),
      },
    ]),
  );
  const iconItems = [
    ...FIXED_NAV_ITEMS.map((item) => ({
      moduleId: item.moduleId,
      name: item.name,
      emoji: item.icon as string,
    })),
    ...apps.map((app) => ({
      moduleId: app.moduleId,
      name: app.name,
      emoji: appEmoji(app.moduleId),
    })),
  ];
  return (
    <>
      <section className="mb-8" aria-labelledby="menu-order">
        <h2 id="menu-order" className="text-base font-semibold">
          Organizations menu
        </h2>
        <p className="mb-3 text-sm text-muted">
          Drag a section or an app by its ⋮⋮ handle; apps can move between
          sections. Click the pencil to rename one. Dashboard stays at the top,
          AI Agents MCP and Settings at the bottom. Applies to every organization.
        </p>
        <MenuEditor
          initial={sections}
          apps={editorApps}
          reset={
            layout ? (
              <form action={resetMenuOrder}>
                <Button type="submit" variant="ghost">
                  Back to the built-in order
                </Button>
              </form>
            ) : null
          }
        />
      </section>

      <section aria-labelledby="menu-icons">
        <h2 id="menu-icons" className="text-base font-semibold">
          Icons
        </h2>
        <p className="mb-3 text-sm text-muted">
          Square PNG, JPEG or WebP, up to 512 KB, shown in a circle. The dark
          version is optional. Without an icon the emoji is used.
        </p>
        <IconRows items={iconItems} settings={settings} />
      </section>
    </>
  );
}

/** One row per menu item: its light and dark icons, two file pickers, Save icons and Remove. */
function IconRows({
  items,
  settings,
}: {
  items: { moduleId: string; name: string; emoji: string }[];
  settings: AppCardSettings;
}) {
  return (
    <ul className="divide-y divide-line rounded-xl border border-line bg-white">
      {items.map((item) => {
        const images = navIconImages(item.moduleId, settings[item.moduleId]);
        return (
          <li
            key={item.moduleId}
            id={`icon-${item.moduleId}`}
            className="flex scroll-mt-4 flex-wrap items-center gap-3 p-3"
          >
            <p className="flex w-44 min-w-0 items-center gap-2 text-sm font-semibold">
              <span className="text-lg" aria-hidden>
                {item.emoji}
              </span>
              <span className="truncate">{item.name}</span>
            </p>
            <form
              action={uploadNavIcons}
              className="flex min-w-0 flex-1 flex-wrap items-center gap-3"
            >
              <input type="hidden" name="moduleId" value={item.moduleId} />
              {(["light", "dark"] as const).map((theme) => {
                const src = images[theme];
                return (
                  <label
                    key={theme}
                    className="flex min-w-0 items-center gap-2 text-xs text-muted"
                    htmlFor={`icon-${theme}-${item.moduleId}`}
                  >
                    <span
                      className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border ${theme === "dark" ? "border-[#2e3542] bg-[#171b24]" : "border-[#e1e4ea] bg-[#ffffff]"}`}
                      title={theme === "dark" ? "Dark mode" : "Light mode"}
                    >
                      {src ? (
                        <img
                          src={src}
                          alt={`${item.name} ${theme} icon`}
                          className="h-7 w-7 rounded-full object-cover"
                        />
                      ) : (
                        <span className="text-[10px] text-[#98a2b3]">
                          {theme === "dark" ? "Dark" : "Light"}
                        </span>
                      )}
                    </span>
                    <span className="sr-only">
                      {theme === "dark" ? "Dark mode" : "Light mode"} icon for{" "}
                      {item.name}
                    </span>
                    <input
                      id={`icon-${theme}-${item.moduleId}`}
                      name={theme}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="block min-w-0 max-w-[12rem] text-sm text-ink file:mr-2 file:min-h-9 file:rounded-md file:border-0 file:bg-canvas file:px-3 file:text-sm"
                    />
                  </label>
                );
              })}
              <Button type="submit" variant="secondary" size="sm">
                Save icons
              </Button>
            </form>
            {(["light", "dark"] as const).map((theme) =>
              images[theme] ? (
                <form key={theme} action={removeNavIcon}>
                  <input type="hidden" name="moduleId" value={item.moduleId} />
                  <input type="hidden" name="theme" value={theme} />
                  <Button type="submit" variant="ghost" size="sm">
                    Remove {theme}
                  </Button>
                </form>
              ) : null,
            )}
          </li>
        );
      })}
    </ul>
  );
}
