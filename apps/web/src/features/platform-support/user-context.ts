import { cache } from "react";
import { can } from "@pubcommand/core";
import { loadAccessSubject, platformTx, rawPrisma } from "@pubcommand/db";
import { moduleRegistry } from "@pubcommand/modules";
import { visibleAudiences } from "../../../../../modules/support/platform-kb";
import { signUserToken, verifyUserToken } from "../../../../../modules/support/user-token";
import { readStaff } from "@/lib/auth";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";
import { authSecret } from "../support/guard";
import { organizationAddress } from "./org-apps";

/**
 * Who a person is, for Platform Support: their organizations, their role in each, the apps they
 * can open there (entitlements and can(), like the sidebar), whether they are an organization admin
 * (settings.manage) and which tutorial audiences they qualify for. Always computed on the server
 * from the database; the widget's token carries only the user id.
 */

export type UserOrg = { id: string; name: string; slug: string; role: string; admin: boolean; apps: { id: string; name: string }[]; enabledApps: string[] };
export type UserContext = { userId: string; name: string; staff: boolean; organizations: UserOrg[]; audiences: string[]; orgApps: Set<string> | null };

async function audienceSlugs(): Promise<string[]> {
  const rows = await platformTx((tx) => tx.platformSupportAudience.findMany({ where: { archivedAt: null }, select: { slug: true } })).catch(() => []);
  return rows.map((row) => row.slug);
}

async function loadUserContextUncached(userId: string): Promise<UserContext | null> {
  const user = await rawPrisma().user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, disabledAt: true } });
  if (!user || user.disabledAt) return null;
  const [staff, memberships, allAudiences] = await Promise.all([
    readStaff(userId),
    rawPrisma().membership.findMany({
      where: { userId, status: "ACTIVE", organization: { deletedAt: null, NOT: { slug: CONSOLE_ORG_SLUG } } },
      select: { organization: { select: { id: true, name: true, slug: true } }, role: { select: { name: true } } },
      orderBy: { organization: { name: "asc" } },
      take: 50,
    }),
    audienceSlugs(),
  ]);
  const permissionModules = moduleRegistry.permissionModules();
  // One access load per organization, in parallel (people in many organizations, e.g. staff).
  const loaded = await Promise.all(
    memberships.map(async (membership): Promise<UserOrg | null> => {
      const subject = await loadAccessSubject(membership.organization.id, userId, permissionModules).catch(() => null);
      if (!subject) return null;
      const scope = { organizationId: membership.organization.id, brandId: subject.membershipBrandId };
      const enabled = moduleRegistry.all().filter((manifest) => manifest.id !== "example" && subject.entitledModuleIds.includes(manifest.planEntitlement));
      const apps = enabled
        .filter((manifest) => {
          const entry = manifest.nav[0];
          return Boolean(entry) && (!entry!.permission || can(subject, entry!.permission, scope));
        })
        .map((manifest) => ({ id: manifest.id, name: manifest.name }));
      return { ...membership.organization, role: membership.role.name, admin: can(subject, "settings.manage", scope), apps, enabledApps: enabled.map((manifest) => manifest.id) };
    }),
  );
  const organizations: UserOrg[] = loaded.filter((org): org is UserOrg => org !== null);
  const audiences = visibleAudiences({ staff: Boolean(staff), orgAdmin: organizations.some((org) => org.admin) }, allAudiences);
  return {
    userId: user.id,
    name: user.name?.trim() || user.email.split("@")[0] || "there",
    staff: Boolean(staff),
    organizations,
    audiences,
    // Staff are not limited by an organization's apps.
    orgApps: staff ? null : new Set(organizations.flatMap((org) => org.enabledApps)),
  };
}

export function userContextToken(userId: string): string {
  return signUserToken(userId, authSecret());
}

/** The context behind a token, or why it cannot be used. */
export async function contextFromToken(token: string | null | undefined): Promise<{ ok: true; context: UserContext } | { ok: false; error: string }> {
  const check = verifyUserToken(token, authSecret());
  if (!check.ok) return { ok: false, error: check.reason === "expired" ? "The person's session token expired. Ask them to reload the page and open the chat again." : "The person's context token is not valid." };
  const context = await loadUserContext(check.userId);
  return context ? { ok: true, context } : { ok: false, error: "That person no longer has access to PubCommand." };
}

/** Plain-text summary for the ElevenLabs dynamic variable and get_user_context. */
export function organizationsText(context: UserContext): string {
  if (!context.organizations.length) return context.staff ? "PubCommand staff (no organization membership)." : "No organization yet.";
  return context.organizations.map((org) => `${org.name} (address: ${organizationAddress(org.slug)}; role: ${org.role}${org.admin ? ", organization admin" : ""}; apps: ${org.apps.map((app) => app.name).join(", ") || "none"})`).join("; ");
}

/** Once per request: the layout widget and the /support pages share one load. */
export const loadUserContext = cache(loadUserContextUncached);
