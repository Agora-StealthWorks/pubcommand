import Link from "next/link";
import { notFound } from "next/navigation";
import { ConnectCards } from "@/features/agents/connect-cards";
import { mcpPublicLinks } from "@/features/agents/mcp-brand";
import { readMcpListings } from "@/features/agents/mcp-listings";
import { agentsPage } from "@/features/agents/page-access";
import { rootDomain } from "@/lib/auth";

/**
 * AI Agents MCP → Connect an assistant: the PubCommand MCP in Claude, ChatGPT and GrokBot, one-click
 * where available and always as a custom connector. (Not /agents/connect: that is the OAuth consent screen.)
 */
export default async function ConnectAssistantPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const access = await agentsPage(slug);
  if (!access) notFound();
  const links = mcpPublicLinks({ rootDomain: rootDomain(), requestHost: access.ctx.request.host });
  const listings = await readMcpListings();
  return (
    <div className="min-w-0 space-y-4">
      <h2 className="text-lg font-semibold">Connect an assistant</h2>
      <p className="max-w-3xl text-sm text-muted">
        A new agent starts as an <span className="font-semibold text-ink">Org Viewer</span>: it can read the organization&apos;s apps but not change anything. Need more? Open the agent and ask for Org Editor access; an
        admin approves it.
      </p>
      <ConnectCards mcpUrl={links.appMcpUrl} listings={listings} apiKeyHref="/agents#api-key" />
      <p className="text-sm text-muted">
        More set-ups (OpenAI and Grok APIs, the Claude API):{" "}
        <Link href="/agents/help" className="font-semibold text-accent">
          How to connect
        </Link>
        .
      </p>
    </div>
  );
}
