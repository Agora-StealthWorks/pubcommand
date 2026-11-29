import { intelAccess } from "@/features/intel/context";
import { buildExtensionZip, createCaptureToken } from "@/features/intel/extension";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";

/**
 * POST (the "Download the Chrome extension" button): builds the VidRipper
 * extension for this person and brand, with a new personal key and this
 * site's address inside, and sends it as a .zip. Needs intel.write.
 */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const access = await intelAccess("write", slug);
  if (!access.ok) return new Response(access.error, { status: 403 });
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "";
  const origin = request.headers.get("origin");
  // A form post from this site only.
  if (!host || (origin && new URL(origin).host !== host)) return new Response("Refused", { status: 403 });
  const proto = request.headers.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const { scope } = access;
  const token = await createCaptureToken({ organizationId: scope.organizationId, brandId: scope.brand.id, userId: scope.actorId });
  const label = scope.orgSlug === CONSOLE_ORG_SLUG ? "PubCommand console" : scope.brand.name;
  const zip = buildExtensionZip({ apiBase: `${proto}://${host}`, token, label });
  return new Response(Buffer.from(zip), {
    headers: {
      "content-type": "application/zip",
      "content-length": String(zip.byteLength),
      "content-disposition": `attachment; filename="vidripper-extension.zip"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
