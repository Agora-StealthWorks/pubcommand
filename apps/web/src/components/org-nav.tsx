"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SidebarApp } from "./sidebar-app";

/**
 * The organization sidebar's links and the top bar's page title. Client components on purpose:
 * the shell's layout is not re-rendered when someone moves between pages, so the current page is
 * read from the browser (usePathname), not from the layout's request.
 */

export type OrgNavApp = { moduleId: string; name: string; icon: string; href: string; subnav: { label: string; href: string }[] };
export type OrgNavGroup = { category: string; apps: OrgNavApp[] };

function under(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function currentApp(groups: readonly OrgNavGroup[], pathname: string): OrgNavApp | null {
  for (const group of groups) for (const app of group.apps) if (under(pathname, app.href)) return app;
  return null;
}

/** The sub-menu item for this path: the longest href that matches (so /websites/posts/new beats /websites/posts). */
function activeSubHref(items: { href: string }[], pathname: string): string | null {
  let best: string | null = null;
  for (const item of items) if (under(pathname, item.href) && (!best || item.href.length > best.length)) best = item.href;
  return best;
}

export function orgNavClass(active: boolean) {
  return `flex min-h-10 items-center gap-2 rounded-md px-3 text-sm font-medium ${active ? "bg-[#e0e7ff] text-[#1e3a8a]" : "text-ink hover:bg-canvas"}`;
}

export function OrgNav({ groups, settingsHref, showSettings }: { groups: OrgNavGroup[]; settingsHref: string; showSettings: boolean }) {
  const pathname = usePathname() ?? "/";
  const current = currentApp(groups, pathname);
  return (
    <>
      <nav className="flex-1 px-2 pb-4" aria-label="Apps">
        <Link className={orgNavClass(pathname === "/")} href="/" aria-current={pathname === "/" ? "page" : undefined}>
          <span aria-hidden className="w-5 text-center">
            🏠
          </span>
          Dashboard
        </Link>
        {groups.map((group) => (
          <div key={group.category} className={group.category === "Pinned" ? "" : "mt-4"}>
            {group.category === "Pinned" ? null : <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">{group.category}</p>}
            {group.apps.map((app) => {
              const open = current?.moduleId === app.moduleId;
              return (
                <SidebarApp
                  key={app.moduleId}
                  id={app.moduleId}
                  name={app.name}
                  icon={app.icon}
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
        <Link className={orgNavClass(under(pathname, "/agents"))} href="/agents">
          <span aria-hidden className="w-5 text-center">
            🤖
          </span>
          AI Agents
        </Link>
        {showSettings ? (
          <Link className={orgNavClass(under(pathname, "/settings"))} href={settingsHref}>
            <span aria-hidden className="w-5 text-center">
              ⚙️
            </span>
            Settings
          </Link>
        ) : null}
      </div>
    </>
  );
}

export function OrgPageTitle({ groups }: { groups: OrgNavGroup[] }) {
  const pathname = usePathname() ?? "/";
  const current = currentApp(groups, pathname);
  const title = current ? current.name : under(pathname, "/settings") ? "Settings" : under(pathname, "/agents") ? "AI Agents" : "Dashboard";
  return <p className="min-w-0 truncate text-sm font-semibold">{title}</p>;
}
