"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { UsageBeacon } from "@/features/usage/beacon";
import { OwnerFooter } from "./brand";
import { DesktopAsideContext, SidebarStateProvider, themeScript, useSidebar } from "./sidebar-state";

/**
 * The button at the bottom of the desktop sidebar: collapse the sidebar to its icons (remembered in
 * this browser). Dark mode is in Your settings → Appearance.
 */
function SidebarControls() {
  const { collapsed, setCollapsed } = useSidebar();
  return (
    <div className="shrink-0 border-t border-line bg-white px-2 py-2">
      <button
        type="button"
        className="pc-nav-item flex min-h-10 w-full items-center gap-2 rounded-md px-3 text-sm font-medium text-muted hover:bg-canvas hover:text-ink"
        onClick={() => setCollapsed(!collapsed)}
        aria-expanded={!collapsed}
        title={collapsed ? "Expand the menu" : "Collapse the menu to icons"}
        data-testid="sidebar-collapse"
      >
        <span aria-hidden className="w-6 text-center">
          {collapsed ? "»" : "«"}
        </span>
        <span className={collapsed ? "sr-only" : "pc-hide-collapsed truncate"}>{collapsed ? "Expand menu" : "Collapse menu"}</span>
      </button>
    </div>
  );
}

/** `theme`: the signed-in person's choice in Your settings → Appearance (UserMenuModel.theme). */
export function AppFrame({ theme = "light", ...props }: Parameters<typeof Frame>[0] & { theme?: "light" | "dark" }) {
  return (
    <SidebarStateProvider theme={theme}>
      {/* Applies the theme and the remembered collapsed menu before the first paint. */}
      <script dangerouslySetInnerHTML={{ __html: themeScript(theme) }} />
      <Frame {...props} />
    </SidebarStateProvider>
  );
}

function Frame({
  sidebar,
  header,
  banner,
  footer = true,
  children,
}: {
  sidebar: React.ReactNode;
  header: React.ReactNode;
  banner?: React.ReactNode;
  /** Off where the page's layout already adds the footer (app.<root>). */
  footer?: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  return (
    <div className="min-h-screen max-w-full bg-canvas text-ink">
      <UsageBeacon />
      {banner}
      <div className="pc-frame md:grid md:min-h-screen">
        <aside className="pc-aside-desktop hidden border-r border-line bg-white md:sticky md:top-0 md:flex md:h-screen md:flex-col">
          <DesktopAsideContext.Provider value>
            <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">{sidebar}</div>
            <SidebarControls />
          </DesktopAsideContext.Provider>
        </aside>
        {open ? (
          <div className="fixed inset-0 z-40 md:hidden">
            <button
              type="button"
              aria-label="Close menu"
              className="absolute inset-0 bg-[#0b1220]/30"
              onClick={() => setOpen(false)}
            />
            <aside className="absolute inset-y-0 left-0 flex w-[min(18rem,calc(100%-2.5rem))] max-w-full flex-col overflow-y-auto border-r border-line bg-white shadow-lg">
              <div className="flex h-14 shrink-0 items-center justify-end border-b border-line px-2">
                <button
                  type="button"
                  aria-label="Close menu"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-line text-lg"
                  onClick={() => setOpen(false)}
                >
                  ×
                </button>
              </div>
              <div
                onClick={(event) => {
                  if ((event.target as HTMLElement).closest("a")) setOpen(false);
                }}
              >
                {sidebar}
              </div>
            </aside>
          </div>
        ) : null}
        <div className="flex min-h-screen min-w-0 max-w-full flex-col">
          <header className="flex min-h-14 min-w-0 items-center gap-2 border-b border-line bg-white px-3 py-2">
            <button
              type="button"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-line bg-white md:hidden"
              aria-label="Open menu"
              aria-expanded={open}
              onClick={() => setOpen(true)}
            >
              <span className="flex flex-col gap-1" aria-hidden>
                <span className="block h-0.5 w-4 bg-ink" />
                <span className="block h-0.5 w-4 bg-ink" />
                <span className="block h-0.5 w-4 bg-ink" />
              </span>
            </button>
            <div className="min-w-0 flex-1">{header}</div>
          </header>
          <main className="pc-main min-w-0 flex-1 px-4 py-5 sm:px-6">{children}</main>
          {footer ? <OwnerFooter /> : null}
        </div>
      </div>
    </div>
  );
}
