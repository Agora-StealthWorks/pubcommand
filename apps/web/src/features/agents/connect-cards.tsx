import Link from "next/link";
import { OWNER_NAME } from "@/components/brand";
import { CopyButton } from "./copy-button";
import { cursorInstallLink, cursorMcpJson, cursorWebInstallLink } from "./cursor";
import { MCP_NAME, MCP_SLUG } from "./mcp-brand";
import type { McpListings } from "./mcp-listings";

/**
 * "Connect an assistant": the PubCommand MCP in Claude, ChatGPT and GrokBot. Each card offers the
 * one-click way when there is one (the directory listing once it is live, the Cursor deeplink for
 * GrokBot) and always the custom connector: copy the address, add it in the app, sign in with
 * PubCommand. API keys, Claude Code and other MCP clients sit under Advanced.
 */

export const CLAUDE_CONNECTORS_URL = "https://claude.ai/settings/connectors";

const primary = "inline-flex min-h-11 items-center justify-center rounded-md bg-accent px-4 text-sm font-semibold text-white";
const secondary = "inline-flex min-h-11 items-center justify-center rounded-md border border-line bg-white px-4 text-sm font-semibold text-ink";

function Address({ url }: { url: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <code className="min-w-0 flex-1 break-all rounded bg-canvas px-2 py-2 font-mono text-xs text-ink">{url}</code>
      <CopyButton value={url} label="Copy address" />
    </div>
  );
}

function Snippet({ value, label = "Copy" }: { value: string; label?: string }) {
  return (
    <div className="min-w-0 space-y-1">
      <pre className="overflow-x-auto rounded bg-canvas px-3 py-2 font-mono text-xs text-ink">{value}</pre>
      <CopyButton value={value} label={label} />
    </div>
  );
}

function Card({ title, tagline, children }: { title: string; tagline: string; children: React.ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-white p-4 text-sm">
      <div>
        <h3 className="text-base font-semibold">{title}</h3>
        <p className="mt-0.5 text-muted">{tagline}</p>
      </div>
      {children}
    </section>
  );
}

function Steps({ items }: { items: React.ReactNode[] }) {
  return (
    <ol className="list-decimal space-y-1 pl-5 text-ink">
      {items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ol>
  );
}

export function ConnectCards({
  mcpUrl,
  listings = {},
  apiKeyHref,
  cursorName = MCP_NAME,
  signIn = "sign in with your PubCommand account and pick the organization",
}: {
  /** The address the assistant connects to (app.<root>/api/mcp for organizations, admin.<root>/api/mcp for platform agents). */
  mcpUrl: string;
  /** Directory listing addresses (platform setting mcp_listings). Pass none where the listing does not apply (platform agents). */
  listings?: McpListings;
  /** Where the API key form is. */
  apiKeyHref: string;
  cursorName?: string;
  /** What the sign-in step asks for, in plain words. */
  signIn?: string;
}) {
  return (
    <div className="min-w-0 space-y-4">
      <p className="max-w-3xl text-sm text-muted">
        The {MCP_NAME} by {OWNER_NAME} lets your AI assistant work in PubCommand as your agent. Pick your assistant. Every assistant uses the same address and you {signIn}; your agent is made for you.
      </p>
      <div className="grid min-w-0 gap-4 xl:grid-cols-3">
        <Card title="Claude" tagline="claude.ai, Claude Desktop and the Claude mobile apps">
          {listings.claudeUrl ? (
            <a href={listings.claudeUrl} target="_blank" rel="noopener noreferrer" className={primary}>
              Add to Claude
            </a>
          ) : null}
          <a href={CLAUDE_CONNECTORS_URL} target="_blank" rel="noopener noreferrer" className={listings.claudeUrl ? secondary : primary}>
            Open Claude connectors
          </a>
          <p className="font-semibold">{listings.claudeUrl ? "Or add it as a custom connector" : "Add it as a custom connector"}</p>
          <Steps
            items={[
              <>
                In Claude, open <strong>Customize → Connectors</strong> and choose <strong>Add custom connector</strong>.
              </>,
              <>
                Name it <strong>{MCP_NAME}</strong> and paste the address below.
              </>,
              <>
                Click <strong>Connect</strong>, then {signIn}.
              </>,
            ]}
          />
          <Address url={mcpUrl} />
          <p className="text-xs text-muted">On Claude Team and Enterprise, an owner adds the connector once for everyone; each person then connects and signs in with their own PubCommand account.</p>
        </Card>

        <Card title="ChatGPT" tagline="chatgpt.com and the ChatGPT apps">
          {listings.chatgptUrl ? (
            <a href={listings.chatgptUrl} target="_blank" rel="noopener noreferrer" className={primary}>
              Add to ChatGPT
            </a>
          ) : null}
          <p className="font-semibold">{listings.chatgptUrl ? "Or add it as a custom connector" : "Add it as a custom connector"}</p>
          <Steps
            items={[
              <>
                In ChatGPT, open <strong>Settings → Apps &amp; Connectors</strong>. If there is no way to add your own, turn on <strong>Developer mode</strong> under Advanced settings first (some plans
                need a workspace admin to allow it).
              </>,
              <>
                Choose <strong>Create</strong> (add a connector), name it <strong>{MCP_NAME}</strong>, paste the address below and pick <strong>OAuth</strong> sign-in.
              </>,
              <>Save, then {signIn}.</>,
            ]}
          />
          <Address url={mcpUrl} />
        </Card>

        <Card title="GrokBot" tagline="GrokBot and its models: Grok, Claude, GPT">
          <a href={cursorWebInstallLink(cursorName, mcpUrl)} target="_blank" rel="noopener noreferrer" className={primary}>
            Add to GrokBot
          </a>
          <p className="text-muted">
            A page opens and asks to open GrokBot; confirm, then {signIn}.{" "}
            <a href={cursorInstallLink(cursorName, mcpUrl)} className="font-semibold text-accent">
              Or open GrokBot directly
            </a>
            .
          </p>
          <p className="font-semibold">If GrokBot doesn&apos;t open</p>
          <Steps
            items={[
              <>
                In GrokBot, open <strong>Settings → MCP</strong> (Tools &amp; MCP).
              </>,
              <>
                Choose <strong>Add a custom MCP server</strong> and paste this (or just the address).
              </>,
              <>
                Click <strong>Connect</strong>, then {signIn}.
              </>,
            ]}
          />
          <Snippet value={cursorMcpJson(cursorName, mcpUrl)} label="Copy mcp.json" />
        </Card>
      </div>

      <details className="rounded-xl border border-line bg-white p-4 text-sm">
        <summary className="cursor-pointer font-semibold">Advanced: API keys, Claude Code and other MCP clients</summary>
        <div className="mt-3 space-y-4">
          <div className="space-y-1">
            <h3 className="font-semibold">API key (Grok API, OpenAI API, Claude API, scripts)</h3>
            <p className="text-muted">
              For agents you run through an API, where you paste the address and a key instead of signing in.{" "}
              <Link href={apiKeyHref} className="font-semibold text-accent">
                Make an API key
              </Link>{" "}
              and send it as <code className="font-mono text-xs">Authorization: Bearer pca_…</code> to the address.
            </p>
          </div>
          <div className="space-y-1">
            <h3 className="font-semibold">Claude Code</h3>
            <Snippet value={`claude mcp add --transport http ${MCP_SLUG} ${mcpUrl}`} label="Copy command" />
            <p className="text-muted">Then run /mcp in Claude Code to sign in.</p>
          </div>
          <div className="space-y-1">
            <h3 className="font-semibold">Any other MCP client</h3>
            <p className="text-muted">Use the address with the Streamable HTTP transport. Clients that support OAuth sign in like Claude; others send an API key.</p>
            <Address url={mcpUrl} />
          </div>
        </div>
      </details>
    </div>
  );
}
