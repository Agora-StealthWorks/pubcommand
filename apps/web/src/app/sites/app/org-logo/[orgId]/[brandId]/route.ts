import { hasFullPlatformAccess } from "@pubcommand/core";
import { rawPrisma } from "@pubcommand/db";
import { getImage } from "@/features/pubsetup/read";
import { readSession, readStaff, staffReady } from "@/lib/auth";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => new Response("Not found", { status: 404 });

/**
 * A brand's logo for the organization cards on the app host's Home (app.<root>/). Served from the
 * app host itself so the cards never depend on the organization's own host (suspended
 * organizations, the brand picked there, a session on that host). Members of the organization see
 * their brands (a brand-limited membership only its brand); super admins see every organization's.
 * The light-background logo first, else the dark-background one.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ orgId: string; brandId: string }> }) {
  const { orgId, brandId } = await params;
  if (!UUID.test(orgId) || !UUID.test(brandId)) return notFound();
  const auth = await readSession();
  if (!auth.user || !auth.session) return notFound();
  const membership = await rawPrisma().membership.findFirst({
    where: { userId: auth.user.id, organizationId: orgId, status: "ACTIVE", organization: { deletedAt: null } },
    select: { brandId: true },
  });
  let allowed = Boolean(membership && (!membership.brandId || membership.brandId === brandId));
  if (!allowed) {
    const staff = await readStaff(auth.user.id);
    // Same rule as lib/org.ts: a super admin with a verified (2FA) session, organization not deleted.
    const org = await rawPrisma().organization.findUnique({ where: { id: orgId }, select: { deletedAt: true } });
    allowed = Boolean(org && !org.deletedAt && staff && hasFullPlatformAccess(staff.role) && staffReady(staff, auth.session));
  }
  if (!allowed) return notFound();
  const image = (await getImage(orgId, "brand-logo", brandId, brandId)) ?? (await getImage(orgId, "brand-logo-dark", brandId, brandId));
  if (!image) return notFound();
  return new Response(Buffer.from(image.data), {
    headers: {
      "content-type": image.mime,
      "cache-control": "private, max-age=300",
      "x-content-type-options": "nosniff",
      // SVG uploads must never run script.
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
