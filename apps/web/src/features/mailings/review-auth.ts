import { PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { readSession, readStaff, staffReady } from "@/lib/auth";

/** Console staff who manage iSpy or Reporting can confirm, reject or put back a send ↔ iSpy email match. Their user id, else null. */
export async function matchReviewer(): Promise<string | null> {
  const auth = await readSession();
  if (!auth.user || !auth.session) return null;
  const staff = await readStaff(auth.user.id);
  if (!staff || !staffReady(staff, auth.session)) return null;
  return platformCan(staff.role, PLATFORM_PERMISSIONS.manageIspy) || platformCan(staff.role, PLATFORM_PERMISSIONS.manageReporting) ? auth.user.id : null;
}
