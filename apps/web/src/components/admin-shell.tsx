import type { PlatformRole } from "@pubcommand/core";
import { AppFrame } from "./app-frame";
import { SidebarLogo } from "./nav-icon";
import { CommandPalette } from "./command-palette";
import { SiteSwitcher } from "./site-switcher";
import { UserMenu } from "./user-menu";
import { switcherPaletteItems, type SwitcherModel } from "@/features/navigation/switcher";
import { adminPaletteItems, applyAdminMenuLayout, visibleAdminNav } from "@/features/navigation/admin-nav";
import { loadAdminMenuLayout, loadAppCardSettings } from "@/features/app-cards/store";
import { adminNavIconImages } from "@/features/navigation/admin-nav-icons";
import { AdminNav } from "./admin-nav";
import type { UserMenuModel } from "@/features/navigation/user-menu";

export async function AdminShell({
  role,
  email,
  switcher,
  userMenu,
  children,
}: {
  role: PlatformRole;
  email: string;
  /** Not used for the current page any more (the nav reads it in the browser); kept for callers. */
  pathname?: string;
  switcher: SwitcherModel;
  userMenu: UserMenuModel;
  children: React.ReactNode;
}) {
  const [layout, cardSettings] = await Promise.all([loadAdminMenuLayout(), loadAppCardSettings()]);
  const icons = adminNavIconImages(cardSettings);
  const visible = visibleAdminNav(role, applyAdminMenuLayout(layout));
  return (
    <>
      <AppFrame
        theme={userMenu.theme}
        sidebar={
          <div className="px-3 py-4">
            <div className="px-1">
              <SidebarLogo href={userMenu.homeHref} />
            </div>
            {/* Phone menu only: on wider screens the switcher sits in the top bar. */}
            <div className="mt-3 px-1 md:hidden">
              <SiteSwitcher model={switcher} variant="inline" />
            </div>
            <AdminNav role={role} layout={layout} icons={icons} />
          </div>
        }
        header={
          <div className="flex min-w-0 items-center gap-2 text-sm">
            <span className="min-w-0 truncate font-semibold">Platform console</span>
            <span className="hidden truncate text-xs text-muted lg:inline" title={email}>
              {role.replace(/_/g, " ").toLowerCase()}
            </span>
            <div className="ml-auto flex min-w-0 items-center gap-2">
              <div className="hidden md:block">
                <SiteSwitcher model={switcher} />
              </div>
              {/* The person's menu is always the last item on the right. */}
              <UserMenu model={userMenu} />
            </div>
          </div>
        }
      >
        {children}
      </AppFrame>
      <CommandPalette
        items={[
          ...adminPaletteItems(visible),
          ...switcherPaletteItems(switcher),
          ...userMenu.links.map((link) => ({ label: link.label, href: link.href, group: "You" })),
        ]}
      />
    </>
  );
}

