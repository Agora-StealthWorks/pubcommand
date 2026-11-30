import { identifyExtensionToken } from "@/features/extension/tokens";
import { extensionWorkspaces } from "@/features/extension/workspaces";
import { EXTENSION_CORS, extensionReply, SIGNED_OUT } from "../cors";

/** Who the extension is signed in as, and every organization and brand it can work in, with their features. */
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return new Response(null, { status: 204, headers: EXTENSION_CORS });
}

export async function GET(request: Request) {
  const who = await identifyExtensionToken(request.headers.get("authorization"));
  if (!who) return extensionReply(401, SIGNED_OUT);
  const workspaces = await extensionWorkspaces(who.userId);
  return extensionReply(200, { user: { email: who.email, name: who.name }, workspaces });
}
