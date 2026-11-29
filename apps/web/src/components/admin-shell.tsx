import { platformCan, PLATFORM_PERMISSIONS, type PlatformRole } from "@pubcommand/core";
import { BrandLogo } from "./brand";
import Link from "next/link";
import { AppFrame } from "./app-frame";
import { CommandPalette } from "./command-palette";
import { SiteSwitcher } from "./site-switcher";
import { UserMenu } from "./user-menu";
import { switcherPaletteItems, type SwitcherModel } from "@/features/navigation/switcher";
import type { UserMenuModel } from "@/features/navigation/user-menu";

const links: { href: string; label: string; permissions: string[]; superAdminOnly?: boolean }[] = [
  { href: "/", label: "Overview", permissions: [PLATFORM_PERMISSIONS.viewOrgs] },
  { href: "/orgs", label: "Organizations", permissions: [PLATFORM_PERMISSIONS.viewOrgs] },
  { href: "/users", label: "Users", permissions: [PLATFORM_PERMISSIONS.viewUsers] },
  { href: "/plans", label: "Plans", permissions: [PLATFORM_PERMISSIONS.managePlans, PLATFORM_PERMISSIONS.manageModules] },
  { href: "/domains", label: "Domains", permissions: [PLATFORM_PERMISSIONS.manageDomains] },
  { href: "/app-cards", label: "App cards", permissions: [PLATFORM_PERMISSIONS.manageModules] },
  { href: "/emails", label: "Emails", permissions: [PLATFORM_PERMISSIONS.manageSystemEmails] },
  { href: "/staff", label: "Staff", permissions: [PLATFORM_PERMISSIONS.manageStaff] },
  { href: "/brain", label: "Master Brain", permissions: [PLATFORM_PERMISSIONS.manageBrain] },
  { href: "/brain/chat", label: "BrainChat", permissions: [PLATFORM_PERMISSIONS.manageBrain] },
  { href: "/promo-studio", label: "Promo Analyzer", permissions: [PLATFORM_PERMISSIONS.manageBrain] },
  { href: "/intel/videos", label: "VidRipper", permissions: [PLATFORM_PERMISSIONS.manageBrain] },
  { href: "/ispy", label: "iSpy", permissions: [PLATFORM_PERMISSIONS.manageIspy] },
  { href: "/track-record", label: "Track Record", permissions: [PLATFORM_PERMISSIONS.viewOrgs] },
  // Usage holds the dashboard plus Activity, Audit and Jobs (tabs on the Usage page).
  { href: "/usage", label: "Usage", permissions: [PLATFORM_PERMISSIONS.viewAudit, PLATFORM_PERMISSIONS.manageJobs] },
  { href: "/agents", label: "AI Agents", permissions: [PLATFORM_PERMISSIONS.manageStaff], superAdminOnly: true },
];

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
  const visible = links.filter((link) => (!link.superAdminOnly || role === "SUPER_ADMIN") && link.permissions.some((permission) => platformCan(role, permission)));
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
              {visible.map((link) => (
                <Link key={link.href} href={link.href} className={navClass(isCurrent(pathname, link.href))}>
                  {link.label}
                </Link>
              ))}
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
              <UserMenu model={userMenu} />
              <div className="hidden md:block">
                <SiteSwitcher model={switcher} />
              </div>
            </div>
          </div>
        }
      >
        {children}
      </AppFrame>
      <CommandPalette
        items={[
          ...visible.map((link) => ({ label: link.label, href: link.href, group: "Platform console" })),
          ...switcherPaletteItems(switcher),
          ...userMenu.links.map((link) => ({ label: link.label, href: link.href, group: "You" })),
        ]}
      />
    </>
  );
}

function isCurrent(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  // BrainChat has its own entry; the Master Brain entry covers the rest of /brain.
  if (href === "/brain" && pathname.startsWith("/brain/chat")) return false;
  if (href === "/intel/videos") return pathname.startsWith("/intel");
  if (href === "/usage") return pathname.startsWith("/usage") || pathname === "/audit" || pathname === "/jobs";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function navClass(active: boolean) {
  return `flex min-h-11 items-center rounded-md px-3 text-sm font-medium ${active ? "bg-[#dbe7ff] text-[#1e3a8a]" : "hover:bg-canvas"}`;
}
