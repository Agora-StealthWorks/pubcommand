import { organizationHasModule, resolveOrgBySlug } from "@pubcommand/db";
import { getImage } from "@/features/pubsetup/read";
import { currentRequest } from "@/lib/request";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => new Response("Not found", { status: 404 });

/**
 * A brand's logo for Webinar Rooms themes: <org host>/p/rooms-logo/<brandId>/<dark|light>.
 * Public (viewers' browsers load it from the room page), and only while the organization has the
 * Rooms app. "dark" is the logo for dark backgrounds, "light" the one for light backgrounds;
 * each falls back to the other. The logo itself stays in Settings → Brands (one record).
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; brandId: string; slot: string }> }) {
  const { slug, brandId, slot } = await params;
  if (!UUID.test(brandId) || (slot !== "dark" && slot !== "light")) return notFound();
  const site = (await currentRequest()).site;
  if (site.kind !== "org" || site.slug !== slug) return notFound();
  const org = await resolveOrgBySlug(slug);
  if (!org || org.suspendedAt || !(await organizationHasModule(org.id, "rooms"))) return notFound();
  const [first, second] = slot === "dark" ? (["brand-logo-dark", "brand-logo"] as const) : (["brand-logo", "brand-logo-dark"] as const);
  const image = (await getImage(org.id, first, brandId, brandId)) ?? (await getImage(org.id, second, brandId, brandId));
  if (!image) return notFound();
  return new Response(Buffer.from(image.data), {
    headers: {
      "content-type": image.mime,
      "cache-control": "public, max-age=3600",
      "access-control-allow-origin": "*",
      "x-content-type-options": "nosniff",
      // SVG uploads must never run script.
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
