"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { activeSubHref, underPath as under, type OrgSubNavItem } from "@/features/navigation/org-nav-items";
import { NavIcon } from "./nav-icon";
import { SidebarApp } from "./sidebar-app";

/**
 * The organization sidebar's links and the top bar's page title. Client components on purpose:
 * the shell's layout is not re-rendered when someone moves between pages, so the current page is
 * read from the browser (usePathname), not from the layout's request.
 */

/** Uploaded round icons (light and dark theme versions), or null for the built-in emoji. */
export type NavIconImages = { light: string | null; dark: string | null };
export type OrgNavApp = { moduleId: string; name: string; icon: string; images: NavIconImages; href: string; subnav: OrgSubNavItem[] };
/** `label`: the section heading (renamed in Console → Apps → Menu & icons, else the category). */
export type OrgNavGroup = { category: string; label: string; apps: OrgNavApp[] };
/** Icons for the menu items that are not apps. */
export type FixedNavIcons = Record<"dashboard" | "agents" | "settings", NavIconImages>;

function currentApp(groups: readonly OrgNavGroup[], pathname: string): OrgNavApp | null {
  for (const group of groups) for (const app of group.apps) if (under(pathname, app.href)) return app;
  // A sub-item can be another app's pages (Copy tools → Research Extractor at /research): that opens its parent.
  for (const group of groups) for (const app of group.apps) if (app.subnav.some((item) => under(pathname, item.href))) return app;
  return null;
}

export function orgNavClass(active: boolean) {
  return `pc-nav-item flex min-h-10 items-center gap-2 rounded-md px-3 text-sm font-medium ${active ? "bg-[#e0e7ff] text-[#1e3a8a]" : "text-ink hover:bg-canvas"}`;
}

export function OrgNav({
  groups,
  settingsHref,
  showSettings,
  fixedIcons,
}: {
  groups: OrgNavGroup[];
  settingsHref: string;
  showSettings: boolean;
  fixedIcons?: FixedNavIcons;
}) {
  const pathname = usePathname() ?? "/";
  const current = currentApp(groups, pathname);
  return (
    <>
      <nav className="flex-1 px-2 pb-4" aria-label="Apps">
        <Link className={orgNavClass(pathname === "/")} href="/" title="Dashboard" aria-current={pathname === "/" ? "page" : undefined}>
          <NavIcon emoji="🏠" {...fixedIcons?.dashboard} />
          <span className="pc-hide-collapsed truncate">Dashboard</span>
        </Link>
        {groups.map((group) => (
          <div key={group.category} className={group.category === "Pinned" ? "" : "mt-4"}>
            {group.category === "Pinned" ? null : (
              <>
                <p className="pc-hide-collapsed px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">{group.label}</p>
                <hr className="pc-show-collapsed mx-3 mb-2 border-line" />
              </>
            )}
            {group.apps.map((app) => {
              const open = current?.moduleId === app.moduleId;
              return (
                <SidebarApp
                  key={app.moduleId}
                  id={app.moduleId}
                  name={app.name}
                  icon={app.icon}
                  images={app.images}
                  href={app.href}
                  open={open}
                  subnav={app.subnav}
                  activeSub={open ? activeSubHref(app.subnav, pathname) : null}
                  linkClass={orgNavClass(open)}
                />
              );
            })}
          </div>
        ))}
      </nav>
      <div className="border-t border-line px-2 py-3">
        {/* Every member can connect their own AI agents; admins (agents.manage) see all of them. */}
        <Link className={orgNavClass(under(pathname, "/agents"))} href="/agents" title="AI Agents MCP">
          <NavIcon emoji="🤖" {...fixedIcons?.agents} />
          <span className="pc-hide-collapsed truncate">AI Agents MCP</span>
        </Link>
        {showSettings ? (
          <Link className={orgNavClass(under(pathname, "/settings"))} href={settingsHref} title="Settings">
            <NavIcon emoji="⚙️" {...fixedIcons?.settings} />
            <span className="pc-hide-collapsed truncate">Settings</span>
          </Link>
        ) : null}
      </div>
    </>
  );
}

export function OrgPageTitle({ groups }: { groups: OrgNavGroup[] }) {
  const pathname = usePathname() ?? "/";
  const current = currentApp(groups, pathname);
  const title = current ? current.name : under(pathname, "/settings") ? "Settings" : under(pathname, "/agents") ? "AI Agents MCP" : "Dashboard";
  return <p className="min-w-0 truncate text-sm font-semibold">{title}</p>;
}
