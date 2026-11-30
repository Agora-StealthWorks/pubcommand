import { buildExtensionZip } from "@/features/extension/package";
import { appOrigin } from "@/features/extension/workspaces";

/** The PubCommand Extension as a .zip (no key inside: people sign in from the extension). */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "";
  const zip = buildExtensionZip({ apiBase: appOrigin(host) });
  return new Response(Buffer.from(zip), {
    headers: {
      "content-type": "application/zip",
      "content-length": String(zip.byteLength),
      "content-disposition": `attachment; filename="pubcommand-extension.zip"`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
