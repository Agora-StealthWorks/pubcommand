import { PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { readSession, readStaff, staffReady } from "@/lib/auth";

/** The signed-in staff member, if they may manage ChartBuilder's app-wide templates. */
export async function chartTemplateStaff(): Promise<{ userId: string } | null> {
  const auth = await readSession();
  if (!auth.user || !auth.session) return null;
  const staff = await readStaff(auth.user.id);
  if (!staff || !staffReady(staff, auth.session) || !platformCan(staff.role, PLATFORM_PERMISSIONS.manageModules)) return null;
  return { userId: auth.user.id };
}
