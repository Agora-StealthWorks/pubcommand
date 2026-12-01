import { handleFunnelOptin } from "@/features/funnels/public-routes";
import { withBufferedBody } from "@/lib/buffered-body";

/** POST /l/<funnel>/optin: waitlist email capture (plain form post, works without JavaScript). */
async function handlePost(request: Request, { params }: { params: Promise<{ slug: string; funnelSlug: string }> }) {
  const { slug, funnelSlug } = await params;
  return handleFunnelOptin(request, slug, funnelSlug);
}

export const POST = withBufferedBody(handlePost);
