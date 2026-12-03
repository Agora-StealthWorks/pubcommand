# PubCommand MCP directory listing kit

Everything needed to list the **PubCommand MCP** (by Agora StealthWorks) in Claude's connector
directory and OpenAI's ChatGPT app directory. Stephen submits; the texts below are ready to paste.
Once a listing is live, a super admin pastes its address in the console under
**AI Agents MCP → Connectors** (`admin.<root>/agents/connectors`) and every Connect page shows the
one-click "Add to Claude" / "Add to ChatGPT" button. No deploy is needed. Until then, people add
the PubCommand MCP as a custom connector, which keeps working after the listing too.

Addresses below use the production root `pubcommand.com`. Check them on the console's
Connectors page, which shows the live values for this deployment.

## Shared facts

| Field | Value |
| --- | --- |
| Name | PubCommand MCP |
| Company / developer | Agora StealthWorks |
| Connection URL (remote MCP, Streamable HTTP) | `https://app.pubcommand.com/api/mcp` |
| Transport | Streamable HTTP, stateless, JSON responses (no SSE stream). `GET` returns 405. |
| Authentication | OAuth 2.1: authorization code with PKCE (S256), dynamic client registration (RFC 7591), public clients (`token_endpoint_auth_method: none`) |
| Protected resource metadata | `https://app.pubcommand.com/.well-known/oauth-protected-resource` (`resource_name`: "PubCommand MCP") |
| Authorization server metadata | `https://app.pubcommand.com/.well-known/oauth-authorization-server` |
| Accepted OAuth callbacks | Any https address, including Claude's `https://claude.ai/api/mcp/auth_callback` (and `https://claude.com/api/mcp/auth_callback`) and ChatGPT's `https://chatgpt.com/connector_platform_oauth_redirect`; loopback http and editor app links for desktop clients |
| Tokens | Access token 1 hour; refresh token 60 days, rotated on every use; replay revokes the connection |
| Documentation URL | `https://pubcommand.com/mcp` |
| Privacy policy URL | `https://pubcommand.com/privacy` |
| Terms of service URL | none yet (add a terms page before submitting if the form requires one) |
| Support contact | `https://app.pubcommand.com/support` (PubCommand Support; sign-in needed). **Stephen: add a public support email before submitting**, both forms ask for one. |
| Icon | `apps/web/public/brand/icon-512.png` (512×512 PNG), also served at `https://pubcommand.com/brand/icon-512.png`; SVG at `/brand/icon.svg` |
| Server info on `initialize` | `name` "pubcommand", `title` "PubCommand MCP", `version`, `websiteUrl` `https://pubcommand.com/mcp`, `icons` (PNG 512 and SVG) |
| Suggested slug | `pubcommand` (or `pubcommand-mcp` if taken) |

## Claude: connector directory submission

Portal: **claude.ai/directory/manage → Submit new → MCP connector.** Field names may shift; the
content below covers what the form asks for.

### Connection

- **Connection URL:** `https://app.pubcommand.com/api/mcp`
- **Authentication:** OAuth 2.1 with dynamic client registration and PKCE. No client id or secret
  to enter: Claude registers itself. Claude's callback `https://claude.ai/api/mcp/auth_callback`
  is accepted.
- **Tools sync:** the portal reads `tools/list`. Every tool must have a `title` and the
  `readOnlyHint` / `destructiveHint` annotations; PubCommand sends them from each tool's declared
  effect (read → `readOnlyHint: true`; delete or admin → `destructiveHint: true`;
  `openWorldHint: false`). Sync while signed in as the **test account** (below) at Org Admin, so
  the full organization tool list is visible. Platform-only tools never appear on the app address.

### Listing

- **Name (≤100):** PubCommand MCP
- **One-liner (≤200):**
  Give Claude your publishing team's knowledge: search your PubCommand Brain, check the editorial calendar and track records, and draft posts.
- **Description (≤2000):**

  > PubCommand is the workspace newsletter and financial publishers use to run their publications:
  > the editorial calendar, websites and Mini-Blogs, promotions, track records, reporting and a
  > shared knowledge base called the Brain. The PubCommand MCP, by Agora StealthWorks, connects
  > Claude to your PubCommand organization so it can work alongside your team.
  >
  > With the PubCommand MCP, Claude can:
  > - search and read your organization's Brain, and save new research and lessons to it;
  > - look up your publications, brands, lists and gurus in the publications registry;
  > - check the editorial calendar, track records, portfolios and reporting;
  > - draft, edit and publish website and Mini-Blog posts, with publishing held for a person's
  >   approval when your organization asks for it;
  > - tell you exactly what it is allowed to do (the whoami tool).
  >
  > You sign in with your own PubCommand account and pick the organization. Claude then works as
  > your agent at a level your organization controls: Org Viewer (read only; every new agent
  > starts here), Org Editor (can create and publish content) or Org Admin (admin tasks; deletes
  > and merges need a reason and can be undone). Agents never manage other agents, passwords,
  > billing or domains. Every call is logged, and you can pause or remove the agent at any time in
  > PubCommand under AI Agents MCP.
  >
  > Claude's usage stays on your Claude plan; PubCommand does not charge for it. A PubCommand
  > account is required.

- **Categories:** Productivity; Business / Marketing (pick the closest two the form offers;
  "Knowledge management" if listed).
- **Documentation URL:** `https://pubcommand.com/mcp`
- **Privacy policy URL:** `https://pubcommand.com/privacy`
- **Support contact:** the public support email (Stephen to supply) and `https://app.pubcommand.com/support`
- **Icon:** `apps/web/public/brand/icon-512.png`
- **Slug:** `pubcommand`

### Use cases (example prompts)

1. "Search our Brain for what we know about the McCall Innovation Report's best-performing promos and summarize it."
2. "What's on the editorial calendar for The Monument Traders Alliance next week?"
3. "Pull the track record for XAI and list the open positions with their gains."
4. "Draft a website post from these notes in our house style and save it as a draft for my review."
5. "Save what we learned from today's launch to the Brain as a lesson."

### Company

- **Company name:** Agora StealthWorks
- **Website:** `https://pubcommand.com`
- **Contact:** Stephen (submitter), plus the public support email.

### Data handling

- **Data accessed:** the content of the organization the person signs in to, limited by the
  agent's level and the organization's app access.
- **Data stored by PubCommand because of the connection:** the agent record (name, AI platform,
  owner, level); the registered client (name, redirect addresses, optional https icon and home
  page); token fingerprints (SHA-256, never the tokens); a tool-call log (tool name, time, status,
  duration, changed record type and id, error message; kept about 180 days); and the content the
  agent creates, saved in the organization's workspace with an audit entry.
- **Not stored:** the conversation with Claude, tool arguments in full, Claude account details,
  payment details.
- **AI usage:** PubCommand does not call an LLM for the connector's tools; Claude's usage stays on
  the person's Claude plan.
- **Isolation:** each token belongs to one agent in one organization; database rows are isolated
  per organization (row-level security); platform-wide tools are only on the console address,
  never on the public connector address.
- **Revocation:** removing or pausing the agent in PubCommand, or disconnecting in Claude, ends
  access; token revocation endpoint `/api/oauth/revoke` (RFC 7009).

### Test and launch checklist

- [ ] Create a **test organization** with sample publications, Brain notes, calendar items and a
      website, and a **test account** (a member, not staff) with no 2FA, for the reviewers. Put
      its email and password in the form's reviewer notes, never in this file.
- [ ] Give the test account's agent **Org Admin** for the tools sync, then set it back.
- [ ] In claude.ai: Customize → Connectors → Add custom connector →
      `https://app.pubcommand.com/api/mcp` → Connect → sign in as the test account → approve.
      Check the consent page shows the PubCommand logo, "Claude wants to connect to the
      PubCommand MCP" and "by Agora StealthWorks".
- [ ] Check the connector shows the name "PubCommand MCP" and the PubCommand icon.
- [ ] Ask Claude to "call whoami", run each use case above, and try a write as Org Viewer (it
      must be refused with a clear message).
- [ ] Check Claude shows read-only tools as read-only and asks before destructive ones.
- [ ] Disconnect and reconnect; refresh after an hour (token rotation).
- [ ] `https://pubcommand.com/mcp` and `https://pubcommand.com/privacy` load without signing in.
- [ ] Submit. When approved, paste the listing address into Console → AI Agents MCP →
      Connectors → Claude directory listing.

### Compliance notes

- The listing must describe only what the connector does; no claims about financial advice.
  Tools return the organization's own data; PubCommand does not give investment advice.
- Destructive tools (deletes, merges) need a `reason` and can be undone; they carry
  `destructiveHint: true`.
- The server does not ask Claude to call other connectors or change its behaviour beyond the
  server instructions (which describe PubCommand and suggest calling whoami first).
- Privacy page and support contact must stay reachable for as long as the listing is live.
- The privacy text at `/privacy` was written by the coding agent: **Stephen (or counsel) must
  review it before submitting.**

## OpenAI: ChatGPT app submission

OpenAI reviews apps (built on MCP) for the ChatGPT app directory through its developer platform.
**Confirm the exact portal steps and field names in OpenAI's Apps SDK / app submission
documentation at submission time**; they change often. Typical path: platform.openai.com →
your organization (verified) → Apps → submit an app, with the MCP server URL, OAuth details,
listing texts and test credentials.

| Field | Value |
| --- | --- |
| App name | PubCommand MCP |
| Developer / company | Agora StealthWorks (the OpenAI organization must be verified as this business) |
| MCP server URL | `https://app.pubcommand.com/api/mcp` |
| Authentication | OAuth 2.1, dynamic client registration, PKCE S256; ChatGPT's callback `https://chatgpt.com/connector_platform_oauth_redirect` is accepted |
| Short description | Search your PubCommand Brain, check the editorial calendar and track records, and draft posts, as your own PubCommand agent. |
| Long description | Use the Claude description above, replacing "Claude" with "ChatGPT". |
| Category | Productivity (or Business) |
| Icon / logo | `apps/web/public/brand/icon-512.png` |
| Website / documentation | `https://pubcommand.com/mcp` |
| Privacy policy | `https://pubcommand.com/privacy` |
| Terms | none yet (add one if the form requires it) |
| Support | the public support email (Stephen to supply) and `https://app.pubcommand.com/support` |
| Example prompts | The five use cases above |
| Tool annotations | `readOnlyHint` / `destructiveHint` / `openWorldHint` on every tool (sent from each tool's effect) |
| Test account | the same reviewer account and test organization as for Claude |
| Data handling / safety answers | as in "Data handling" above |

Checklist for ChatGPT:

- [ ] In ChatGPT with Developer mode on: Settings → Apps & Connectors → create a connector with
      the address and OAuth → sign in as the test account. Run the use cases.
- [ ] Confirm tool titles and annotations show correctly, and writes are refused at Org Viewer.
- [ ] Submit through OpenAI's app submission flow. When approved, paste the app's directory
      address into Console → AI Agents MCP → Connectors → ChatGPT app directory listing.

## What Stephen must do

1. Decide the public support email and add it to both forms (and, if wanted, to `/mcp` and
   `/privacy`).
2. Review the privacy text at `/privacy` (`apps/web/src/app/sites/marketing/privacy/page.tsx`).
3. Decide whether a terms page is needed (none exists; `op_tos_uri` is omitted until one does).
4. Create the reviewer test organization and account.
5. Submit both listings, then paste the live listing addresses into the console Connectors page.
6. Brand spelling: everything says "Agora StealthWorks" (the brand assets' spelling). Say so if
   "Stealthworks" is wanted instead.
