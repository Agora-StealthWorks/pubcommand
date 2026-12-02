import Link from "next/link";

/** Settings → Roles & access. */
export const ORG_ROLES_TABS = [
  { id: "roles", href: "/settings/roles", label: "Roles" },
  { id: "groups", href: "/settings/roles/groups", label: "Groups" },
] as const;

/** Admin console → Roles. */
export const CONSOLE_ROLES_TABS = [
  { id: "roles", href: "/roles", label: "Roles" },
  { id: "groups", href: "/roles?tab=groups", label: "Groups" },
] as const;

/** Admin console → AI Agents. */
export const CONSOLE_AGENTS_TABS = [
  { id: "agents", href: "/agents", label: "Agents" },
  { id: "permissions", href: "/agents/permissions", label: "Permissions" },
] as const;

/** Small tab row inside a page (e.g. Roles | Groups). */
export function SubTabs({ tabs, active }: { tabs: readonly { href: string; label: string; id: string }[]; active: string }) {
  return (
    <nav className="mb-4 flex flex-wrap gap-1 border-b border-line" aria-label="Sections">
      {tabs.map((tab) => (
        <Link
          key={tab.id}
          href={tab.href}
          aria-current={tab.id === active ? "page" : undefined}
          className={`-mb-px inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium ${
            tab.id === active ? "border-accent text-accent" : "border-transparent text-muted hover:text-ink"
          }`}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
