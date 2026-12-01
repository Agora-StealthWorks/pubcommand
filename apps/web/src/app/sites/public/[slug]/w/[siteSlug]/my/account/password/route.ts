import { handlePasswordForm } from "@/features/websites/public-routes";
import { withBufferedBody } from "@/lib/buffered-body";

async function handlePost(request: Request, { params }: { params: Promise<{ slug: string; siteSlug: string }> }) {
  const { slug, siteSlug } = await params;
  return handlePasswordForm(request, slug, siteSlug, "change");
}

export const POST = withBufferedBody(handlePost, { maxBytes: 64 * 1024 });
