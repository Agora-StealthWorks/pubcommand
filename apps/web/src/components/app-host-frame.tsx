import { buildSiteUrl } from "@pubcommand/core";
import type { UserMenuModel } from "@/features/navigation/user-menu";
import { appHostLink } from "@/features/navigation/user-menu";
import { loadSwitcher } from "@/features/navigation/load";
import { readSession, readStaff, rootDomain, staffReady } from "@/lib/auth";
import { currentRequest } from "@/lib/request";
import { AppFrame } from "./app-frame";
import { AppHostNav } from "./app-host-nav";
import { BrandLogo } from "./brand";
import { SiteSwitcher } from "./site-switcher";
import { UserMenu } from "./user-menu";

/**
 * The frame of app.<root> pages for signed-in people (home, What's new, Support, Downloads, Your
 * settings): the same sidebar layout as organizations and the console. Sidebar: PubCommand's logo
 * (to the home page), the organization switcher, the app host pages and, for staff, the platform
 * console. Top bar: the user menu at the far right.
 */
export async function AppHostShell({ userMenu, children }: { userMenu: UserMenuModel; children: React.ReactNode }) {
  const [auth, request] = await Promise.all([readSession(), currentRequest()]);
  const hosts = { rootDomain: rootDomain(), requestHost: request.host };
  const [switcher, staff] = auth.user
    ? await Promise.all([loadSwitcher({ userId: auth.user.id, session: auth.session, here: { kind: "app" } }), readStaff(auth.user.id)])
    : [null, null];
  const consoleReady = staff ? staffReady(staff, auth.session) : false;
  const links = [
    { path: "/", href: userMenu.homeHref, label: "Home", icon: "🏠" },
    { path: "/whats-new", href: appHostLink(hosts, "/whats-new"), label: "What's new", icon: "✨" },
    { path: "/support", href: appHostLink(hosts, "/support"), label: "Support", icon: "❓" },
    { path: "/downloads", href: appHostLink(hosts, "/downloads"), label: "Downloads", icon: "⬇️" },
    { path: "/account", href: appHostLink(hosts, "/account"), label: "Your settings", icon: "⚙️" },
  ];
  const sidebar = (
    <div className="flex min-h-full flex-col">
      <div className="space-y-3 px-4 py-4">
        <a href={userMenu.homeHref} className="block" aria-label="PubCommand home: choose an organization">
          <BrandLogo fill className="w-full" />
        </a>
        {switcher ? <SiteSwitcher model={switcher} variant="inline" /> : null}
      </div>
      <AppHostNav links={links} />
      {staff ? (
        <div className="mt-auto border-t border-line px-2 py-3">
          <a
            href={buildSiteUrl({ ...hosts, site: { kind: "admin" }, pathname: consoleReady ? "/" : "/2fa" })}
            className="flex min-h-10 items-center gap-2 rounded-md px-3 text-sm font-medium text-ink hover:bg-canvas"
          >
            <span aria-hidden className="w-5 text-center">
              🛠️
            </span>
            Platform console
          </a>
        </div>
      ) : null}
    </div>
  );
  return (
    <AppFrame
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
