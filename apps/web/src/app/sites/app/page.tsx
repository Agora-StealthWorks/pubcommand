import { buildSiteUrl } from "@pubcommand/core";
import { loadOwnProfile, rawPrisma, tenantDb } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { AppHostBar } from "@/components/app-host-frame";
import { Avatar, avatarSrc } from "@/components/avatar";
import { latestChangelog } from "@/features/changelog/load";
import { loadUserMenu } from "@/features/navigation/load-user-menu";
import { appHostLink } from "@/features/navigation/user-menu";
import { readSession, readStaff, rootDomain, staffReady } from "@/lib/auth";
import { currentRequest } from "@/lib/request";

export const dynamic = "force-dynamic";

/** Brands shown on an organization's card (its logos and names). */
const CARD_BRANDS = 4;

/**
 * app.<root>/: the signed-in home. A greeting, your organizations as cards (primary first),
 * the platform console for staff, What's new and quick links.
 *
 * Right after login (no ?home=1), someone in exactly one organization who is not staff goes
 * straight to that organization, as before. The PubCommand logo in every sidebar links here
 * with ?home=1, so this page always shows from there.
 */
export default async function AppHomePage({ searchParams }: { searchParams: Promise<{ home?: string }> }) {
  const query = await searchParams;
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

  if (memberships.length === 1 && !staff && !query.home) {
    redirect(buildSiteUrl({ ...hosts, site: { kind: "org", slug: memberships[0]!.organization.slug }, pathname: "/" }));
  }

  const [userMenu, news, cards] = await Promise.all([
    loadUserMenu(auth.user),
    latestChangelog(5).catch(() => []),
    Promise.all(
      memberships.map(async (membership) => {
        const db = tenantDb(membership.organizationId);
        const [brands, logos] = await Promise.all([
          db.brand.findMany({
            where: membership.brandId ? { id: membership.brandId } : {},
            select: { id: true, name: true },
            orderBy: { name: "asc" },
            take: CARD_BRANDS + 1,
          }),
          db.pubBrandBranding.findMany({
            where: { OR: [{ logoMime: { not: null } }, { logoOnDarkMime: { not: null } }] },
            select: { brandId: true, updatedAt: true, logoMime: true, primaryColor: true },
          }),
        ]);
        const logoFor = new Map(logos.map((row) => [row.brandId, row]));
        const org = membership.organization;
        return {
          id: org.id,
          name: org.name,
          role: membership.role.name,
          suspended: Boolean(org.suspendedAt),
          href: buildSiteUrl({ ...hosts, site: { kind: "org", slug: org.slug }, pathname: "/" }),
          moreBrands: brands.length > CARD_BRANDS,
          brands: brands.slice(0, CARD_BRANDS).map((brand) => {
            const logo = logoFor.get(brand.id);
            return {
              id: brand.id,
              name: brand.name,
              logo: logo
                ? {
                    src: buildSiteUrl({ ...hosts, site: { kind: "org", slug: org.slug }, pathname: `/brand-logo/${brand.id}`, search: `?v=${logo.updatedAt.getTime()}` }),
                    background: logo.logoMime ? null : /^#[0-9a-f]{6}$/i.test(logo.primaryColor ?? "") ? logo.primaryColor! : "#1f2a44",
                  }
                : null,
            };
          }),
        };
      }),
    ),
  ]);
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
    <>
      <AppHostBar userMenu={userMenu} />
      <main data-surface="app" className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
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
            Your organizations
          </h2>
          {organizations.length === 0 ? (
            <p className="mt-3 rounded-xl border border-line bg-white px-4 py-6 text-sm text-muted">You do not have access to any organization yet. Ask your admin for an invite.</p>
          ) : (
            <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {organizations.map((org) => (
                <li key={org.id} className="flex min-w-0 flex-col rounded-xl border border-line bg-white p-4">
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words font-semibold">{org.name}</p>
                      <p className="text-sm text-muted">
                        {org.role}
                        {org.id === primaryId ? " · Primary" : ""}
                        {org.suspended ? " · Suspended" : ""}
                      </p>
                    </div>
                  </div>
                  {org.brands.length > 0 ? (
                    <ul className="mt-3 flex flex-wrap gap-2" aria-label={`${org.name} brands`}>
                      {org.brands.map((brand) => (
                        <li key={brand.id} className="min-w-0">
                          {brand.logo ? (
                            <span
                              className="flex h-10 w-24 items-center justify-center rounded-md border border-line px-1.5"
                              style={brand.logo.background ? { background: brand.logo.background } : undefined}
                              title={brand.name}
                            >
                              <img src={brand.logo.src} alt={brand.name} className="max-h-8 w-full object-contain" loading="lazy" />
                            </span>
                          ) : (
                            <span className="inline-flex h-10 max-w-[12rem] items-center truncate rounded-md border border-line bg-canvas px-2 text-xs font-medium">{brand.name}</span>
                          )}
                        </li>
                      ))}
                      {org.moreBrands ? <li className="inline-flex h-10 items-center text-xs text-muted">and more</li> : null}
                    </ul>
                  ) : null}
                  <a href={org.href} className="mt-4 inline-flex min-h-11 items-center justify-center rounded-md border border-line px-4 text-sm font-semibold text-accent hover:bg-canvas sm:mt-auto sm:self-start">
                    Open<span className="sr-only"> {org.name}</span>
                    <span aria-hidden className="ml-1">
                      →
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>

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
      </main>
    </>
  );
}

function formatDay(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}
