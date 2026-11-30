import { resolveOrgBySlug } from "@pubcommand/db";
import { logoResponse, orgLogo } from "@/features/org-branding/server";
import { currentRequest } from "@/lib/request";

/**
 * <org>.<root>/org-logo: the organization's own logo, public because it shows on the sign-in page
 * before anyone signs in. ?slot=light or ?slot=dark for one slot; default is the light-background
 * one, else the dark one.
 */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const site = (await currentRequest()).site;
  if (site.kind !== "org" || site.slug !== slug) return new Response("Not found", { status: 404 });
  const org = await resolveOrgBySlug(slug);
  if (!org || org.redirected) return new Response("Not found", { status: 404 });
  const asked = new URL(request.url).searchParams.get("slot");
  const slot = asked === "dark" || asked === "light" ? asked : "auto";
  const image = await orgLogo(org.id, slot);
  return image ? logoResponse(image, "public, max-age=300") : new Response("Not found", { status: 404 });
}
