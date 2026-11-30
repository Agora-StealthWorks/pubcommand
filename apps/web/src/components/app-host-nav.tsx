"use client";

import { usePathname } from "next/navigation";

/** The app host sidebar links (home, What's new, Support, Downloads, Your settings), highlighting the page you are on. */
export type AppHostLink = { href: string; path: string; label: string; icon: string };

export function AppHostNav({ links }: { links: AppHostLink[] }) {
  const pathname = usePathname() ?? "/";
  return (
    <nav className="px-2 pb-4" aria-label="PubCommand">
      {links.map((link) => {
        const active = link.path === "/" ? pathname === "/" : pathname === link.path || pathname.startsWith(`${link.path}/`);
        return (
          <a
            key={link.path}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={`flex min-h-10 items-center gap-2 rounded-md px-3 text-sm font-medium ${active ? "bg-[#e0e7ff] text-[#1e3a8a]" : "text-ink hover:bg-canvas"}`}
          >
            <span aria-hidden className="w-5 text-center">
              {link.icon}
            </span>
            {link.label}
          </a>
        );
      })}
    </nav>
  );
}
