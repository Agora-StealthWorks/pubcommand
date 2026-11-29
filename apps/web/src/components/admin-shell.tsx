import type { PlatformRole } from "@pubcommand/core";
import { BrandLogo } from "./brand";
import Link from "next/link";
import { AppFrame } from "./app-frame";
import { CommandPalette } from "./command-palette";
import { SiteSwitcher } from "./site-switcher";
import { UserMenu } from "./user-menu";
import { switcherPaletteItems, type SwitcherModel } from "@/features/navigation/switcher";
import { adminGroupActive, adminLinkActive, adminPaletteItems, isAdminNavGroup, visibleAdminNav } from "@/features/navigation/admin-nav";
import type { UserMenuModel } from "@/features/navigation/user-menu";

export function AdminShell({
  role,
  email,
  pathname,
  switcher,
  userMenu,
  children,
}: {
  role: PlatformRole;
  email: string;
  pathname: string;
  switcher: SwitcherModel;
  userMenu: UserMenuModel;
  children: React.ReactNode;
}) {
  const visible = visibleAdminNav(role);
  return (
    <>
      <AppFrame
        sidebar={
          <div className="px-3 py-4">
            <a href={userMenu.homeHref} className="block px-1" aria-label="PubCommand home: choose an organization">
              <BrandLogo fill className="w-full" />
            </a>
            {/* Phone menu only: on wider screens the switcher sits in the top bar. */}
            <div className="mt-3 px-1 md:hidden">
              <SiteSwitcher model={switcher} variant="inline" />
            </div>
            <nav className="mt-4" aria-label="Platform console">
              {visible.map((entry) =>
                isAdminNavGroup(entry) ? (
                  <details key={entry.id} open={adminGroupActive(pathname, entry)} className="group">
                    <summary className={`${navClass(false)} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
                      <span className="truncate">{entry.label}</span>
                      <span aria-hidden className="ml-auto text-xs text-muted group-open:rotate-90">▸</span>
                    </summary>
                    <div className="mb-1 ml-3 mt-1 border-l-2 border-[#e0e7ff] pl-2" aria-label={`${entry.label} pages`}>
                      {entry.children.map((child) => {
                        const active = adminLinkActive(pathname, child, entry.children);
                        return (
                          <Link
                            key={child.href}
                            href={child.href}
                            aria-current={active ? "page" : undefined}
                            className={`flex min-h-9 items-center rounded-md px-2.5 text-[13px] ${active ? "bg-[#dbe7ff] font-semibold text-[#1e3a8a]" : "text-muted hover:bg-canvas hover:text-ink"}`}
                          >
                            {child.label}
                          </Link>
                        );
                      })}
                    </div>
                  </details>
                ) : (
                  <Link key={entry.href} href={entry.href} aria-current={adminLinkActive(pathname, entry) ? "page" : undefined} className={navClass(adminLinkActive(pathname, entry))}>
                    {entry.label}
                  </Link>
                ),
              )}
            </nav>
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

function navClass(active: boolean) {
  return `flex min-h-11 items-center rounded-md px-3 text-sm font-medium ${active ? "bg-[#dbe7ff] text-[#1e3a8a]" : "hover:bg-canvas"}`;
}
