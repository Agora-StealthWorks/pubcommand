import { identifyExtensionToken, revokeExtensionToken } from "@/features/extension/tokens";
import { EXTENSION_CORS, extensionReply } from "../cors";

/** Sign this browser's extension out (its key stops working). */
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return new Response(null, { status: 204, headers: EXTENSION_CORS });
}

export async function POST(request: Request) {
  const who = await identifyExtensionToken(request.headers.get("authorization"));
  if (who) await revokeExtensionToken(who.tokenId, who.userId);
  return extensionReply(200, { signedOut: true });
}
