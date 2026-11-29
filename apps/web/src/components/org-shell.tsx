import type { AccessSubject } from "@pubcommand/core";
import { brandProfile, can } from "@pubcommand/core";
import Link from "next/link";
import { appForPath, CATEGORY_ORDER, visibleApps, type AppCardSettings } from "@/lib/apps";
import { canManagePublications } from "@/features/pubsetup/module";
import { stopImpersonation } from "@/server/platform-actions";
import { AppFrame } from "./app-frame";
import { SidebarApp } from "./sidebar-app";
import { BrandLogo } from "./brand";
import { BrandSwitcher } from "./brand-switcher";
import { CommandPalette } from "./command-palette";
import { SiteSwitcher } from "./site-switcher";
import { UserMenu } from "./user-menu";
import { switcherPaletteItems, type SwitcherModel } from "@/features/navigation/switcher";
import type { UserMenuModel } from "@/features/navigation/user-menu";

type Brand = { id: string; name: string; niche?: string | null };

/**
 * Sidebar: PubCommand's logo (to the app home), the current brand's logo under it, the apps
 * grouped by area, and one Settings link at the bottom (everything administrative lives there).
 * Top bar: the page title, then your user menu, the organization switcher and the brand picker
 * (on small screens the two pickers move into the phone menu).
 */
export function OrgShell({
  organization,
  brands,
  brand,
  subject,
  pathname,
  impersonating,
  switcher,
  userMenu,
  brandLogos = {},
  cardSettings = {},
  children,
}: {
  organization: { id: string; name: string; slug: string };
  brands: Brand[];
  brand: Brand | null;
  subject: AccessSubject;
  pathname: string;
  email: string;
  impersonating: { targetEmail: string } | null;
  switcher: SwitcherModel;
  userMenu: UserMenuModel;
  /** Brand id → logo URL (and a tile color when the logo is made for dark backgrounds), for brands that uploaded one. */
  brandLogos?: Record<string, { src: string; background: string | null }>;
  /** Staff app-card settings (Admin → Apps (Configure)): app names and apps added under "More apps". */
  cardSettings?: AppCardSettings;
  children: React.ReactNode;
}) {
  const scope = { organizationId: organization.id, brandId: subject.membershipBrandId ?? brand?.id ?? null };
  const apps = visibleApps(subject, scope, brandProfile({ name: brand?.name ?? "", niche: brand?.niche }).niche, cardSettings);
  const current = appForPath(apps, pathname);
  const inSettings = pathname === "/settings" || pathname.startsWith("/settings/");
  const inAgents = pathname === "/agents" || pathname.startsWith("/agents/");
  const canSettings = can(subject, "settings.manage", scope);
  // Publication Setup lives under Settings; publication admins without settings.manage land straight on it.
  const canPublications = subject.entitledModuleIds.includes("pubsetup") && canManagePublications(subject, scope);
  const settingsHref = canSettings ? "/settings" : "/settings/publication-setup";
  const showSettings = canSettings || canPublications;
  const brandLogo = brand ? brandLogos[brand.id] ?? null : null;
  const groups = CATEGORY_ORDER.map((category) => ({ category, apps: apps.filter((app) => app.category === category) })).filter(
    (group) => group.apps.length > 0,
  );

  const sidebar = (
    <div className="flex min-h-full flex-col">
      <div className="space-y-3 px-4 py-4">
        <a href={userMenu.homeHref} className="block" aria-label="PubCommand home: choose an organization">
          <BrandLogo fill className="w-full" />
        </a>
        {brand && brandLogo ? (
          <div
            className="flex items-center justify-center rounded-lg border border-line px-2 py-2"
            style={brandLogo.background ? { background: brandLogo.background } : undefined}
            data-testid="sidebar-brand-logo"
          >
            <img src={brandLogo.src} alt={`${brand.name} logo`} className="h-auto max-h-14 w-full object-contain" />
          </div>
        ) : null}
        {/* Phone menu only: on wider screens these sit in the top bar. */}
        <div className="space-y-2 md:hidden">
          <SiteSwitcher model={switcher} variant="inline" />
          <BrandSwitcher brands={brands} current={brand?.id ?? null} />
        </div>
      </div>
      <nav className="flex-1 px-2 pb-4" aria-label="Apps">
        <Link className={navClass(pathname === "/")} href="/">
          <span aria-hidden className="w-5 text-center">
            🏠
          </span>
          Dashboard
        </Link>
        {groups.map((group) => (
          <div key={group.category} className={group.category === "Pinned" ? "" : "mt-4"}>
            {group.category === "Pinned" ? null : (
              <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">{group.category}</p>
            )}
            {group.apps.map((app) => {
              const open = current?.moduleId === app.moduleId;
              const activeSub = open ? activeSubHref(app.subnav, pathname) : null;
              return (
                <SidebarApp
                  key={app.moduleId}
                  id={app.moduleId}
                  name={app.name}
                  icon={app.icon}
                  href={app.href}
                  open={open}
                  subnav={app.subnav}
                  activeSub={activeSub}
                  linkClass={navClass(open)}
                />
              );
            })}
          </div>
        ))}
      </nav>
      <div className="border-t border-line px-2 py-3">
        {/* Every member can connect their own AI agents; admins (agents.manage) see all of them. */}
        <Link className={navClass(inAgents)} href="/agents">
          <span aria-hidden className="w-5 text-center">
            🤖
          </span>
          AI Agents
        </Link>
        {showSettings ? (
          <Link className={navClass(inSettings)} href={settingsHref}>
            <span aria-hidden className="w-5 text-center">
              ⚙️
            </span>
            Settings
          </Link>
        ) : null}
      </div>
    </div>
  );

  return (
    <div>
      <AppFrame
        banner={
          impersonating ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f9dbaf] bg-[#fffaeb] px-4 py-2 text-sm text-[#93370d]">
              <p className="pc-break min-w-0">Viewing as {impersonating.targetEmail}.</p>
              <form action={stopImpersonation}>
                <button className="inline-flex min-h-11 items-center font-semibold underline">Stop</button>
              </form>
            </div>
          ) : null
        }
        sidebar={sidebar}
        header={
          <div className="flex min-w-0 items-center gap-2">
            <p className="min-w-0 truncate text-sm font-semibold">{current ? current.name : inSettings ? "Settings" : inAgents ? "AI Agents" : "Dashboard"}</p>
            <div className="ml-auto flex min-w-0 items-center gap-2">
              <div className="hidden min-w-0 items-center gap-2 md:flex">
                <SiteSwitcher model={switcher} />
                <BrandSwitcher brands={brands} current={brand?.id ?? null} />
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
          { label: "Dashboard", href: "/", group: "Apps" },
          ...apps.map((app) => ({ label: app.name, href: app.href, group: "Apps" })),
          { label: "AI Agents", href: "/agents", group: "Apps" },
          ...(showSettings ? [{ label: "Settings", href: settingsHref, group: "Apps" }] : []),
          ...(canPublications ? [{ label: "Publication Setup", href: "/settings/publication-setup", group: "Apps" }] : []),
          ...switcherPaletteItems(switcher),
          ...userMenu.links.map((link) => ({ label: link.label, href: link.href, group: "You" })),
        ]}
      />
    </div>
  );
}

/** The sub-menu item for this path: the longest href that matches (so /websites/posts/new beats /websites/posts). */
function activeSubHref(items: { href: string }[], pathname: string): string | null {
  let best: string | null = null;
  for (const item of items) {
    if ((pathname === item.href || pathname.startsWith(`${item.href}/`)) && (!best || item.href.length > best.length)) best = item.href;
  }
  return best;
}

function navClass(active: boolean) {
  return `flex min-h-10 items-center gap-2 rounded-md px-3 text-sm font-medium ${
    active ? "bg-[#e0e7ff] text-[#1e3a8a]" : "text-ink hover:bg-canvas"
  }`;
}
