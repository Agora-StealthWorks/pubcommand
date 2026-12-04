import { serveFeed } from "@/features/calendar/sync/feed";
import { currentRequest } from "@/lib/request";

export const dynamic = "force-dynamic";

/**
 * A private subscribe (ICS) link: https://<org host>/api/calendar/feed/<token>.ics. No session needed;
 * the token is the key (read-only, revocable). See features/calendar/sync/feed.ts.
 */
export async function GET(incoming: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const request = await currentRequest();
  const ip = (incoming.headers.get("x-forwarded-for") ?? "").split(",")[0]!.trim() || incoming.headers.get("x-real-ip");
  return serveFeed(request.site.kind === "org" ? request.site.slug : null, token, new Date(), ip);
}
