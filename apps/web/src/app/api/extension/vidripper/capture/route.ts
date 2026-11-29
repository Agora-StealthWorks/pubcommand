import { after } from "next/server";
import { identifyExtensionToken } from "@/features/extension/tokens";
import { canUseFeature, workspaceUrl } from "@/features/extension/workspaces";
import { drainVideoQueue, queueVideo } from "@/features/intel/video";
import { MAX_EXTENSION_SCREENSHOT, parseExtensionCapture } from "../../../../../../../../modules/intel/index";
import { EXTENSION_CORS, extensionReply, SIGNED_OUT } from "../../cors";

/**
 * VidRipper from the PubCommand Extension: the promo page, the video found on
 * it, the page screenshot and hero text (captured in the person's browser), or
 * just a pasted link, into the organization and brand picked in the popup.
 * Access is checked on every call (VidRipper or iSpy on, vidripper.write or intel.write in that brand).
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const UUID = /^[0-9a-f-]{36}$/i;

export function OPTIONS() {
  return new Response(null, { status: 204, headers: EXTENSION_CORS });
}

export async function POST(request: Request) {
  const who = await identifyExtensionToken(request.headers.get("authorization"));
  if (!who) return extensionReply(401, SIGNED_OUT);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_EXTENSION_SCREENSHOT * 1.5 + 64 * 1024) return extensionReply(413, { error: "The capture is too large." });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const organizationId = typeof body?.organizationId === "string" ? body.organizationId : "";
  const brandId = typeof body?.brandId === "string" ? body.brandId : "";
  if (!UUID.test(organizationId) || !UUID.test(brandId)) return extensionReply(400, { error: "Pick the organization and brand in the extension." });
  const workspace = await canUseFeature(who.userId, organizationId, brandId, "vidripper");
  if (!workspace) return extensionReply(403, { error: "You cannot capture videos in that organization and brand (VidRipper needs the VidRipper or iSpy app turned on and permission to capture)." });
  const parsed = parseExtensionCapture(body);
  if (!parsed.ok) return extensionReply(400, { error: parsed.error });
  const capture = parsed.value;
  // A pasted link (no screenshot, no hero) is a plain capture; a page capture carries what the browser saw.
  const fromPage = Boolean(capture.screenshot || capture.heroText || capture.mediaUrl);
  const queued = await queueVideo({
    organizationId,
    brandId,
    actorId: who.userId,
    url: capture.pageUrl,
    creativeCode: capture.creativeCode,
    ...(fromPage ? { extension: { mediaUrl: capture.mediaUrl, title: capture.title, heroText: capture.heroText, screenshot: capture.screenshot } } : {}),
  });
  if ("error" in queued) return extensionReply(400, { error: queued.error });
  after(() => drainVideoQueue().catch((error: unknown) => console.error("[extension] VidRipper drain failed", error)));
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "";
  const url = workspaceUrl(workspace, `${workspace.console ? "/intel/videos" : "/vidripper"}/${queued.id}`, host);
  return extensionReply(202, { id: queued.id, url });
}
