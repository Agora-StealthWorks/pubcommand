"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { sidebarItems, type OrgSubNavItem } from "@/features/navigation/org-nav-items";
import { NavIcon } from "./nav-icon";
import type { NavIconImages } from "./org-nav";
import { useSidebar } from "./sidebar-state";

/**
 * One app in the sidebar. An app with its own pages (e.g. Websites) opens and closes
 * when you click its name; its first sub-item is the app's overview ("Overview", or the app's own label for it). It is open
 * while you are inside the app and closed everywhere else, like every other app (it used to be remembered per
 * browser, which left apps open on every page). In the collapsed menu
 * (icons only) the icon goes straight to the app.
 */
export function SidebarApp({
  name,
  icon,
  images,
  href,
  open,
  subnav,
  activeSub,
  linkClass,
}: {
  /** The app (module id); kept for callers and keys. */
  id: string;
  name: string;
  icon: string;
  images?: NavIconImages;
  href: string;
  open: boolean;
  subnav: OrgSubNavItem[];
  activeSub: string | null;
  linkClass: string;
}) {
  const [expanded, setExpanded] = useState(open);
  // Follows the page: open inside the app, closed when you move to another one.
  useEffect(() => {
    setExpanded(open);
  }, [open]);
  const { collapsed } = useSidebar();
  const router = useRouter();

  if (!subnav.length) {
    return (
      <Link className={linkClass} href={href} title={name}>
        <NavIcon emoji={icon} {...images} />
        <span className="pc-hide-collapsed truncate">{name}</span>
      </Link>
    );
  }

  const toggle = () => {
    if (collapsed) {
      router.push(href);
      return;
    }
    setExpanded((value) => !value);
  };
  const items = sidebarItems(href, subnav);
  const overviewActive = open && (activeSub === null || activeSub === href);
  return (
    <div>
      <button type="button" onClick={toggle} aria-expanded={expanded} title={name} className={`${linkClass} w-full text-left`}>
        <NavIcon emoji={icon} {...images} />
        <span className="pc-hide-collapsed truncate">{name}</span>
        <span aria-hidden className="pc-hide-collapsed ml-auto text-xs text-muted">
          {expanded ? "▾" : "▸"}
        </span>
      </button>
      {expanded ? (
        <div className="pc-hide-collapsed mb-1 ml-5 mt-1 border-l-2 border-[#e0e7ff] pl-2" aria-label={`${name} pages`}>
          {items.map((item) => {
            const active = item.href === href ? overviewActive : activeSub === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex min-h-9 items-center rounded-md px-2.5 text-[13px] ${active ? "bg-[#f1f4fb] font-semibold text-[#1e3a8a]" : "text-muted hover:bg-canvas hover:text-ink"}`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
