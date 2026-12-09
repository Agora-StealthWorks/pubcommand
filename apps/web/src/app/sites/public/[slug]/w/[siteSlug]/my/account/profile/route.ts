import { handleProfileForm } from "@/features/websites/public-routes";
import { withBufferedBody } from "@/lib/buffered-body";

async function handlePost(request: Request, { params }: { params: Promise<{ slug: string; siteSlug: string }> }) {
  const { slug, siteSlug } = await params;
  return handleProfileForm(request, slug, siteSlug);
}

// A 2 MB picture plus the form fields.
export const POST = withBufferedBody(handlePost, { maxBytes: 3 * 1024 * 1024 });
