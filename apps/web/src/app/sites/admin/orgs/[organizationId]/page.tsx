import { buildSiteUrl, PLATFORM_PERMISSIONS, appAccessSummary, defaultMemberRoleId, isAgentEmail, organizationPurgeDate, hasFullPlatformAccess, platformCan } from "@pubcommand/core";
import { loadEntitlementState, platformTx, rawPrisma, tenantDb } from "@pubcommand/db";
import { moduleRegistry } from "@pubcommand/modules";
import { OrgAppsSection, OrgBrandingSection, OrgDangerZone, OrgDomainsSection, type OrgAppRow, type OrgBrandBrandingRow } from "@/components/platform-admin";
import { appCatalog } from "@/lib/apps";
import { notFound } from "next/navigation";
import { OrgBrandingForm } from "@/components/org-branding-form";
import { orgBrandingSummary } from "@/features/org-branding/server";
import { OrganizationDetail, type OrganizationMemberRow } from "@/components/organizations-console";
import { Denied, Flash } from "@/components/ui";
import { readSession, readStaff, rootDomain, staffReady } from "@/lib/auth";
import { currentRequest } from "@/lib/request";
import { consoleOrgLogos } from "@/features/orgs/org-logo";
import { loadOrganizationPublisherLink } from "@/features/publications/link";
import { OrgPublisherSection } from "@/features/publications/org-section";
import {
  addOrganizationMember,
  addSelfAsOrganizationAdmin,
  changeOrganizationMemberRole,
  changeOrganizationPlan,
  removeOrganizationMember,
  deleteOrganization,
  purgeOrganizationNow,
  removeCustomDomain,
  restoreDeletedOrganization,
  saveOrgBrandBranding,
  saveOrganizationBrandingConsole,
  setOrgAppAccess,
  startImpersonation,
  suspendOrganization,
} from "@/server/platform-actions";

const ORGANIZATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function OrganizationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const { organizationId } = await params;
  const query = await searchParams;
  if (!ORGANIZATION_ID.test(organizationId)) notFound();
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewOrgs)) return <Denied title="Platform staff only" />;
  const organization = await rawPrisma().organization.findUnique({
    where: { id: organizationId },
    include: {
      plan: true,
      memberships: { include: { user: true, role: true }, orderBy: { createdAt: "asc" } },
      _count: { select: { brands: true, workspaces: true } },
    },
  });
  if (!organization) notFound();
  const [plans, roles] = await Promise.all([
    rawPrisma().plan.findMany({
      where: { OR: [{ archivedAt: null }, { id: organization.planId }] },
      orderBy: { seatLimit: "asc" },
      select: { id: true, name: true },
    }),
    rawPrisma().role.findMany({
      where: { organizationId },
      orderBy: { name: "asc" },
      select: { id: true, name: true, slug: true },
    }),
  ]);
  const [state, domains, brandRows, brandingRows, orgBranding] = await Promise.all([
    loadEntitlementState(organization.id),
    platformTx((tx) => tx.customDomain.findMany({ where: { organizationId: organization.id }, orderBy: { hostname: "asc" } })),
    tenantDb(organization.id).brand.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    tenantDb(organization.id).pubBrandBranding.findMany({ select: { brandId: true, updatedAt: true, logoMime: true, logoOnDarkMime: true, primaryColor: true } }),
    orgBrandingSummary(organization.id),
  ]);
  const publisherLink = await loadOrganizationPublisherLink(organization.id);
  const orgLogoSrc = (slot: "light" | "dark") => `/orgs/${organization.id}/org-logo/${slot}?v=${orgBranding?.version ?? 0}`;
  const brandingFor = new Map(brandingRows.map((row) => [row.brandId, row]));
  const brandLogo = (brandId: string, slot: "light" | "dark", version: Date) => `/orgs/${organization.id}/brand-logo/${brandId}/${slot}?v=${version.getTime()}`;
  const branding: OrgBrandBrandingRow[] = brandRows.map((brand) => {
    const look = brandingFor.get(brand.id);
    return {
      id: brand.id,
      name: brand.name,
      logoLight: look?.logoMime ? brandLogo(brand.id, "light", look.updatedAt) : null,
      logoDark: look?.logoOnDarkMime ? brandLogo(brand.id, "dark", look.updatedAt) : null,
      primaryColor: look?.primaryColor && /^#[0-9a-f]{6}$/i.test(look.primaryColor) ? look.primaryColor : null,
    };
  });
  const cards = new Map(appCatalog().map((card) => [card.moduleId, card]));
  const ordered = [
    ...appCatalog().map((card) => card.moduleId),
    ...moduleRegistry.all().map((manifest) => manifest.id).filter((id) => !cards.has(id)),
  ];
  const apps: OrgAppRow[] = ordered.flatMap((moduleId) => {
    const manifest = moduleRegistry.getById(moduleId);
    if (!manifest || !state) return [];
    const summary = appAccessSummary(moduleId, state);
    return [{
      moduleId,
      name: cards.get(moduleId)?.name ?? manifest.name,
      description: cards.get(moduleId)?.description ?? manifest.description,
      ...summary,
      orgSwitchedOff: state.toggles[moduleId] === false,
    }];
  });
  const canDelete = platformCan(staff.role, PLATFORM_PERMISSIONS.deleteData);
  // New members default to the read-only User role (first in the add-member list).
  const defaultRoleId = defaultMemberRoleId(roles);
  const seatsUsed = organization.memberships.filter((member) => (member.status === "ACTIVE" || member.status === "INVITED") && !isAgentEmail(member.user.email)).length;
  const self = auth.user
    ? organization.memberships.find((member) => member.userId === auth.user?.id && member.status === "ACTIVE")
    : undefined;
  const request = await currentRequest();
  const workspace = {
    href: buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "org", slug: organization.slug }, pathname: "/" }),
    // Same rule as getOrgContext: members get in; the super admin may open any organization.
    access: self ? ("member" as const) : hasFullPlatformAccess(staff.role) && staffReady(staff, auth.session) && !organization.suspendedAt ? ("super_admin" as const) : ("none" as const),
  };
  const members: OrganizationMemberRow[] = organization.memberships.map((member) => ({
    id: member.id,
    email: member.user.email,
    roleId: member.roleId,
    roleName: member.role.name,
    status: member.status,
  }));
  return (
    <div>
      <Flash error={query.error} notice={query.notice} />
      {organization.deletedAt ? (
        <p className="mb-4 rounded-md border border-[#fecdca] bg-[#fef3f2] px-3 py-2 text-sm font-semibold text-[#b42318]">
          Deleted. Members cannot open it and its sites are offline. Restore it below before{" "}
          {organizationPurgeDate(organization.deletedAt).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })}.
        </p>
      ) : null}
      <OrganizationDetail
        organization={{
          id: organization.id,
          name: organization.name,
          slug: organization.slug,
          planId: organization.planId,
          planName: organization.plan.name,
          seatsUsed,
          seatLimit: organization.seatLimit,
          brands: organization._count.brands,
          workspaces: organization._count.workspaces,
          suspended: Boolean(organization.suspendedAt),
          deleted: Boolean(organization.deletedAt),
          logo: (await consoleOrgLogos([organization.id])).get(organization.id) ?? null,
        }}
        plans={plans}
        roles={[...roles].sort((a, b) => Number(b.id === defaultRoleId) - Number(a.id === defaultRoleId)).map((role) => ({ id: role.id, name: role.name }))}
        members={members}
        rootDomain={rootDomain()}
        workspace={workspace}
        selfIsAdmin={Boolean(self && (self.role.slug === "admin" || self.role.slug === "owner"))}
        canManage={platformCan(staff.role, PLATFORM_PERMISSIONS.manageOrgs)}
        canPlan={platformCan(staff.role, PLATFORM_PERMISSIONS.managePlans)}
        canSuspend={platformCan(staff.role, PLATFORM_PERMISSIONS.suspendOrgs)}
        canImpersonate={platformCan(staff.role, PLATFORM_PERMISSIONS.impersonate)}
        actions={{
          addMember: addOrganizationMember,
          removeMember: removeOrganizationMember,
          changeRole: changeOrganizationMemberRole,
          addSelf: addSelfAsOrganizationAdmin,
          changePlan: changeOrganizationPlan,
          suspend: suspendOrganization,
          impersonate: startImpersonation,
        }}
      >
        <OrgAppsSection
          organizationId={organization.id}
          apps={apps}
          canEdit={platformCan(staff.role, PLATFORM_PERMISSIONS.manageModules)}
          action={setOrgAppAccess}
        />
        <OrgPublisherSection
          organizationId={organization.id}
          organizationName={organization.name}
          data={publisherLink}
          canEdit={platformCan(staff.role, PLATFORM_PERMISSIONS.manageIspy) && platformCan(staff.role, PLATFORM_PERMISSIONS.manageOrgs) && !organization.deletedAt}
        />
        <section id="org-logo" className="rounded-lg border border-line bg-white p-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Organization logo</h2>
          <p className="mb-3 mt-1 text-sm text-muted">
            {organization.name}&apos;s own logo, separate from its brands&apos; logos below. It shows on the Home page cards and on the organization&apos;s sign-in page.
            Organization admins can change it in Settings → General.
          </p>
          <OrgBrandingForm
            action={saveOrganizationBrandingConsole}
            hidden={{ organizationId: organization.id }}
            name={organization.name}
            logoLight={orgBranding?.hasLight ? orgLogoSrc("light") : null}
            logoDark={orgBranding?.hasDark ? orgLogoSrc("dark") : null}
            primaryColor={orgBranding?.primaryColor ?? null}
            canEdit={platformCan(staff.role, PLATFORM_PERMISSIONS.manageOrgs) && !organization.deletedAt}
          />
        </section>
        <OrgBrandingSection
          organizationId={organization.id}
          brands={branding}
          canEdit={platformCan(staff.role, PLATFORM_PERMISSIONS.manageOrgs) && !organization.deletedAt}
          action={saveOrgBrandBranding}
        />
        <OrgDomainsSection
          domains={domains.map((domain) => ({
            id: domain.id,
            hostname: domain.hostname,
            status: domain.status,
            provider: domain.provider,
            targetPath: domain.targetPath,
            redirectToHost: domain.redirectToHost,
          }))}
          canRemove={canDelete}
          action={removeCustomDomain}
        />
        <OrgDangerZone
          organization={{ id: organization.id, name: organization.name, slug: organization.slug }}
          deletedAt={organization.deletedAt}
          purgeOn={organization.deletedAt ? organizationPurgeDate(organization.deletedAt) : null}
          canDelete={canDelete}
          actions={{ remove: deleteOrganization, restore: restoreDeletedOrganization, purge: purgeOrganizationNow }}
        />
      </OrganizationDetail>
    </div>
  );
}
