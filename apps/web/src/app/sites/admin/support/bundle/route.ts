import { buildSiteUrl } from "@pubcommand/core";
import { appendPlatformAudit, platformTx } from "@pubcommand/db";
import { supportBundle } from "@/features/platform-support/platform";
import { readSession, readStaff, rootDomain, staffReady } from "@/lib/auth";
import { currentRequest } from "@/lib/request";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Console → Support → Download the bundle (zip): the support guide, the ElevenLabs tool definitions
 * and one Markdown file per tutorial, for one access profile's audiences (?profile=<id>) or
 * Platform Wide only. Any staff.
 */
export async function GET(request: Request) {
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!auth.user || !staff || !staffReady(staff, auth.session)) return new Response("Not found", { status: 404 });
  const profileId = new URL(request.url).searchParams.get("profile");
  const profile = profileId && UUID.test(profileId) ? await platformTx((tx) => tx.platformSupportProfile.findFirst({ where: { id: profileId, archivedAt: null }, select: { id: true, name: true, audiences: true, agentContext: true } })) : null;
  if (profileId && !profile) return new Response("Not found", { status: 404 });
  const where = await currentRequest();
  const appOrigin = buildSiteUrl({ rootDomain: rootDomain(), requestHost: where.host, site: { kind: "app" }, pathname: "/" }).replace(/\/$/, "");
  const label = profile ? `pubcommand-support-${profile.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "profile"}` : "pubcommand-support";
  const bundle = await supportBundle(appOrigin, profile?.audiences, label, profile?.agentContext ?? "");
  await appendPlatformAudit({
    actorId: auth.user.id,
    action: "platform_support.bundle_exported",
    targetType: profile ? "platform_support_profile" : "platform_support_article",
    targetId: profile?.id ?? "bundle",
    metadata: { documents: bundle.documents },
  });
  return new Response(Buffer.from(bundle.bytes), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${bundle.filename}"`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
