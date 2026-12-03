import { hasFullPlatformAccess } from "@pubcommand/core";
import { readSession, readStaff, staffReady } from "@/lib/auth";
import { ensureConsoleOrganization } from "@/lib/console-workspace";
import { currentRequest } from "@/lib/request";

/** The signed-in SUPER_ADMIN on the admin host (ready session, 2FA when required), or null. Platform agents are theirs only. */
export async function superAdminCtx() {
  const request = await currentRequest();
  if (request.site.kind !== "admin") return null;
  const auth = await readSession();
  if (!auth.user || !auth.session) return null;
  const staff = await readStaff(auth.user.id);
  if (!staff || !hasFullPlatformAccess(staff.role) || !staffReady(staff, auth.session)) return null;
  return { userId: auth.user.id, email: auth.user.email, request, consoleOrganizationId: await ensureConsoleOrganization() };
}


/**
 * May this person connect a platform agent? Full-access platform staff only (the console's consent page then
 * checks the staff session and 2FA again). Used by the app-host sign-in page to offer "platform agent".
 */
export async function canConnectPlatformAgent(userId: string): Promise<boolean> {
  const staff = await readStaff(userId);
  return Boolean(staff && !staff.disabledAt && hasFullPlatformAccess(staff.role));
}
