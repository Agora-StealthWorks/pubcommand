import { after } from "next/server";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";
import { identifyCaptureToken } from "@/features/intel/extension";
import { drainVideoQueue, queueVideo } from "@/features/intel/video";
import { MAX_EXTENSION_SCREENSHOT, parseExtensionCapture } from "../../../../../../../../modules/intel/index";

/**
 * POST from the VidRipper Chrome extension (Authorization: Bearer pcvr_…): the
 * promo page, the video it found there, the page screenshot and hero text,
 * captured in the person's own browser. Queues the capture in the key's brand
 * and starts it; answers with the path of the new video's page.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "authorization, content-type", "cache-control": "no-store" };

function reply(status: number, body: Record<string, unknown>) {
  return Response.json(body, { status, headers: CORS });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? null;
  const identity = await identifyCaptureToken(token);
  if (!identity) return reply(401, { error: "This extension's key is not valid any more. Download the extension again from iSpy → Videos." });
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_EXTENSION_SCREENSHOT * 1.5 + 64 * 1024) return reply(413, { error: "The capture is too large." });
  const parsed = parseExtensionCapture(await request.json().catch(() => null));
  if (!parsed.ok) return reply(400, { error: parsed.error });
  const capture = parsed.value;
  const queued = await queueVideo({
    organizationId: identity.organizationId,
    brandId: identity.brandId,
    actorId: identity.userId,
    url: capture.pageUrl,
    extension: { mediaUrl: capture.mediaUrl, title: capture.title, heroText: capture.heroText, screenshot: capture.screenshot },
  });
  if ("error" in queued) return reply(400, { error: queued.error });
  after(() => drainVideoQueue().catch((error: unknown) => console.error("[intel] extension capture drain failed", error)));
  const base = identity.orgSlug === CONSOLE_ORG_SLUG ? "/intel/videos" : "/ispy/videos";
  return reply(202, { id: queued.id, path: `${base}/${queued.id}`, foundVideo: Boolean(capture.mediaUrl) });
}
