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
  /** Paths under this link's href that belong to another page (e.g. /promo-studio/new is not the Promo Directory). */
  notActive?: (pathname: string) => boolean;
  /** One line for landing pages (Platform Settings). */
  description?: string;
};

export type AdminNavGroup = { id: string; label: string; children: AdminNavLink[] };

export type AdminNavEntry = AdminNavLink | AdminNavGroup;

const under = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

/** The Promo Analyzer's pages (upload and its tool tabs); every other /promo-studio page is the Promo Directory (promo profiles). */
const PROMO_ANALYZER_PATHS = [
  "/promo-studio/new",
  "/promo-studio/copy-lab",
  "/promo-studio/performance",
  "/promo-studio/lessons",
  "/promo-studio/publishers",
  "/promo-studio/bulk",
  "/promo-studio/training",
];

export const ADMIN_NAV: AdminNavEntry[] = [
  { href: "/orgs", label: "Organizations", permissions: [PLATFORM_PERMISSIONS.viewOrgs] },
  {
    href: "/users",
    label: "Users",
    permissions: [PLATFORM_PERMISSIONS.viewUsers, PLATFORM_PERMISSIONS.manageStaff],
    alsoActive: (pathname) => pathname === "/staff",
  },
  { href: "/domains", label: "Domains", permissions: [PLATFORM_PERMISSIONS.manageDomains] },
  // Apps: switch apps on or off and set their cards; Menu & icons orders every organization's sidebar.
  {
    id: "apps",
    label: "Apps",
    children: [
      {
        href: "/apps",
        label: "App settings",
        description: "Turn apps on or off for everyone, their dashboard cards, and the apps a new organization starts with.",
        permissions: [PLATFORM_PERMISSIONS.manageModules],
        alsoActive: (pathname) => pathname === "/app-cards" || pathname === "/plans",
      },
      {
        href: "/apps/menu",
        label: "Menu & icons",
        description: "Drag to reorder the organization sidebar's sections and apps, and upload round icons for light and dark mode.",
        permissions: [PLATFORM_PERMISSIONS.manageModules],
      },
    ],
  },
  { href: "/roles", label: "Roles & groups", permissions: [PLATFORM_PERMISSIONS.manageStaff], superAdminOnly: true },
  {
    id: "brain",
    label: "Master Brain",
    children: [
      { href: "/brain", label: "Brain", permissions: [PLATFORM_PERMISSIONS.manageBrain] },
      { href: "/brain/map", label: "Brain Map", permissions: [PLATFORM_PERMISSIONS.manageBrain] },
      { href: "/brain/chat", label: "BrainChat", permissions: [PLATFORM_PERMISSIONS.manageBrain] },
    ],
  },
  // Promos: the console's Promo Directory and Promo Analyzer (its tool tabs count as the Analyzer), and the Promo
  // Model's tracking and rules (the same staff as Reporting: its results come from Reporting's sales).
  {
    id: "promos",
    label: "Promos",
    children: [
      {
        href: "/promo-studio",
        label: "Promo Directory",
        permissions: [PLATFORM_PERMISSIONS.manageBrain],
        notActive: (pathname) => PROMO_ANALYZER_PATHS.some((path) => under(pathname, path)) || under(pathname, "/promo-studio/model"),
      },
      {
        href: "/promo-studio/new",
        label: "Promo Analyzer",
        permissions: [PLATFORM_PERMISSIONS.manageBrain],
        alsoActive: (pathname) => PROMO_ANALYZER_PATHS.some((path) => under(pathname, path)),
      },
      {
        href: "/promo-model",
        label: "Promo Model",
        permissions: [PLATFORM_PERMISSIONS.viewReporting],
        alsoActive: (pathname) => under(pathname, "/promo-studio/model"),
      },
      // Every organization's promo projects, read-only; Big Ideas inside it is Super Admin only.
      {
        href: "/promo-projects",
        label: "Promo projects",
        description: "Every organization's promo projects from idea to launch, read-only.",
        permissions: [PLATFORM_PERMISSIONS.viewOrgs],
        superAdminOnly: true,
      },
    ],
  },
  {
    href: "/intel/videos",
    label: "VidRipper",
    permissions: [PLATFORM_PERMISSIONS.manageBrain],
    alsoActive: (pathname) => pathname.startsWith("/intel"),
  },
  // Publications: the one registry of publishers, brands, publications, lists and gurus (AGENTS.md "One record per
  // real thing"). Every app links to it; admins edit it here. Same permission as the iSpy pages it came from.
  {
    id: "publications",
    label: "Publications",
    children: [
      { href: "/publications", label: "Publishers", description: "Every publisher: its organization, brands, publications, gurus, emails and promos.", permissions: [PLATFORM_PERMISSIONS.manageIspy] },
      { href: "/publications/brands", label: "Brands", description: "Brands (franchises) of publishers, with their publications.", permissions: [PLATFORM_PERMISSIONS.manageIspy] },
      { href: "/publications/publications", label: "Publications", description: "Every publication (pub code, front-end or back-end) with its Publication Setup details, emails and promos.", permissions: [PLATFORM_PERMISSIONS.manageIspy] },
      { href: "/publications/gurus", label: "Gurus", description: "Gurus, their bios, publications, emails and promos.", permissions: [PLATFORM_PERMISSIONS.manageIspy] },
      { href: "/publications/unlinked", label: "Unlinked promo fields", description: "Promo text that still needs a publisher, publication or guru.", permissions: [PLATFORM_PERMISSIONS.manageIspy] },
      { href: "/publications/manage", label: "Manage", description: "The full editor: groups, publishers, brands, publications, lists, inboxes and merging.", permissions: [PLATFORM_PERMISSIONS.manageIspy] },
    ],
  },
  // iSpy: the mail itself (Inbox: from publications, and affiliate lists), its lists, and the settings pages
  // (inboxes and routing, mail log, approvals, promos, copies, access, import, settings).
  {
    id: "ispy",
    label: "iSpy",
    children: [
      { href: "/ispy/inbox", label: "Inbox", description: "Every email iSpy received: from publications (internal and external) and from affiliate lists.", permissions: [PLATFORM_PERMISSIONS.manageIspy] },
      { href: "/ispy/lists", label: "Lists", description: "Every mailing list iSpy reads, with merging of duplicates.", permissions: [PLATFORM_PERMISSIONS.manageIspy] },
      { href: "/ispy", label: "Settings", description: "Inboxes and routing, mail log, new lists, reports, promos, copies, access, import and providers.", permissions: [PLATFORM_PERMISSIONS.manageIspy] },
    ],
  },
  { href: "/track-record", label: "Track Record", permissions: [PLATFORM_PERMISSIONS.viewOrgs] },
  // Reporting: Agora sales, publication list sizes ("Pub Size"), email send results ("Mailings") and, for reporting managers, the source sheets.
  {
    id: "reporting",
    label: "Reporting",
    children: [
      { href: "/reporting", label: "Sales", description: "Agora sales from the daily sales sheet.", permissions: [PLATFORM_PERMISSIONS.viewReporting] },
      { href: "/reporting/publications", label: "Pub Size", description: "Each publication's list size and its growth.", permissions: [PLATFORM_PERMISSIONS.viewReporting] },
      { href: "/reporting/mailings", label: "Mailings", description: "Agora's results for every email send.", permissions: [PLATFORM_PERMISSIONS.viewReporting] },
      { href: "/reporting/sources", label: "Sources", description: "Which sheets feed Reporting.", permissions: [PLATFORM_PERMISSIONS.manageReporting] },
    ],
  },
  // Admin Settings last (at the bottom of the menu), as Stephen asked.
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
        href: "/publication-types",
        label: "Publication types",
        description: "The types a publication can have (Front-end, Back-end, Pro…), how the Promo Model grades each, and their wiki order.",
        permissions: [PLATFORM_PERMISSIONS.manageIspy],
      },
      {
        href: "/chart-templates",
        label: "ChartBuilder templates",
        description: "The predefined ChartBuilder templates every organization gets. Edit their look, add new ones, hide or remove them.",
        permissions: [PLATFORM_PERMISSIONS.manageModules],
      },
      {
        href: "/ai-models",
        label: "AI Models",
        description: "Speed, cost and failures of every AI feature, which model each uses, and a test bench to try other models.",
        permissions: [PLATFORM_PERMISSIONS.manageModules],
      },
      {
        href: "/agents",
        label: "AI Agents MCP",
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
];

/**
 * The console sidebar's saved order (Console → Apps → Menu & icons → Admin console menu), platform
 * setting "admin_menu": top-level entries by key (a group's id or a link's href) and each group's
 * pages by href. Pages stay in their own group. Entries the saved order does not mention keep their
 * built-in place after the ones it does, so new pages appear without anyone saving again.
 */
export const ADMIN_MENU_SETTING_KEY = "admin_menu";
/** `labels`: renamed entries and pages, by key (a group's "group:<id>" or a page's href). */
export type AdminMenuLayout = {
  order: string[];
  children: Record<string, string[]>;
  labels?: Record<string, string>;
  /** Round icons in the console menu (Menu & icons → Admin console menu → Show icons). Off unless set. */
  showIcons?: boolean;
};

/** The app_cards id that holds a console menu item's icon: "admin-" plus its key in plain letters ("admin-group-reporting", "admin-reporting-publications"). */
export function adminIconId(key: string): string {
  return `admin-${key.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}`.slice(0, 64);
}

/** Every console menu entry and page that can have an icon, in built-in order. */
export function adminIconItems(entries: AdminNavEntry[] = ADMIN_NAV): { id: string; key: string; label: string; child: boolean }[] {
  return entries.flatMap((entry) => [
    { id: adminIconId(adminEntryKey(entry)), key: adminEntryKey(entry), label: entry.label, child: false },
    ...(isAdminNavGroup(entry) ? entry.children.map((child) => ({ id: adminIconId(child.href), key: child.href, label: child.label, child: true })) : []),
  ]);
}

export function adminEntryKey(entry: AdminNavEntry): string {
  return isAdminNavGroup(entry) ? `group:${entry.id}` : entry.href;
}

const KEY = /^[A-Za-z0-9:/_-]{1,120}$/;
const keyList = (value: unknown): string[] =>
  Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === "string" && KEY.test(item)))] : [];

export function parseAdminMenuLayout(value: unknown): AdminMenuLayout | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as { order?: unknown; children?: unknown };
  if (!Array.isArray(raw.order)) return null;
  const children: Record<string, string[]> = {};
  if (raw.children && typeof raw.children === "object" && !Array.isArray(raw.children)) {
    for (const [id, list] of Object.entries(raw.children as Record<string, unknown>)) if (KEY.test(id)) children[id] = keyList(list);
  }
  // iSpy was a single link before it became a group: keep its saved place and name.
  const renamed = (key: string) => (key === "/ispy" ? "group:ispy" : key);
  const labels: Record<string, string> = {};
  const rawLabels = (value as { labels?: unknown }).labels;
  if (rawLabels && typeof rawLabels === "object" && !Array.isArray(rawLabels)) {
    for (const [key, label] of Object.entries(rawLabels as Record<string, unknown>)) {
      const clean = typeof label === "string" ? label.replace(/\s+/g, " ").trim().slice(0, 40) : "";
      if (KEY.test(key) && clean) labels[renamed(key)] = clean;
    }
  }
  return {
    order: [...new Set(keyList(raw.order).map(renamed))],
    children,
    ...(Object.keys(labels).length ? { labels } : {}),
    ...((value as { showIcons?: unknown }).showIcons === true ? { showIcons: true } : {}),
  };
}

function bySaved<T>(items: readonly T[], saved: readonly string[] | undefined, key: (item: T) => string): T[] {
  if (!saved?.length) return [...items];
  const rank = new Map(saved.map((id, index) => [id, index]));
  const listed = items.filter((item) => rank.has(key(item))).sort((a, b) => rank.get(key(a))! - rank.get(key(b))!);
  return [...listed, ...items.filter((item) => !rank.has(key(item)))];
}

/** ADMIN_NAV in the saved order (or as built when null). */
export function applyAdminMenuLayout(layout: AdminMenuLayout | null, entries: AdminNavEntry[] = ADMIN_NAV): AdminNavEntry[] {
  if (!layout) return entries;
  const label = (key: string, fallback: string) => layout.labels?.[key] ?? fallback;
  return bySaved(entries, layout.order, adminEntryKey).map((entry) =>
    isAdminNavGroup(entry)
      ? {
          ...entry,
          label: label(adminEntryKey(entry), entry.label),
          children: bySaved(entry.children, layout.children[entry.id], (child) => child.href).map((child) => ({ ...child, label: label(child.href, child.label) })),
        }
      : { ...entry, label: label(entry.href, entry.label) },
  );
}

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
  if (link.notActive?.(pathname)) return false;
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

/** Console pages that moved: old path → new path (query kept by the caller). */
export const MOVED_ADMIN_PATHS: Record<string, string> = {
  "/ispy/publications": "/publications",
  "/ispy/gurus": "/publications/gurus",
};

/** Where an old console link goes now (with its query string), or null when it did not move. */
export function movedAdminPath(pathname: string, search = ""): string | null {
  const to = MOVED_ADMIN_PATHS[pathname.replace(/\/+$/, "")];
  if (!to) return null;
  const qs = search.replace(/^\?/, "");
  return qs ? `${to}?${qs}` : to;
}
