import { handleUnsubscribe } from "@/features/funnels/public-routes";
import { withBufferedBody } from "@/lib/buffered-body";

type Context = { params: Promise<{ slug: string; funnelSlug: string }> };

/** The unsubscribe link in funnel emails sent before invites and reminders were removed: GET asks, POST unsubscribes. */
export async function GET(request: Request, { params }: Context) {
  const { slug, funnelSlug } = await params;
  return handleUnsubscribe(request, slug, funnelSlug);
}

async function handlePost(request: Request, { params }: Context) {
  const { slug, funnelSlug } = await params;
  return handleUnsubscribe(request, slug, funnelSlug);
}

export const POST = withBufferedBody(handlePost);
