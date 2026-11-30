import { PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { logoResponse, orgLogo } from "@/features/org-branding/server";
import { readSession, readStaff, staffReady } from "@/lib/auth";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An organization's own logo (slot light or dark) for the console's organization page, platform staff only. */
export async function GET(_request: Request, { params }: { params: Promise<{ organizationId: string; slot: string }> }) {
  const { organizationId, slot } = await params;
  if (!UUID.test(organizationId) || (slot !== "light" && slot !== "dark")) return new Response("Not found", { status: 404 });
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !staffReady(staff, auth.session) || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewOrgs)) return new Response("Not found", { status: 404 });
  const image = await orgLogo(organizationId, slot);
  return image ? logoResponse(image) : new Response("Not found", { status: 404 });
}
