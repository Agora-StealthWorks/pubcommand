import { cookies } from "next/headers";
import { intelAccess } from "@/features/intel/context";
import { brandToOpenVideo, videoBrandId } from "@/features/intel/video-brand";
import { getOrgContext } from "@/lib/org";

/**
 * Opens a VidRipper capture of another brand of this organization (e.g. the link the Chrome extension gives for a
 * capture it placed by creative code): switches the current brand to the capture's brand, as the brand switcher does,
 * then opens the capture once (`?switched=1`: the page does not send it back here, so a brand that cannot change, such
 * as an agent pass's, ends in "Page not found" instead of a redirect loop). A member limited to one brand never
 * switches. Only changes which brand is shown.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; videoId: string }> }) {
  const { slug, videoId } = await params;
  const go = (path: string) => new Response(null, { status: 303, headers: { Location: path, "cache-control": "private, no-store" } });
  // The same access check as the video page.
  const access = await intelAccess("read", slug, "vidripper");
  const ctx = await getOrgContext(slug);
  if (!access.ok || ctx.kind !== "ok") return go("/vidripper");
  const target = brandToOpenVideo({
    videoBrandId: await videoBrandId(access.scope.organizationId, videoId),
    currentBrandId: access.scope.brand.id,
    brandIds: ctx.brands.map((b) => b.id),
    limitedToBrandId: ctx.subject.membershipBrandId ?? null,
  });
  if (!target) return go("/vidripper");
  (await cookies()).set("pc_brand", target, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
  });
  return go(`/vidripper/${videoId}?switched=1`);
}
