import { handleSmsOptin } from "@/features/funnels/public-routes";
import { withBufferedBody } from "@/lib/buffered-body";

/** SMS opt-in forms post here (phone + exact consent text). */
async function handlePost(request: Request, { params }: { params: Promise<{ slug: string; funnelSlug: string }> }) {
  const { slug, funnelSlug } = await params;
  return handleSmsOptin(request, slug, funnelSlug);
}

export const POST = withBufferedBody(handlePost);
