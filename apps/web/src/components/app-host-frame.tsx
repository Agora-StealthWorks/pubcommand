import { buildSiteUrl } from "@pubcommand/core";
import type { UserMenuModel } from "@/features/navigation/user-menu";
import { loadSwitcher } from "@/features/navigation/load";
import { loadAdminMenuLayout, loadAppCardSettings } from "@/features/app-cards/store";
import { adminNavIconImages } from "@/features/navigation/admin-nav-icons";
import { readSession, readStaff, rootDomain, staffReady } from "@/lib/auth";
import { currentRequest } from "@/lib/request";
import { AdminNav } from "./admin-nav";
import { AppFrame } from "./app-frame";
import { SidebarLogo } from "./nav-icon";
import { BrandLogo } from "./brand";
import { SiteSwitcher } from "./site-switcher";
import { UserMenu } from "./user-menu";

/**
 * The top bar of app.<root> pages for people who are not platform staff: PubCommand's logo (to the
 * home page) and the user menu. No sidebar.
 */
export function AppHostBar({ userMenu }: { userMenu: UserMenuModel }) {
  return (
    <header className="border-b border-line bg-white">
      <div className="mx-auto flex min-h-14 w-full max-w-5xl items-center gap-3 px-4 py-2 sm:px-6">
        <a href={userMenu.homeHref} aria-label="PubCommand home" className="shrink-0">
          <BrandLogo className="h-7 w-auto" />
        </a>
        <div className="ml-auto">
          <UserMenu model={userMenu} />
        </div>
      </div>
    </header>
  );
}

/**
 * The frame of app.<root> pages (home, What's new, Support, Downloads, Your settings).
 * Platform staff (2FA done) get the platform console's own sidebar, its links going to the console,
 * plus the organization switcher. Everyone else gets the plain top bar and no sidebar.
 */
export async function AppHostShell({ userMenu, children }: { userMenu: UserMenuModel; children: React.ReactNode }) {
  const [auth, request] = await Promise.all([readSession(), currentRequest()]);
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!auth.user || !staff || !staffReady(staff, auth.session)) {
    return (
      <>
        <AppHostBar userMenu={userMenu} />
        <main className="w-full flex-1 px-4 py-8 sm:px-6 sm:py-10">{children}</main>
      </>
    );
  }
  const hosts = { rootDomain: rootDomain(), requestHost: request.host };
  const consoleBase = buildSiteUrl({ ...hosts, site: { kind: "admin" }, pathname: "/" }).replace(/\/$/, "");
  const [switcher, menuLayout, cardSettings] = await Promise.all([
    loadSwitcher({ userId: auth.user.id, session: auth.session, here: { kind: "app" } }),
    loadAdminMenuLayout(),
    loadAppCardSettings(),
  ]);
  const sidebar = (
    <div className="px-3 py-4">
      <div className="px-1">
        <SidebarLogo href={userMenu.homeHref} />
      </div>
      <div className="pc-hide-collapsed mt-3 px-1">
        <SiteSwitcher model={switcher} variant="inline" />
      </div>
      <AdminNav role={staff.role} base={consoleBase} layout={menuLayout} icons={adminNavIconImages(cardSettings)} />
    </div>
  );
  return (
    <AppFrame
      theme={userMenu.theme}
      sidebar={sidebar}
      footer={false}
      header={
        <div className="flex min-w-0 items-center gap-2">
          <p className="min-w-0 truncate text-sm font-semibold">PubCommand</p>
          <div className="ml-auto">
            <UserMenu model={userMenu} />
          </div>
        </div>
      }
    >
      {children}
    </AppFrame>
  );
}
