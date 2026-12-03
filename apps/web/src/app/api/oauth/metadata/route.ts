import { agentHostOrigin } from "@/features/agents/context";
import { mcpPublicLinks } from "@/features/agents/mcp-brand";
import { authorizationServerMetadata } from "@/features/agents/oauth";
import { rootDomain } from "@/lib/auth";
import { currentRequest } from "@/lib/request";
import { oauthJson, preflight } from "../shared";

export const dynamic = "force-dynamic";

/** /.well-known/oauth-authorization-server (rewritten here by the middleware on organization hosts). */
export async function GET() {
  const origin = await agentHostOrigin();
  if (!origin) return oauthJson(404, { error: "not_found" });
  const links = mcpPublicLinks({ rootDomain: rootDomain(), requestHost: (await currentRequest()).host });
  return oauthJson(200, authorizationServerMetadata(origin, links));
}

export const OPTIONS = preflight;
