import { notFound } from "next/navigation";
import { readStaff, rootDomain } from "@/lib/auth";
import { getOrgContext } from "@/lib/org";
import { currentRequest } from "@/lib/request";
import { TabLink } from "@/components/tab-link";
import { buildSiteUrl, can } from "@pubcommand/core";
import { canManagePublications } from "@/features/pubsetup/module";
import { calendarSettingsContext } from "@/features/promo-projects/settings-context";
import { canCalendarSetup } from "@/features/promo-projects/calendar-access";

const PUBLICATIONS_TAB = { href: "/settings/publication-setup", label: "Publications" };
const CALENDAR_TAB = { href: "/settings/calendar", label: "Calendar" };
const TABS = [
  { href: "/settings", label: "General" },
  { href: "/settings/users", label: "Users" },
  { href: "/settings/roles", label: "Roles & access" },
  { href: "/settings/brands", label: "Brands" },
  { href: "/settings/modules", label: "Apps" },
  { href: "/settings/domains", label: "Domains" },
  { href: "/settings/email", label: "Email" },
  { href: "/settings/audit", label: "Activity" },
];

export default async function SettingsLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const ctx = await getOrgContext(slug);
  if (ctx.kind !== "ok") notFound();
  const request = await currentRequest();
  const staff = await readStaff(ctx.auth.user.id);
  const consoleHref = staff
    ? buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "admin" }, pathname: "/" })
    : null;
  const scope = ctx.scope;
  const canSettings = can(ctx.subject, "settings.manage", scope);
  const canPublications = ctx.subject.entitledModuleIds.includes("pubsetup") && canManagePublications(ctx.subject, scope);
  // Calendar settings (stages, copy platform email): the same rule as the page and its actions.
  // Calendar writers and readers also see it for the Calendar setup tabs (the old Calendar Setup tab's access).
  const canCalendar = Boolean(await calendarSettingsContext(slug)) || (Boolean(ctx.brand) && canCalendarSetup(ctx.subject, scope));
  // Publications sits right after Brands, Calendar after Apps. People who can only manage publications (or the
  // Calendar settings) see just that tab.
  const tabs = [
    ...(canSettings ? TABS.slice(0, 4) : []),
    ...(canPublications ? [PUBLICATIONS_TAB] : []),
    ...(canSettings ? TABS.slice(4, 5) : []),
    ...(canCalendar ? [CALENDAR_TAB] : []),
    ...(canSettings ? TABS.slice(5) : []),
  ];
  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3 border-b border-line">
        <nav className="-mb-px flex flex-wrap gap-1" aria-label="Settings">
          {tabs.map((tab) => (
            <TabLink
              key={tab.href}
              href={tab.href}
              exact={tab.href === "/settings"}
              className="inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium"
              activeClassName="border-accent text-accent" inactiveClassName="border-transparent text-muted hover:text-ink"
            >
              {tab.label}
            </TabLink>
          ))}
        </nav>
        {consoleHref ? (
          <a href={consoleHref} className="mb-2 text-sm font-medium text-muted hover:text-ink">
            Platform console ↗
          </a>
        ) : null}
      </div>
      {children}
    </div>
  );
}
