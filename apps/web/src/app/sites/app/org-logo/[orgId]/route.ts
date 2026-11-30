import { rawPrisma } from "@pubcommand/db";
import { logoResponse, orgLogo } from "@/features/org-branding/server";
import { readSession } from "@/lib/auth";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * app.<root>/org-logo/<orgId>: an organization's own logo for the Home cards, for anyone signed in
 * (the same logo is public on the organization's sign-in page). Light-background logo first.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  if (!UUID.test(orgId)) return new Response("Not found", { status: 404 });
  const auth = await readSession();
  if (!auth.user) return new Response("Not found", { status: 404 });
  const org = await rawPrisma().organization.findUnique({ where: { id: orgId }, select: { deletedAt: true } });
  if (!org || org.deletedAt) return new Response("Not found", { status: 404 });
  const image = await orgLogo(orgId, "auto");
  return image ? logoResponse(image) : new Response("Not found", { status: 404 });
}
