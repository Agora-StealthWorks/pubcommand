import { buildSiteUrl } from "@pubcommand/core";
import { notFound } from "next/navigation";
import { cursorInstallLink, cursorMcpJson, cursorWebInstallLink } from "@/features/agents/cursor";
import { MCP_NAME, MCP_SLUG } from "@/features/agents/mcp-brand";
import { rootDomain } from "@/lib/auth";
import { agentsPage } from "@/features/agents/page-access";

function Step({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 rounded-xl border border-line bg-white p-4 text-sm">
      <h2 className="text-base font-semibold">{title}</h2>
      <div className="mt-2 space-y-2 text-ink">{children}</div>
    </section>
  );
}

function Code({ children }: { children: string }) {
  return <pre className="overflow-x-auto rounded bg-canvas px-3 py-2 font-mono text-xs text-ink">{children}</pre>;
}

const TOOLS = [
  ["whoami", "Its organization, owner, brands, permissions, and whether its publishing goes live or waits for approval."],
  ["list_brands", "The brands it can work in."],
  ["list_websites · list_editors", "Websites of a brand, and editor profiles for bylines."],
  ["list_website_posts · get_website_post", "Read posts and pages."],
  ["create_website_post · update_website_post", "Write, edit, publish or schedule posts and pages."],
  ["list_miniblogs · list_miniblog_posts · get_miniblog_post", "Read Mini-Blogs and their posts."],
  ["create_miniblog_post · update_miniblog_post", "Write, edit and publish Mini-Blog posts."],
  ["search_brain · read_brain_note · list_brain_notes", "Search and read the Brain: the brand's notes plus other brands' shared notes."],
  ["save_brain_note", "Add research and lessons to the brand's Brain (needs Brain write access)."],
];

export default async function AgentsHelpPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const access = await agentsPage(slug);
  if (!access) notFound();
  // One address for every organization: a key or a login says which organization.
  const url = buildSiteUrl({ rootDomain: rootDomain(), requestHost: access.ctx.request.host, site: { kind: "app" }, pathname: "/api/mcp" });
  return (
    <div className="min-w-0 max-w-4xl space-y-4">
      <Step title="GrokBot">
        <ol className="list-decimal space-y-1 pl-5">
          <li>
            Click{" "}
            <a href={cursorWebInstallLink(MCP_NAME, url)} target="_blank" rel="noopener noreferrer" className="font-semibold text-accent">
              Add to GrokBot
            </a>
            . A page opens and asks to open GrokBot: confirm. (Or{" "}
            <a href={cursorInstallLink(MCP_NAME, url)} className="font-semibold text-accent">
              open GrokBot directly
            </a>
            .)
          </li>
          <li>GrokBot opens PubCommand: log in with your PubCommand account, pick the organization, and approve.</li>
          <li>Done. Ask GrokBot to &quot;call whoami&quot; to check. The agent appears in the Agents tab as yours.</li>
        </ol>
        <p className="text-muted">If GrokBot doesn&apos;t open: in GrokBot open Settings → MCP, add a custom MCP server and paste this (mcp.json). It asks you to log in the first time:</p>
        <Code>{cursorMcpJson(MCP_NAME, url)}</Code>
        <p className="text-muted">Or with an API key from the Agents tab instead of logging in:</p>
        <Code>{cursorMcpJson(MCP_NAME, url, "pca_…")}</Code>
      </Step>
      <Step title="The address">
        <p>Every agent uses the same PubCommand address:</p>
        <Code>{url}</Code>
        <p className="text-muted">
          Agents either log in with your PubCommand account (GrokBot, Claude, ChatGPT) or use an API key from the Agents tab (Grok API, the OpenAI or Claude API, scripts). Either way PubCommand knows which
          organization it is, and the AI usage is billed to that AI account, not to PubCommand.
        </p>
      </Step>
      <Step title="Claude (claude.ai, Claude Desktop, Claude Code)">
        <ol className="list-decimal space-y-1 pl-5">
          <li>In Claude, open Customize → Connectors and choose Add custom connector. On Team and Enterprise plans an owner adds it once for everyone.</li>
          <li>Name it {MCP_NAME}, paste the address above and connect.</li>
          <li>Claude opens PubCommand. Log in, pick the organization, and approve. It appears in the Agents tab as yours.</li>
        </ol>
        <p className="text-muted">Claude Code: <code className="font-mono text-xs">claude mcp add --transport http {MCP_SLUG} {url}</code>, then run /mcp to log in.</p>
      </Step>
      <Step title="ChatGPT and OpenAI agents">
        <ol className="list-decimal space-y-1 pl-5">
          <li>In ChatGPT, open Settings → Apps &amp; Connectors and add a connector named {MCP_NAME} with the address above, using OAuth sign-in. Some plans need developer mode turned on first.</li>
          <li>Log in to PubCommand when asked, pick the organization and approve.</li>
        </ol>
        <p>With the OpenAI Responses API, add PubCommand as a remote MCP tool with an API key from the Agents tab:</p>
        <Code>{`"tools": [{
  "type": "mcp",
  "server_label": "pubcommand",
  "server_url": "${url}",
  "authorization": "pca_…",
  "require_approval": "never"
}]`}</Code>
      </Step>
      <Step title="Grok API (xAI)">
        <p>Make an API key in the Agents tab (platform Grok API). In the xAI API, add PubCommand as a remote MCP tool:</p>
        <Code>{`"tools": [{
  "type": "mcp",
  "server_label": "pubcommand",
  "server_url": "${url}",
  "authorization": "pca_…"
}]`}</Code>
        <p className="text-muted">Any app that can send an HTTP header works: send Authorization: Bearer pca_… to the address above.</p>
      </Step>
      <Step title="Claude API">
        <Code>{`"mcp_servers": [{
  "type": "url",
  "url": "${url}",
  "name": "pubcommand",
  "authorization_token": "pca_…"
}]`}</Code>
      </Step>
      <Step title="What agents can do">
        <ul className="space-y-1">
          {TOOLS.map(([name, help]) => (
            <li key={name}>
              <code className="font-mono text-xs font-semibold">{name}</code> <span className="text-muted">{help}</span>
            </li>
          ))}
        </ul>
        <p className="text-muted">Each tool checks the agent&apos;s level (Org Viewer reads, Org Editor also creates and edits, Org Admin also deletes through undoable tools) and the app&apos;s permissions, the same way the app checks a person&apos;s. An agent with no Websites access does not see the Websites tools.</p>
      </Step>
    </div>
  );
}
