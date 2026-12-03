import { platformCan, PLATFORM_PERMISSIONS } from "@pubcommand/core";
import { readSession, readStaff, staffReady } from "@/lib/auth";
import { getOrgContext } from "@/lib/org";
import { reportingAccess } from "@/features/reporting/org-access";
import type { LiveViewer } from "./sources";

export type ViewerResult = { ok: true; viewer: LiveViewer; promoOrgId: string | null; actorId?: string } | { ok: false; error: string };

/**
 * Who is looking at Joe's Live Boards. In an organization: Reporting access, and locked boards open only for the
 * organizations the person belongs to (this one included). In the console: every board (viewReporting).
 */
export async function orgLiveViewer(slug: string): Promise<ViewerResult> {
  const access = await reportingAccess(slug);
  if (!access.ok) return access;
  const ctx = await getOrgContext(slug);
  const memberOrgs = ctx.kind === "ok" ? ctx.memberships.map((m) => m.organizationId) : [];
  return { ok: true, viewer: { allBoards: false, organizationIds: [...new Set([access.organizationId, ...memberOrgs])] }, promoOrgId: access.organizationId };
}

export async function consoleLiveViewer(permission: string = PLATFORM_PERMISSIONS.viewReporting): Promise<ViewerResult> {
  const auth = await readSession();
  if (!auth.user || !auth.session) return { ok: false, error: "Sign in to see Reporting." };
  const staff = await readStaff(auth.user.id);
  if (!staff || !staffReady(staff, auth.session) || !platformCan(staff.role, permission)) return { ok: false, error: "You do not have access to Reporting." };
  return { ok: true, viewer: { allBoards: true }, promoOrgId: null, actorId: auth.user.id };
}
