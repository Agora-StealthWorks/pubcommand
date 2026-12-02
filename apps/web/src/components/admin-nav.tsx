"use client";

import type { PlatformRole } from "@pubcommand/core";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NavIcon, NavInitial } from "./nav-icon";
import { useSidebar } from "./sidebar-state";
import { adminGroupActive, adminLinkActive, applyAdminMenuLayout, isAdminNavGroup, visibleAdminNav, type AdminMenuLayout } from "@/features/navigation/admin-nav";

/**
 * The console sidebar links. A client component on purpose: the console layout is not re-rendered
 * when someone moves between pages, so the current page is read from the browser (usePathname).
 * Reading it from the layout's request left the previous page highlighted.
 * `base` (the console's address) is set when the menu is shown on another host (app.<root>): the
 * links then go to the console, and nothing is highlighted.
 */
export function AdminNav({
  role,
  base,
  layout = null,
  icons = {},
}: {
  role: PlatformRole;
  base?: string;
  /** Console → Apps → Menu & icons: order, names and whether icons show. */
  layout?: AdminMenuLayout | null;
  /** Uploaded icons by entry key or page href (shown only when layout.showIcons). */
  icons?: Record<string, { light: string | null; dark: string | null }>;
}) {
  const showIcons = layout?.showIcons === true;
  // With icons on: the uploaded icon, or the two letters, always. Off: two letters only in the collapsed menu.
  const lead = (key: string, label: string) => {
    const images = icons[key];
    if (showIcons && (images?.light || images?.dark)) return <NavIcon emoji="" light={images.light} dark={images.dark} />;
    if (showIcons) return <NavInitial label={label} always />;
    return <NavInitial label={label} />;
  };
  const childIcon = (key: string) => {
    const images = icons[key];
    return showIcons && (images?.light || images?.dark) ? <NavIcon emoji="" light={images.light} dark={images.dark} /> : null;
  };
  const browserPath = usePathname() ?? "/";
  // On another host no console page is current: a path that matches nothing.
  const pathname = base ? "\u0000" : browserPath;
  const to = (href: string) => (base ? `${base.replace(/\/$/, "")}${href}` : href);
  const visible = visibleAdminNav(role, applyAdminMenuLayout(layout));
  const { collapsed, setCollapsed } = useSidebar();
  return (
      <nav className="mt-4" aria-label="Platform console">
        <p className="pc-hide-collapsed mb-1 px-3 text-xs font-medium text-muted">Admin Panel:</p>
        {visible.map((entry) =>
          isAdminNavGroup(entry) ? (
            <details key={entry.id} open={adminGroupActive(pathname, entry)} className="group">
              <summary
                className={`${navClass(false)} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}
                title={entry.label}
                onClick={(event) => {
                  // Collapsed menu: a group's pages are hidden, so open the menu to show them.
                  if (!collapsed) return;
                  event.preventDefault();
                  setCollapsed(false);
                  (event.currentTarget.parentElement as HTMLDetailsElement | null)?.setAttribute("open", "");
                }}
              >
                {lead(`group:${entry.id}`, entry.label)}
                <span className="pc-hide-collapsed truncate">{entry.label}</span>
                <span aria-hidden className="pc-hide-collapsed ml-auto text-xs text-muted group-open:rotate-90">▸</span>
              </summary>
              <div className="pc-hide-collapsed mb-1 ml-3 mt-1 border-l-2 border-[#e0e7ff] pl-2" aria-label={`${entry.label} pages`}>
                {entry.children.map((child) => {
                  const active = adminLinkActive(pathname, child, entry.children);
                  return (
                    <Link
                      key={child.href}
                      href={to(child.href)}
                      aria-current={active ? "page" : undefined}
                      className={`flex min-h-9 items-center gap-2 rounded-md px-2.5 text-[13px] ${active ? "bg-[#dbe7ff] font-semibold text-[#1e3a8a]" : "text-muted hover:bg-canvas hover:text-ink"}`}
                    >
                      {childIcon(child.href)}
                      {child.label}
                    </Link>
                  );
                })}
              </div>
            </details>
          ) : (
            <Link
              key={entry.href}
              href={to(entry.href)}
              title={entry.label}
              aria-current={adminLinkActive(pathname, entry) ? "page" : undefined}
              className={navClass(adminLinkActive(pathname, entry))}
            >
              {lead(entry.href, entry.label)}
              <span className="pc-hide-collapsed truncate">{entry.label}</span>
            </Link>
          ),
        )}
      </nav>
  );
}
function navClass(active: boolean) {
  return `pc-nav-item flex min-h-11 items-center gap-2 rounded-md px-3 text-sm font-medium ${active ? "bg-[#dbe7ff] text-[#1e3a8a]" : "hover:bg-canvas"}`;
}
