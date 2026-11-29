import { buildSiteUrl, can, PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { loadAccessSubject, organizationsWithModule, rawPrisma, tenantDb } from "@pubcommand/db";
import { moduleRegistry } from "@pubcommand/modules";
import { rootDomain } from "@/lib/auth";
import { CONSOLE_ORG_NAME, CONSOLE_ORG_SLUG, ensureConsoleOrganization } from "@/lib/console-workspace";

/**
 * Where the PubCommand extension can work for a person: every organization
 * they are an active member of (people often belong to several), each brand
 * there, and which extension features they may use in it. Platform staff who
 * manage the Brain also get the admin console's workspace (its VidRipper).
 *
 * Features are listed by id so the extension can grow: today `vidripper`
 * (capture a promo video; needs VidRipper turned on with vidripper.write, or iSpy with intel.write).
 */

export const EXTENSION_FEATURES = ["vidripper"] as const;
export type ExtensionFeature = (typeof EXTENSION_FEATURES)[number];

export type ExtensionWorkspace = {
  organizationId: string;
  organizationName: string;
  slug: string;
  console: boolean;
  brands: { id: string; name: string; features: ExtensionFeature[] }[];
};

async function consoleWorkspace(userId: string): Promise<ExtensionWorkspace | null> {
  const staff = await rawPrisma().platformStaff.findUnique({ where: { userId } });
  if (!staff || staff.disabledAt || !platformCan(staff.role, PLATFORM_PERMISSIONS.manageBrain)) return null;
  const organizationId = await ensureConsoleOrganization();
  const brands = await tenantDb(organizationId).brand.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
  return { organizationId, organizationName: `${CONSOLE_ORG_NAME} (VidRipper)`, slug: CONSOLE_ORG_SLUG, console: true, brands: brands.map((brand) => ({ ...brand, features: ["vidripper"] })) };
}

/** Every workspace this person can use the extension in, with at least one feature. */
export async function extensionWorkspaces(userId: string): Promise<ExtensionWorkspace[]> {
  const memberships = await rawPrisma().membership.findMany({
    where: { userId, status: "ACTIVE", organization: { deletedAt: null, suspendedAt: null, NOT: { slug: CONSOLE_ORG_SLUG } } },
    select: { organization: { select: { id: true, name: true, slug: true } } },
    orderBy: { organization: { name: "asc" } },
  });
  const ids = memberships.map((membership) => membership.organization.id);
  const [withIntel, withVidRipper] = await Promise.all([organizationsWithModule(ids, "intel"), organizationsWithModule(ids, "vidripper")]);
  const out: ExtensionWorkspace[] = [];
  for (const { organization } of memberships) {
    if (!withIntel.has(organization.id) && !withVidRipper.has(organization.id)) continue;
    const subject = await loadAccessSubject(organization.id, userId, moduleRegistry.permissionModules());
    if (!subject) continue;
    const brands = await tenantDb(organization.id).brand.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
    const usable = brands
      .map((brand) => {
        const scope = { organizationId: organization.id, brandId: brand.id };
        const capture = can(subject, "vidripper.write", scope) || can(subject, "intel.write", scope);
        return { ...brand, features: (capture ? ["vidripper"] : []) as ExtensionFeature[] };
      })
      .filter((brand) => brand.features.length);
    if (usable.length) out.push({ organizationId: organization.id, organizationName: organization.name, slug: organization.slug, console: false, brands: usable });
  }
  const console = await consoleWorkspace(userId).catch(() => null);
  if (console?.brands.length) out.push(console);
  return out;
}

/** Whether this person may use a feature in this organization and brand, right now. */
export async function canUseFeature(userId: string, organizationId: string, brandId: string, feature: ExtensionFeature): Promise<ExtensionWorkspace | null> {
  const workspace = (await extensionWorkspaces(userId)).find((item) => item.organizationId === organizationId);
  return workspace?.brands.some((brand) => brand.id === brandId && brand.features.includes(feature)) ? workspace : null;
}

/** The address of a page in a workspace: the organization's own host, or the admin console. */
export function workspaceUrl(workspace: Pick<ExtensionWorkspace, "slug" | "console">, pathname: string, requestHost: string): string {
  return buildSiteUrl({ rootDomain: rootDomain(), requestHost, site: workspace.console ? { kind: "admin" } : { kind: "org", slug: workspace.slug }, pathname });
}

/** PubCommand's one address for every organization (app.<root>): the extension talks only to it. */
export function appOrigin(requestHost: string): string {
  return buildSiteUrl({ rootDomain: rootDomain(), requestHost, site: { kind: "app" }, pathname: "/" }).replace(/\/(\?.*)?$/, "");
}
