import type { AccessSubject } from "@pubcommand/core";
import { brandProfile, can } from "@pubcommand/core";
import { CATEGORY_ORDER, FIXED_NAV_ITEMS, navIconImages, visibleApps, type AppCardSettings } from "@/lib/apps";
import { applyMenuLayout, type MenuLayout } from "@/features/navigation/menu-layout";
import { canManagePublications } from "@/features/pubsetup/module";
import { canCalendarSetup } from "@/features/promo-projects/calendar-access";
import { stopImpersonation } from "@/server/platform-actions";
import { AppFrame } from "./app-frame";
import { OrgNav, OrgPageTitle, type FixedNavIcons, type OrgNavGroup } from "./org-nav";
import { SidebarLogo } from "./nav-icon";
import { BrandSwitcher } from "./brand-switcher";
import { CommandPalette } from "./command-palette";
import { SiteSwitcher } from "./site-switcher";
import { UserMenu } from "./user-menu";
import { switcherPaletteItems, type SwitcherModel } from "@/features/navigation/switcher";
import type { UserMenuModel } from "@/features/navigation/user-menu";

type Brand = { id: string; name: string; niche?: string | null };

/**
 * Sidebar: PubCommand's logo (to the app home), the current brand's logo under it, the apps
 * grouped by area in the order staff set (Console → Apps → Menu & icons), and one Settings link at
 * the bottom (everything administrative lives there). It collapses to icons and has the dark-mode
 * button at the bottom (AppFrame).
 * Top bar: the page title, then your user menu, the organization switcher and the brand picker
 * (on small screens the two pickers move into the phone menu).
 */
export function OrgShell({
  organization,
  brands,
  brand,
  subject,
  impersonating,
  switcher,
  userMenu,
  brandLogos = {},
  cardSettings = {},
  menuLayout = null,
  children,
}: {
  organization: { id: string; name: string; slug: string };
  brands: Brand[];
  brand: Brand | null;
  subject: AccessSubject;
  /** Not used for the current page any more (the nav reads it in the browser); kept for callers. */
  pathname?: string;
  email: string;
  impersonating: { targetEmail: string } | null;
  switcher: SwitcherModel;
  userMenu: UserMenuModel;
  /** Brand id → logo URL (and a tile color when the logo is made for dark backgrounds), for brands that uploaded one. */
  brandLogos?: Record<string, { src: string; background: string | null }>;
  /** Staff app-card settings (Admin → Apps (Configure)): app names and apps added under "More apps". */
  cardSettings?: AppCardSettings;
  /** The sidebar's order (Console → Apps → Menu & icons); null keeps the built-in order. */
  menuLayout?: MenuLayout | null;
  children: React.ReactNode;
}) {
  const scope = { organizationId: organization.id, brandId: subject.membershipBrandId ?? brand?.id ?? null };
  const apps = visibleApps(subject, scope, brandProfile({ name: brand?.name ?? "", niche: brand?.niche }).niche, cardSettings);
  const canSettings = can(subject, "settings.manage", scope);
  // Publication Setup lives under Settings; publication admins without settings.manage land straight on it.
  const canPublications = subject.entitledModuleIds.includes("pubsetup") && canManagePublications(subject, scope);
  // Calendar writers reach the Calendar setup (Settings → Calendar, moved from the Calendar's old Setup tab).
  const canCalendar = Boolean(brand) && canCalendarSetup(subject, scope, true);
  const settingsHref = canSettings ? "/settings" : canPublications ? "/settings/publication-setup" : "/settings/calendar";
  const showSettings = canSettings || canPublications || canCalendar;
  const brandLogo = brand ? brandLogos[brand.id] ?? null : null;
  const groups = applyMenuLayout(apps, CATEGORY_ORDER, menuLayout);
  // Plain data for the client nav (it reads the current page in the browser).
  const navGroups: OrgNavGroup[] = groups.map((group) => ({
    category: group.category,
    label: group.label,
    apps: group.apps.map((app) => ({
      moduleId: app.moduleId,
      name: app.name,
      icon: app.icon,
      images: navIconImages(app.moduleId, cardSettings[app.moduleId]),
      href: app.href,
      subnav: app.subnav,
    })),
  }));
  const fixedIcons = Object.fromEntries(FIXED_NAV_ITEMS.map((item) => [item.key, navIconImages(item.moduleId, cardSettings[item.moduleId])])) as FixedNavIcons;

  const sidebar = (
    <div className="flex min-h-full flex-col">
      <div className="space-y-3 px-4 py-4">
        <SidebarLogo href={userMenu.homeHref} />
        {brand && brandLogo ? (
          <div
            className="pc-hide-collapsed flex items-center justify-center rounded-lg border border-line px-2 py-2"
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
      <OrgNav groups={navGroups} settingsHref={settingsHref} showSettings={showSettings} fixedIcons={fixedIcons} />
    </div>
  );

  return (
    <div>
      <AppFrame
        theme={userMenu.theme}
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
            <OrgPageTitle groups={navGroups} />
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
          { label: "AI Agents MCP", href: "/agents", group: "Apps" },
          ...(showSettings ? [{ label: "Settings", href: settingsHref, group: "Apps" }] : []),
          ...(canPublications ? [{ label: "Publication Setup", href: "/settings/publication-setup", group: "Apps" }] : []),
          ...switcherPaletteItems(switcher),
          ...userMenu.links.map((link) => ({ label: link.label, href: link.href, group: "You" })),
        ]}
      />
    </div>
  );
}


