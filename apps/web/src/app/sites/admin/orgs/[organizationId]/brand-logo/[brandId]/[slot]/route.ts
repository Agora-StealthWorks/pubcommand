import { PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { getImage } from "@/features/pubsetup/read";
import { readSession, readStaff, staffReady } from "@/lib/auth";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => new Response("Not found", { status: 404 });

/** A brand's logo (slot light or dark) for the console's organization page, platform staff only. */
export async function GET(_request: Request, { params }: { params: Promise<{ organizationId: string; brandId: string; slot: string }> }) {
  const { organizationId, brandId, slot } = await params;
  if (!UUID.test(organizationId) || !UUID.test(brandId) || (slot !== "light" && slot !== "dark")) return notFound();
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !staffReady(staff, auth.session) || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewOrgs)) return notFound();
  const image = await getImage(organizationId, slot === "light" ? "brand-logo" : "brand-logo-dark", brandId, brandId);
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
