import { handleBeacon, handlePixel } from "@/features/miniblog/public";
import { withBufferedBody } from "@/lib/buffered-body";

/** The first-party view pixel: counts a view (and the anonymous visitor) for the Mini-Blog or one of its posts. */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string; siteSlug: string }> }) {
  const { slug, siteSlug } = await params;
  return handlePixel(request, slug, siteSlug);
}

/** The page's beacon: time on page, scroll depth and clicks inside ad zones. */
async function handlePost(request: Request, { params }: { params: Promise<{ slug: string; siteSlug: string }> }) {
  const { slug, siteSlug } = await params;
  return handleBeacon(request, slug, siteSlug);
}

export const POST = withBufferedBody(handlePost, { maxBytes: 4096 });
