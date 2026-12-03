import { buildSiteUrl, hasFullPlatformAccess } from "@pubcommand/core";
import { loadOwnProfile, rawPrisma, tenantDb } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { AppHostShell } from "@/components/app-host-frame";
import { Avatar, avatarSrc } from "@/components/avatar";
import { latestChangelog } from "@/features/changelog/load";
import { orgBrandingSummary } from "@/features/org-branding/server";
import { loadUserMenu } from "@/features/navigation/load-user-menu";
import { appHostLink } from "@/features/navigation/user-menu";
import { readSession, readStaff, rootDomain, staffReady } from "@/lib/auth";
import { currentRequest } from "@/lib/request";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";

export const dynamic = "force-dynamic";

/** Brands shown on an organization's card (its logos and names). */
const CARD_BRANDS = 4;

/**
 * app.<root>/: the signed-in home. A greeting, your organizations as cards (primary first),
 * the platform console for staff, What's new and quick links.
 *
 * Super admins see every organization (they can open any of them without being a member); everyone
 * else sees the ones they belong to. Each card shows the organization's logo (its own branding in Settings → General,
 * else its first branded brand's). The cards look the same everywhere else: a black line under the logo and the
 * platform's blue Open button, whatever the organization's brand color. The brand color only fills the logo area
 * when there is no logo for a light background.
 *
 * Someone who is not platform staff and is in exactly one organization never sees this page: it
 * always sends them straight into that organization. Platform staff get the console's sidebar here;
 * people with several organizations get no sidebar until they open one (components/app-host-frame.tsx).
 */
export default async function AppHomePage() {
  const auth = await readSession();
  const request = await currentRequest();
  const hosts = { rootDomain: rootDomain(), requestHost: request.host };
  if (!auth.user) {
    redirect(buildSiteUrl({ ...hosts, site: { kind: "marketing" }, pathname: "/login" }));
  }
  const [staff, memberships, profile] = await Promise.all([
    readStaff(auth.user.id),
    rawPrisma().membership.findMany({
      where: { userId: auth.user.id, status: "ACTIVE", organization: { deletedAt: null } },
      include: { organization: { select: { id: true, name: true, slug: true, suspendedAt: true } }, role: { select: { name: true } } },
      orderBy: { organization: { name: "asc" } },
    }),
    loadOwnProfile(auth.user.id),
  ]);

  // Not platform staff and in exactly one organization: this page has nothing for them, go straight in.
  if (memberships.length === 1 && !staff) {
    redirect(buildSiteUrl({ ...hosts, site: { kind: "org", slug: memberships[0]!.organization.slug }, pathname: "/" }));
  }

  // Super admins open every organization without being a member (lib/org.ts), so they see all of them here.
  const superAdmin = Boolean(staff && hasFullPlatformAccess(staff.role) && staffReady(staff, auth.session));
  const roleByOrg = new Map(memberships.map((membership) => [membership.organization.id, { role: membership.role.name, brandId: membership.brandId }]));
  const orgs = superAdmin
    ? await rawPrisma().organization.findMany({
        // Every organization, the console's own workspace included.
        where: { deletedAt: null },
        select: { id: true, name: true, slug: true, suspendedAt: true },
        orderBy: { name: "asc" },
        take: 500,
      })
    : memberships.map((membership) => membership.organization);

  const [userMenu, news, cards] = await Promise.all([
    loadUserMenu(auth.user),
    latestChangelog(5).catch(() => []),
    Promise.all(
      orgs.map(async (org) => {
        const mine = roleByOrg.get(org.id);
        const db = tenantDb(org.id);
        const [brands, branding, own] = await Promise.all([
          db.brand.findMany({
            where: mine?.brandId ? { id: mine.brandId } : {},
            select: { id: true, name: true },
            orderBy: { name: "asc" },
            take: CARD_BRANDS + 1,
          }),
          db.pubBrandBranding.findMany({
            select: { brandId: true, updatedAt: true, logoMime: true, logoOnDarkMime: true, primaryColor: true },
          }),
          orgBrandingSummary(org.id),
        ]);
        const brandingFor = new Map(branding.map((row) => [row.brandId, row]));
        // Served from this host (sites/app/org-logo), never the organization's own host.
        const logoUrl = (brandId: string, version: Date) =>
          buildSiteUrl({ ...hosts, site: { kind: "app" }, pathname: `/org-logo/${org.id}/${brandId}`, search: `?v=${version.getTime()}` });
        // The organization's look: its own branding (Settings → General → Organization logo) first;
        // without one, the first of its brands (in name order) that has a logo or a color.
        const lead = brands.map((brand) => ({ brand, look: brandingFor.get(brand.id) })).find((entry) => entry.look && (entry.look.logoMime || entry.look.logoOnDarkMime || entry.look.primaryColor));
        const brandColor = lead?.look?.primaryColor && /^#[0-9a-f]{6}$/i.test(lead.look.primaryColor) ? lead.look.primaryColor : null;
        const color = own?.primaryColor ?? brandColor;
        const brandLogo = lead?.look && (lead.look.logoMime || lead.look.logoOnDarkMime) ? { src: logoUrl(lead.brand.id, lead.look.updatedAt), alt: `${lead.brand.name} logo`, onColor: !lead.look.logoMime } : null;
        const ownLogo =
          own && (own.hasLight || own.hasDark)
            ? { src: buildSiteUrl({ ...hosts, site: { kind: "app" }, pathname: `/org-logo/${org.id}`, search: `?v=${own.version}` }), alt: `${org.name} logo`, onColor: !own.hasLight }
            : null;
        return {
          id: org.id,
          name: org.name,
          role: mine?.role ?? "Super admin access",
          suspended: Boolean(org.suspendedAt),
          href: buildSiteUrl({ ...hosts, site: { kind: "org", slug: org.slug }, pathname: "/" }),
          color,
          logo: ownLogo ?? brandLogo,
          moreBrands: brands.length > CARD_BRANDS,
          brands: brands.slice(0, CARD_BRANDS).map((brand) => ({ id: brand.id, name: brand.name })),
        };
      }),
    ),
  ]);
  // The platform's numbers (the console's old Overview), for PubCommand staff only: never for
  // organization members or organization admins.
  const stats = staff
    ? await Promise.all([
        rawPrisma().organization.count({ where: { deletedAt: null, NOT: { slug: CONSOLE_ORG_SLUG } } }),
        rawPrisma().platformStaff.count({ where: { disabledAt: null } }),
        rawPrisma().platformAuditLog.count(),
      ]).then(([orgCount, staffCount, auditCount]) => [
        { label: "Organizations", value: orgCount, href: buildSiteUrl({ ...hosts, site: { kind: "admin" }, pathname: "/orgs" }) },
        { label: "Active staff", value: staffCount, href: buildSiteUrl({ ...hosts, site: { kind: "admin" }, pathname: "/users", search: "?staff=1" }) },
        { label: "Platform audit events", value: auditCount, href: buildSiteUrl({ ...hosts, site: { kind: "admin" }, pathname: "/usage/audit" }) },
      ])
    : null;
  const primaryId = profile?.primaryOrganizationId ?? null;
  const organizations = [...cards].sort((a, b) => Number(b.id === primaryId) - Number(a.id === primaryId));
  const consoleReady = staff ? staffReady(staff, auth.session) : false;
  const consoleHref = staff ? buildSiteUrl({ ...hosts, site: { kind: "admin" }, pathname: consoleReady ? "/" : "/2fa" }) : null;
  const name = profile?.name ?? null;
  const firstName = name?.split(/\s+/)[0] ?? null;
  const quickLinks = [
    { label: "Support", description: "How-tos and answers", href: appHostLink(hosts, "/support"), icon: "❓" },
    { label: "Downloads", description: "The PubCommand Extension and more", href: appHostLink(hosts, "/downloads"), icon: "⬇️" },
    { label: "Your settings", description: "Picture, profile and password", href: appHostLink(hosts, "/account"), icon: "⚙️" },
  ];

  return (
    <AppHostShell userMenu={userMenu}>
      <div data-surface="app" className="mx-auto w-full max-w-5xl">
        <div className="flex flex-wrap items-center gap-4">
          <Avatar src={avatarSrc(auth.user.id, profile?.avatarVersion)} name={name} email={auth.user.email} size="lg" />
          <div className="min-w-0 flex-1">
            <h1 className="break-words text-2xl font-semibold sm:text-3xl">{firstName ? `Hello, ${firstName}` : "Welcome back"}</h1>
            <p className="pc-break text-sm text-muted">
              {profile?.position ? `${profile.position} · ` : ""}
              {auth.user.email}
            </p>
          </div>
          {consoleHref ? (
            <a href={consoleHref} className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-accent px-4 text-sm font-semibold text-white sm:w-auto">
              {consoleReady ? "Open platform console" : "Finish staff two-factor setup"}
            </a>
          ) : null}
        </div>

        <section className="mt-8" aria-labelledby="orgs-heading">
          <h2 id="orgs-heading" className="text-sm font-semibold uppercase tracking-wide text-muted">
            {superAdmin ? "All organizations" : "Your organizations"}
          </h2>
          {organizations.length === 0 ? (
            <p className="mt-3 rounded-xl border border-line bg-white px-4 py-6 text-sm text-muted">You do not have access to any organization yet. Ask your admin for an invite.</p>
          ) : (
            <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {organizations.map((org) => (
                <li key={org.id} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-white">
                  {/* The organization's logo; the same black line under every logo. */}
                  <div
                    className="flex h-24 items-center justify-center border-b-4 border-black px-4"
                    style={{ background: org.logo && !org.logo.onColor ? "#ffffff" : org.color ?? "#1f2a44" }}
                  >
                    {org.logo ? (
                      <img src={org.logo.src} alt={org.logo.alt} className="max-h-16 max-w-full object-contain" loading="lazy" />
                    ) : (
                      <span className="truncate text-2xl font-semibold text-white">{org.name}</span>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col p-4">
                    <p className="break-words font-semibold">{org.name}</p>
                    <p className="text-sm text-muted">
                      {org.role}
                      {org.id === primaryId ? " · Primary" : ""}
                      {org.suspended ? " · Suspended" : ""}
                    </p>
                    {org.brands.length > 0 ? (
                      <p className="mt-2 text-xs text-muted">
                        {org.brands.map((brand) => brand.name).join(" · ")}
                        {org.moreBrands ? " · and more" : ""}
                      </p>
                    ) : null}
                    <a
                      href={org.href}
                      className="mt-4 inline-flex min-h-11 items-center justify-center rounded-md bg-accent px-4 text-sm font-semibold text-white sm:mt-auto sm:self-start"
                    >
                      Open<span className="sr-only"> {org.name}</span>
                      <span aria-hidden className="ml-1">
                        →
                      </span>
                    </a>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {stats ? (
          <section className="mt-8" aria-labelledby="platform-heading">
            <h2 id="platform-heading" className="text-sm font-semibold uppercase tracking-wide text-muted">
              Platform (staff only)
            </h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {stats.map((stat) => (
                <a key={stat.label} href={stat.href} className="block rounded-xl border border-line bg-white p-4 hover:border-accent">
                  <span className="block text-xs font-semibold uppercase text-muted">{stat.label}</span>
                  <span className="mt-2 block text-3xl font-semibold">{stat.value.toLocaleString("en-US")}</span>
                </a>
              ))}
            </div>
          </section>
        ) : null}

        <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <section aria-labelledby="news-heading" className="min-w-0">
            <h2 id="news-heading" className="text-sm font-semibold uppercase tracking-wide text-muted">
              What&apos;s new
            </h2>
            <a href="/whats-new" className="mt-1 inline-block text-sm font-semibold text-accent">See everything new</a>
            {news.length === 0 ? (
              <p className="mt-3 rounded-xl border border-line bg-white px-4 py-4 text-sm text-muted">No updates yet.</p>
            ) : (
              <ul className="mt-3 divide-y divide-line overflow-hidden rounded-xl border border-line bg-white">
                {news.map((entry) => (
                  <li key={entry.slug} className="px-4 py-3">
                    <p className="text-xs text-muted">
                      <time dateTime={entry.date}>{formatDay(entry.date)}</time>
                      {entry.apps.length > 0 ? ` · ${entry.apps.join(", ")}` : ""}
                    </p>
                    <a href={`/whats-new#${entry.slug}`} className="break-words font-semibold hover:text-accent">
                      {entry.title}
                    </a>
                    {entry.summary ? <p className="mt-0.5 text-sm text-muted">{entry.summary}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-labelledby="links-heading" className="min-w-0">
            <h2 id="links-heading" className="text-sm font-semibold uppercase tracking-wide text-muted">
              Quick links
            </h2>
            <ul className="mt-3 space-y-2">
              {quickLinks.map((link) => (
                <li key={link.label}>
                  <a href={link.href} className="flex min-h-14 items-center gap-3 rounded-xl border border-line bg-white px-4 py-2 hover:bg-canvas">
                    <span aria-hidden className="w-6 text-center text-lg">
                      {link.icon}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{link.label}</span>
                      <span className="block text-xs text-muted">{link.description}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </AppHostShell>
  );
}

function formatDay(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}
