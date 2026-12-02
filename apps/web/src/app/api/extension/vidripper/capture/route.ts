import { after } from "next/server";
import { readExtensionBody } from "@/features/extension/body";
import { identifyExtensionToken } from "@/features/extension/tokens";
import { canUseFeature, extensionWorkspaces, workspaceForCreativeCode, workspaceUrl } from "@/features/extension/workspaces";
import { drainVideoQueue, queueVideo } from "@/features/intel/video";
import { MAX_EXTENSION_BODY, parseExtensionCapture } from "../../../../../../../../modules/intel/index";
import { EXTENSION_CORS, extensionReply, SIGNED_OUT } from "../../cors";

/**
 * VidRipper from the PubCommand Extension: the promo page, the video found on
 * it, the page screenshot and hero text (captured in the person's browser), or
 * just a pasted link, into the organization and brand picked in the popup.
 * Access is checked on every call (VidRipper on, vidripper.write in that brand).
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
  if (Number(request.headers.get("content-length") ?? 0) > MAX_EXTENSION_BODY) return extensionReply(413, { error: "The capture is too large (a very long page). Try again, or paste the page link instead." });
  const read = await readExtensionBody(request, "vidripper capture");
  if (!read.ok) return extensionReply(400, { error: read.error });
  const body = read.value;
  let organizationId = typeof body.organizationId === "string" && UUID.test(body.organizationId) ? body.organizationId : "";
  let brandId = typeof body.brandId === "string" && UUID.test(body.brandId) ? body.brandId : "";
  // A Non-Agora promo has no creative code (it is named instead), so nothing to place it by.
  const creativeCode = body.nonAgora !== true && typeof body.creativeCode === "string" ? body.creativeCode.trim() : "";
  // A creative code places the capture by itself: Reporting's sales rows name its publication, publisher and so its
  // organization and brand. That wins over the popup's pick; the pick is only the fallback.
  const byCode = creativeCode ? await workspaceForCreativeCode(who.userId, creativeCode, "vidripper") : null;
  let workspace = byCode?.workspace ?? null;
  if (byCode) {
    organizationId = byCode.organizationId;
    brandId = byCode.brandId;
  } else if (organizationId && brandId) {
    workspace = await canUseFeature(who.userId, organizationId, brandId, "vidripper");
  } else {
    // Nothing picked and no code to place it: the person's first workspace with VidRipper (the console for staff).
    const all = await extensionWorkspaces(who.userId);
    const first = all.find((w) => w.console) ?? all.find((w) => w.brands.some((b) => b.features.includes("vidripper")));
    const brand = first?.brands.find((b) => b.features.includes("vidripper"));
    if (first && brand) {
      workspace = first;
      organizationId = first.organizationId;
      brandId = brand.id;
    }
  }
  if (!workspace) return extensionReply(403, { error: "You cannot capture videos in that organization and brand (VidRipper needs the VidRipper or iSpy app turned on and permission to capture)." });
  const parsed = parseExtensionCapture(body);
  if (!parsed.ok) return extensionReply(400, { error: parsed.error });
  const capture = parsed.value;
  // A pasted link (no screenshot, no hero) is a plain capture; a page capture carries what the browser saw.
  const fromPage = Boolean(capture.screenshot || capture.heroText || capture.mediaUrl || capture.kind === "page" || capture.pageShots.length);
  const queued = await queueVideo({
    organizationId,
    brandId,
    actorId: who.userId,
    url: capture.pageUrl,
    creativeCode: capture.creativeCode,
    nonAgora: capture.nonAgora,
    promoName: capture.promoName,
    ...(fromPage
      ? {
          extension: {
            mediaUrl: capture.mediaUrl,
            title: capture.title,
            heroText: capture.heroText,
            screenshot: capture.screenshot,
            kind: capture.kind,
            copy: capture.copy,
            pageShots: capture.pageShots,
          },
        }
      : {}),
  });
  if ("error" in queued) return extensionReply(400, { error: queued.error });
  after(() => drainVideoQueue().catch((error: unknown) => console.error("[extension] VidRipper drain failed", error)));
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "";
  const url = workspaceUrl(workspace, `${workspace.console ? "/intel/videos" : "/vidripper"}/${queued.id}`, host);
  return extensionReply(202, { id: queued.id, url });
}
