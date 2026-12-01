import { handleSubscribe } from "@/features/miniblog/public-routes";
import { withBufferedBody } from "@/lib/buffered-body";

async function handlePost(request: Request, { params }: { params: Promise<{ slug: string; siteSlug: string }> }) {
  const { slug, siteSlug } = await params;
  return handleSubscribe(request, slug, siteSlug);
}

export const POST = withBufferedBody(handlePost);
