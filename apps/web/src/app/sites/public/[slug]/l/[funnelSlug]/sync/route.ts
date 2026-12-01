import { handleViewerSync } from "@/features/funnels/public-routes";
import { withBufferedBody } from "@/lib/buffered-body";

/** POST /l/<funnel>/sync: page views, watched %, CTA clicks and URL keys. Sets the signed viewer cookie. */
async function handlePost(request: Request, { params }: { params: Promise<{ slug: string; funnelSlug: string }> }) {
  const { slug, funnelSlug } = await params;
  return handleViewerSync(request, slug, funnelSlug);
}

export const POST = withBufferedBody(handlePost);
