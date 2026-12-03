import { Badge, Button, Input, Label } from "@pubcommand/ui";
import Link from "next/link";
import { OWNER_NAME } from "@/components/brand";
import { Denied, Flash, PageHeader } from "@/components/ui";
import { ConnectCards } from "@/features/agents/connect-cards";
import { MCP_NAME, mcpPublicLinks } from "@/features/agents/mcp-brand";
import { readMcpListings } from "@/features/agents/mcp-listings";
import { saveMcpListings } from "@/features/agents/mcp-listings-actions";
import { superAdminCtx } from "@/features/agents/platform-access";
import { rootDomain } from "@/lib/auth";

/**
 * Console → AI Agents MCP → Connectors (super admins): the Claude and ChatGPT directory listing
 * addresses (platform setting mcp_listings), the listing kit's public pages, and the Connect cards
 * exactly as organization members see them.
 */
export default async function McpConnectorsPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const query = await searchParams;
  const ctx = await superAdminCtx();
  if (!ctx) return <Denied title="Only super admins can manage the PubCommand MCP connectors" />;
  const links = mcpPublicLinks({ rootDomain: rootDomain(), requestHost: ctx.request.host });
  const listings = await readMcpListings();
  const kit: { label: string; value: string; href?: string }[] = [
    { label: "Server name", value: `${MCP_NAME} by ${OWNER_NAME}` },
    { label: "Connection address", value: links.appMcpUrl },
    { label: "Documentation page", value: links.docsUrl, href: links.docsUrl },
    { label: "Privacy policy", value: links.privacyUrl, href: links.privacyUrl },
    { label: "Support", value: links.supportUrl, href: links.supportUrl },
    { label: "Icon (512 × 512 PNG)", value: links.icons[0]!.src, href: links.icons[0]!.src },
    { label: "Sign-in", value: "OAuth 2.1 with dynamic client registration and PKCE (Claude's and ChatGPT's callback addresses are accepted)" },
  ];

  return (
    <div className="min-w-0 space-y-4">
      <PageHeader
        title={`${MCP_NAME} connectors`}
        description="How people add the PubCommand MCP to Claude, ChatGPT and GrokBot. Once a directory listing is live, paste its address here and every Connect page switches to one-click."
      />
      <p className="text-sm">
        <Link href="/agents" className="inline-flex min-h-11 items-center font-semibold text-accent">
          ← AI Agents MCP
        </Link>
      </p>
      <Flash error={query.error} notice={query.notice} />

      <section className="max-w-3xl rounded-xl border border-line bg-white p-4">
        <h2 className="text-lg font-semibold">Directory listings</h2>
        <p className="mt-1 text-sm text-muted">
          Leave empty until the listing is approved and live. Addresses must be https on claude.ai / claude.com (Claude) or chatgpt.com / openai.com (ChatGPT).
        </p>
        <form action={saveMcpListings} className="mt-4 space-y-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Label htmlFor="claudeUrl">Claude directory listing</Label>
              {listings.claudeUrl ? <Badge tone="ok">Live: “Add to Claude” shown</Badge> : <Badge>Not set: custom connector steps only</Badge>}
            </div>
            <Input id="claudeUrl" name="claudeUrl" type="url" maxLength={500} defaultValue={listings.claudeUrl ?? ""} placeholder="https://claude.ai/directory/…" className="mt-1" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Label htmlFor="chatgptUrl">ChatGPT app directory listing</Label>
              {listings.chatgptUrl ? <Badge tone="ok">Live: “Add to ChatGPT” shown</Badge> : <Badge>Not set: custom connector steps only</Badge>}
            </div>
            <Input id="chatgptUrl" name="chatgptUrl" type="url" maxLength={500} defaultValue={listings.chatgptUrl ?? ""} placeholder="https://chatgpt.com/apps/…" className="mt-1" />
          </div>
          <Button type="submit">Save listings</Button>
        </form>
      </section>

      <section className="max-w-3xl rounded-xl border border-line bg-white p-4">
        <h2 className="text-lg font-semibold">Listing kit</h2>
        <p className="mt-1 text-sm text-muted">
          What the submission forms ask for. The full texts (description, use cases, data handling, test checklist) are in the repository at docs/MCP-CONNECTOR-LISTING.md.
        </p>
        <dl className="mt-3 divide-y divide-line text-sm">
          {kit.map((row) => (
            <div key={row.label} className="grid gap-1 py-2 sm:grid-cols-[12rem_1fr]">
              <dt className="font-semibold">{row.label}</dt>
              <dd className="min-w-0 break-all">
                {row.href ? (
                  <a href={row.href} target="_blank" rel="noopener noreferrer" className="text-accent">
                    {row.value}
                  </a>
                ) : (
                  row.value
                )}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="min-w-0 space-y-3">
        <h2 className="text-lg font-semibold">What organization members see</h2>
        <ConnectCards mcpUrl={links.appMcpUrl} listings={listings} apiKeyHref="/agents#api-key" />
      </section>
    </div>
  );
}
