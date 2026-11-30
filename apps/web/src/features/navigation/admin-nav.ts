import { hasFullPlatformAccess, platformCan, PLATFORM_PERMISSIONS, type PlatformRole } from "@pubcommand/core";

/**
 * The platform console sidebar (admin.<root>): top-level links and groups with sub-items.
 * A group is shown when the person may open at least one of its sub-items, and starts open
 * while one of them is the current page. The ⌘K palette lists the same pages.
 */

export type AdminNavLink = {
  href: string;
  label: string;
  /** Any one of these platform permissions shows the link. */
  permissions: string[];
  superAdminOnly?: boolean;
  /** Extra paths that count as this page (e.g. the old /audit under Usage). */
  alsoActive?: (pathname: string) => boolean;
  /** One line for landing pages (Platform Settings). */
  description?: string;
};

export type AdminNavGroup = { id: string; label: string; children: AdminNavLink[] };

export type AdminNavEntry = AdminNavLink | AdminNavGroup;

export const ADMIN_NAV: AdminNavEntry[] = [
  // Admin Settings first (above Organizations), as Stephen asked.
  {
    id: "platform",
    label: "Admin Settings",
    children: [
      {
        href: "/platform",
        label: "Overview",
        permissions: [
          PLATFORM_PERMISSIONS.manageSystemEmails,
          PLATFORM_PERMISSIONS.viewAudit,
          PLATFORM_PERMISSIONS.manageJobs,
          PLATFORM_PERMISSIONS.viewOrgs,
          PLATFORM_PERMISSIONS.manageBrain,
        ],
      },
      {
        href: "/emails",
        label: "Emails",
        description: "The emails PubCommand sends itself (invites, sign-in links, password resets) and the masthead logo size.",
        permissions: [PLATFORM_PERMISSIONS.manageSystemEmails],
      },
      // Usage holds the dashboard plus Activity, Audit and Jobs (tabs on the Usage page).
      {
        href: "/usage",
        label: "Usage",
        description: "Who uses what: the Usage dashboard, Activity, Audit and Jobs.",
        permissions: [PLATFORM_PERMISSIONS.viewAudit, PLATFORM_PERMISSIONS.manageJobs],
        alsoActive: (pathname) => pathname === "/audit" || pathname === "/jobs",
      },
      {
        href: "/agents",
        label: "AI Agents",
        description: "Platform AI agents, their access and MCP connections.",
        permissions: [PLATFORM_PERMISSIONS.manageStaff],
        superAdminOnly: true,
      },
      { href: "/changelog", label: "Changelog", description: "What changed in PubCommand, release by release.", permissions: [PLATFORM_PERMISSIONS.viewOrgs] },
      {
        href: "/support",
        label: "Platform Support",
        description: "The Platform Support knowledge base: the answers support gives staff and customers.",
        permissions: [PLATFORM_PERMISSIONS.viewOrgs],
      },
    ],
  },
  { href: "/orgs", label: "Organizations", permissions: [PLATFORM_PERMISSIONS.viewOrgs] },
  {
    href: "/users",
    label: "Users",
    permissions: [PLATFORM_PERMISSIONS.viewUsers, PLATFORM_PERMISSIONS.manageStaff],
    alsoActive: (pathname) => pathname === "/staff",
  },
  { href: "/domains", label: "Domains", permissions: [PLATFORM_PERMISSIONS.manageDomains] },
  {
    href: "/apps",
    label: "Apps",
    permissions: [PLATFORM_PERMISSIONS.manageModules],
    alsoActive: (pathname) => pathname === "/app-cards" || pathname === "/plans",
  },
  { href: "/roles", label: "Roles & groups", permissions: [PLATFORM_PERMISSIONS.manageStaff], superAdminOnly: true },
  {
    id: "brain",
    label: "Master Brain",
    children: [
      { href: "/brain", label: "Brain", permissions: [PLATFORM_PERMISSIONS.manageBrain] },
      { href: "/brain/chat", label: "BrainChat", permissions: [PLATFORM_PERMISSIONS.manageBrain] },
    ],
  },
  { href: "/promo-studio", label: "Promo Analyzer", permissions: [PLATFORM_PERMISSIONS.manageBrain] },
  {
    href: "/intel/videos",
    label: "VidRipper",
    permissions: [PLATFORM_PERMISSIONS.manageBrain],
    alsoActive: (pathname) => pathname.startsWith("/intel"),
  },
  { href: "/ispy", label: "iSpy", permissions: [PLATFORM_PERMISSIONS.manageIspy] },
  { href: "/track-record", label: "Track Record", permissions: [PLATFORM_PERMISSIONS.viewOrgs] },
  { href: "/reporting", label: "Reporting", permissions: [PLATFORM_PERMISSIONS.viewReporting] },
  // Promo model tracking and rules: the same staff as Reporting (its results come from Reporting's sales).
  { href: "/promo-model", label: "Promo model", permissions: [PLATFORM_PERMISSIONS.viewReporting] },
];

export function isAdminNavGroup(entry: AdminNavEntry): entry is AdminNavGroup {
  return "children" in entry;
}

export function adminLinkVisible(role: PlatformRole, link: AdminNavLink): boolean {
  return (!link.superAdminOnly || hasFullPlatformAccess(role)) && link.permissions.some((permission) => platformCan(role, permission));
}

/** The entries this role may see; groups keep only their visible sub-items and vanish when none are left. */
export function visibleAdminNav(role: PlatformRole, entries: AdminNavEntry[] = ADMIN_NAV): AdminNavEntry[] {
  const out: AdminNavEntry[] = [];
  for (const entry of entries) {
    if (isAdminNavGroup(entry)) {
      const children = entry.children.filter((child) => adminLinkVisible(role, child));
      if (children.length) out.push({ ...entry, children });
    } else if (adminLinkVisible(role, entry)) {
      out.push(entry);
    }
  }
  return out;
}

/** Is this link the current page? The deepest matching link wins, so /brain/chat is BrainChat, not Brain. */
export function adminLinkActive(pathname: string, link: AdminNavLink, siblings: AdminNavLink[] = []): boolean {
  if (link.alsoActive?.(pathname)) return true;
  if (link.href === "/") return pathname === "/";
  const matches = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  if (!matches(link.href)) return false;
  return !siblings.some((other) => other.href.length > link.href.length && other.href.startsWith(`${link.href}/`) && matches(other.href));
}

export function adminGroupActive(pathname: string, group: AdminNavGroup): boolean {
  return group.children.some((child) => adminLinkActive(pathname, child, group.children));
}

/** Flat list for the ⌘K palette: "Master Brain › BrainChat", "Platform Settings › Emails". */
export function adminPaletteItems(entries: AdminNavEntry[]): { label: string; href: string; group: string }[] {
  return entries.flatMap((entry) =>
    isAdminNavGroup(entry)
      ? entry.children.map((child) => ({
          label: child.label === "Overview" ? entry.label : `${entry.label} › ${child.label}`,
          href: child.href,
          group: "Platform console",
        }))
      : [{ label: entry.label, href: entry.href, group: "Platform console" }],
  );
}
