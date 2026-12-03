import type { Metadata } from "next";
import Link from "next/link";
import { BrandLogo, OWNER_NAME } from "@/components/brand";
import { MCP_NAME, MCP_SLUG, mcpPublicLinks } from "@/features/agents/mcp-brand";
import { rootDomain } from "@/lib/auth";
import { currentRequest } from "@/lib/request";

export const metadata: Metadata = {
  title: MCP_NAME,
  description: `${MCP_NAME} by ${OWNER_NAME}: connect Claude, ChatGPT, GrokBot or any MCP client to your PubCommand organization.`,
};

/**
 * Public page about the PubCommand MCP (root domain /mcp): the documentation link of the Claude and
 * ChatGPT directory listings and the server's websiteUrl. Only organization levels are described here.
 */

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-xl font-semibold">{title}</h2>
      <div className="space-y-2 text-ink">{children}</div>
    </section>
  );
}

function Code({ children }: { children: string }) {
  return <pre className="overflow-x-auto rounded-md bg-canvas px-3 py-2 font-mono text-xs text-ink">{children}</pre>;
}

export default async function McpPublicPage() {
  const request = await currentRequest();
  const links = mcpPublicLinks({ rootDomain: rootDomain(), requestHost: request.host });
  const url = links.appMcpUrl;
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-8 px-4 py-12 text-sm leading-relaxed sm:px-6 sm:text-base">
      <header className="space-y-4">
        <Link href="/" aria-label="PubCommand home" className="inline-block">
          <BrandLogo className="h-9 w-auto" />
        </Link>
        <h1 className="text-3xl font-semibold tracking-tight">{MCP_NAME}</h1>
        <p className="text-lg text-muted">
          by {OWNER_NAME}. Connect your AI assistant to PubCommand, so it can read your organization&apos;s Brain, calendar, track record and reports, and draft posts for you, with the access your organization gives it.
        </p>
      </header>

      <Section title="What it is">
        <p>
          PubCommand is the workspace publishing teams use for their newsletters, websites, promotions and research. The {MCP_NAME} is its{" "}
          <a href="https://modelcontextprotocol.io" target="_blank" rel="noopener noreferrer" className="font-semibold text-accent">
            Model Context Protocol
          </a>{" "}
          server: a secure connection that lets Claude, ChatGPT, GrokBot and other AI assistants work in your PubCommand organization as your agent.
        </p>
        <p>Your agent can, depending on its level:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>search and read the organization&apos;s Brain (its knowledge notes) and save new research to it;</li>
          <li>look up publications, the editorial calendar, track records and reporting;</li>
          <li>draft, edit and publish website and Mini-Blog posts (publishing can wait for a person&apos;s approval);</li>
          <li>tell you what it can do: ask it to &quot;call whoami&quot;.</li>
        </ul>
        <p>You need a PubCommand account. Your assistant&apos;s AI usage stays on your own AI account; PubCommand does not bill for it.</p>
      </Section>

      <Section title="The address">
        <p>Every assistant and every organization uses the same address:</p>
        <Code>{url}</Code>
        <p className="text-muted">When you connect, you sign in with your PubCommand account and pick the organization. That is how PubCommand knows which organization your agent works in.</p>
      </Section>

      <Section title="Connect in Claude">
        <ol className="list-decimal space-y-1 pl-5">
          <li>
            In Claude, open <strong>Customize → Connectors</strong> (or{" "}
            <a href="https://claude.ai/settings/connectors" target="_blank" rel="noopener noreferrer" className="font-semibold text-accent">
              claude.ai/settings/connectors
            </a>
            ) and choose <strong>Add custom connector</strong>.
          </li>
          <li>
            Name it <strong>{MCP_NAME}</strong> and paste the address above.
          </li>
          <li>Click Connect, sign in with your PubCommand account, pick your organization and approve.</li>
        </ol>
        <p className="text-muted">On Claude Team and Enterprise, an owner adds the connector once for the whole team. Each person then connects with their own PubCommand account.</p>
        <p className="text-muted">Claude Code:</p>
        <Code>{`claude mcp add --transport http ${MCP_SLUG} ${url}`}</Code>
      </Section>

      <Section title="Connect in ChatGPT">
        <ol className="list-decimal space-y-1 pl-5">
          <li>
            In ChatGPT, open <strong>Settings → Apps &amp; Connectors</strong>. If you cannot add your own connector, turn on <strong>Developer mode</strong> in the advanced settings first (on business plans a
            workspace admin may need to allow it).
          </li>
          <li>
            Add a connector named <strong>{MCP_NAME}</strong> with the address above and <strong>OAuth</strong> sign-in.
          </li>
          <li>Sign in with your PubCommand account, pick your organization and approve.</li>
        </ol>
      </Section>

      <Section title="Connect in GrokBot (Cursor)">
        <p>In PubCommand, open AI Agents MCP → Connect an assistant and click Add to GrokBot. Or add this to GrokBot&apos;s mcp.json; it asks you to sign in the first time:</p>
        <Code>{JSON.stringify({ mcpServers: { [MCP_NAME]: { url } } }, null, 2)}</Code>
      </Section>

      <Section title="Any other MCP client">
        <p>
          Use the address above with the Streamable HTTP transport. Clients that support OAuth sign in the same way (OAuth 2.1 with dynamic client registration and PKCE). Scripts and API-based agents can use an
          API key made in PubCommand under AI Agents MCP, sent as <code className="font-mono text-xs">Authorization: Bearer</code>.
        </p>
      </Section>

      <Section title="What your agent may do">
        <p>Every agent belongs to one person and works in one organization. Your organization decides its level:</p>
        <dl className="space-y-2">
          <div>
            <dt className="font-semibold">Org Viewer</dt>
            <dd className="text-muted">Reads everything the organization uses in PubCommand. Changes nothing. New agents start here.</dd>
          </div>
          <div>
            <dt className="font-semibold">Org Editor</dt>
            <dd className="text-muted">Everything a Viewer can do, plus creating, editing and publishing content. Your organization can require a person to approve anything it publishes.</dd>
          </div>
          <div>
            <dt className="font-semibold">Org Admin</dt>
            <dd className="text-muted">Everything an Editor can do, plus the organization&apos;s admin tasks. Deletes and merges need a reason and can be undone.</dd>
          </div>
        </dl>
        <p className="text-muted">
          An agent never manages other agents, people&apos;s passwords, billing or domains. Every action it takes is recorded, and you can pause or remove it any time in PubCommand under AI Agents MCP.
        </p>
      </Section>

      <Section title="Privacy and support">
        <p>
          What the {MCP_NAME} stores and why:{" "}
          <Link href="/privacy" className="font-semibold text-accent">
            Privacy policy
          </Link>
          .
        </p>
        <p>
          Questions or problems: open{" "}
          <a href={links.supportUrl} className="font-semibold text-accent">
            PubCommand Support
          </a>{" "}
          (sign in with your PubCommand account), or ask your organization&apos;s PubCommand admin.
        </p>
      </Section>
    </main>
  );
}
