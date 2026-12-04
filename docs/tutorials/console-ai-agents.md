---
title: "Connect and control AI agents on the PubCommand MCP (staff)"
app: console
category: Platform staff
audience: platform-admin
order: 45
summary: "Connect platform AI agents, give every agent a level, decide organizations' access requests, see exactly what each level may do, turn on one-click connectors, and check agent health in the MCP Advisor."
---

# Connect and control AI agents on the PubCommand MCP (staff)

**Who it's for:** super admins · **Where:** the console, **Admin Settings → AI Agents MCP** (tabs **Agents · Requests · Permissions · Connectors**)

> **Words to know**
> - **PubCommand MCP**: the server AI assistants connect to, by Agora StealthWorks. Everyone uses the same address, `app.<root>/api/mcp` (platform agents can also use `admin.<root>/api/mcp`).
> - **Platform agent**: an AI assistant (GrokBot, Claude, ChatGPT or a script) that belongs to a super admin and works on the whole platform.
> - **Organization agent**: an AI assistant connected to one organization. It belongs to a member there.
> - **Level**: how much an agent may do. Every agent has exactly one.
> - **Tool**: one thing an agent can do, such as "list publications" or "take a screenshot". Each tool reads, creates and edits, deletes or merges (undoable), or makes an admin change.

## The levels

| Level | Where it is used | What it may do |
| --- | --- | --- |
| **Org Viewer** | organizations | Reads every app the organization has. No changes. Every new organization agent starts here. |
| **Org Editor** | organizations | Viewer, plus create, edit and publish (publishing follows the organization's **Allow publishing by AI agents**). No deletes, merges or settings. |
| **Org Admin** | organizations | Editor, plus the organization's admin work, with deletes and merges only through undoable tools that need a reason. |
| **Platform Viewer** | console only | Reads any organization's Brain, calendar, Track Record and Reporting, plus monitoring, usage and the Master Brain. |
| **Platform Editor** | console only | Platform Viewer, plus content changes in any organization. |
| **Platform Admin** | console only | Platform-wide admin changes, each with a reason and in the Audit page, with undoable deletes and merges. |
| **Custom** | both | Organizations: **None**, **View**, **Edit** or **Manage** per app, set by their admins. Platform: the switches you turn on. |

No agent, at any level, changes people's passwords, 2FA or sign-ins, changes people's roles or removes people, signs in as someone else, manages staff, AI agents, domains or billing, or purges organizations or users. Inviting a person into an organization is a **Platform Admin** tool only: it needs a reason and is in the Audit page. Agents can never open an organization's **Users**, **Roles** or **Groups** settings. Organizations never see platform levels or platform agents: a platform agent's work shows to them as "PubCommand team".

Agents made before levels kept their access: organization agents show **Custom (kept from role …)**; platform agents became **Platform Admin** if "Can make admin changes" was on, otherwise **Platform Viewer**.

## Connect a platform agent

1. Open **Admin Settings → AI Agents MCP** (the **Agents** tab).
2. Under **Connect a platform agent**, pick the **Claude**, **ChatGPT** or **GrokBot** card and follow its steps. You can use the same address as everyone else (`app.pubcommand.com/api/mcp`): on the sign-in screen click **Connect as a platform agent (all organizations)**, then sign in to the console as a super admin and approve. On the approval screen, pick its level. For scripts, use **With an API key (Grok API, OpenAI API, scripts)**; the key is shown once, so copy it straight away.
3. Start with **Platform Viewer**. You can raise it later.
   *You'll see:* the agent under **Platform agents**, with its owner, level, calls and last activity.

To change a platform agent's level, click its name, pick the level (for **Custom**, turn on what it may do) and click **Save**. **See every level's tools** opens the Permissions tab. A platform agent stops working as soon as its owner is no longer an active super admin.

## Organization agents and requests

- The **Agents** tab also lists every organization's agents with their level and calls and problems in the last 24 hours. Pick a level in its row and click **Set** to change it (organization levels only).
- Members ask their own admins for more (**Request Org Editor access**, then Org Admin). Organization admins normally decide. You can decide any organization's request too: open the **Requests** tab and click **Approve** or **Deny**. Each decision is in the platform and the organization's audit logs, and the organization sees it as "PubCommand team".
- **Notes deleted by AI agents** (on the Agents tab) lists Brain notes agents deleted in the last 30 days. **Restore** brings a whole batch back.

## See what every level may do

1. Open the **Permissions** tab.
2. Read **The levels** (a plain summary of each), **No agent ever, at any level** and **Pages agents cannot open**.
3. Below is every tool, grouped by app (click a group to open it), with the six levels across the top. A ✓ means the level gets the tool. Organization agents also need the app to be on.

The table is built from the tools themselves, so it is always up to date.

## Switch off the PubCommand MCP in an emergency

Stops every AI agent at once: platform agents and every organization's agents. Super admins only.

1. Open **AI Agents MCP → Agents**.
2. In **Emergency off** at the top, write why under **Why are you switching it off?** The reason is kept in the audit log, so don't include names or email addresses.
3. Tick the box to confirm, then click **Switch off the PubCommand MCP for everyone**.
   *You'll see:* a red banner on every AI Agents MCP tab saying who switched it off, when and why. Every agent call is refused, no one can connect a new agent and no new keys can be made. Organizations see "Switched off by PubCommand" and cannot switch it back on themselves.
4. When it is safe again, click **Switch back on** on the same card.
   *You'll see:* "The PubCommand MCP is switched back on". Every agent works again at once.

Nothing is deleted, so nobody has to reconnect. Each switch is in **Usage → Audit**. Organization admins have their own switch (AI Agents MCP → Settings) that stops only their organization's agents; the console lists the organizations where it is off, and the **MCP Advisor** flags any switch that is off and counts the calls refused.

## Turn on one-click connectors

Organization members connect with the custom connector steps until PubCommand is listed in Claude's and ChatGPT's directories. Once a listing is live:

1. Open the **Connectors** tab.
2. Paste the listing's address in **Claude directory listing** or **ChatGPT app directory listing**.
3. Click **Save listings**.
   *You'll see:* "Live: Add to Claude shown" (or ChatGPT). Every Connect page shows the one-click button at once; no deploy needed. Clear the box to go back to the custom steps only.

**What organization members see** at the bottom shows their Connect page. The **Listing kit** section lists what the directory submission forms ask for (name, icon, the public page `<root>/mcp`, the privacy page `<root>/privacy` and more). The full texts are in `docs/MCP-CONNECTOR-LISTING.md`.

## Check agent health in the MCP Advisor

**Where:** **Admin Settings → AI Models → MCP Advisor** (super admins only).

1. Pick **7 days** or **30 days** at the top.
2. Read the numbers (calls, errors, refused for access, rate-limited, active agents) and **Busiest tools**.
3. **Findings** lists problems with a suggested fix: tools that often fail or are refused, agents that keep hitting "needs permission" (raise their level, or have the owner request one), slow tools, idle or ownerless agents, unused keys and connections, requests waiting, and tools nobody uses.
4. Click **Ask the advisor** for a short AI report: **What to do** (in priority order) and **Risks**. A new report is also written every night. Older ones are under **Earlier reports**.

Platform agents can read the same report themselves.

## Check pages, take screenshots and run QA

Any platform agent can look at the platform the way a user sees it, without changing anything.

- **Look at a page**: "Open Forms for Oxford and tell me what's on it".
- **See it as a role**: "Show me the Settings page as an editor would see it".
- **Take a screenshot**: desktop or phone size, or the whole page.
- **Run a QA check**: page errors, broken links, slow loading, images without a description and fields without a label.

It can check organization pages, public pages (funnels, forms, blogs, websites), the Support pages and custom domains. It does not open the admin console, sign-in pages, accounts or private links.

## What a Platform Admin agent can change

Each change needs a reason and is in the **Audit** page under the agent's name.

- **Menus and logos**: the order of the organizations' left menu, the console's left menu and the dashboard app cards; an app card's picture and name; a menu item's icon; an organization's or brand's logo and color.
- **Publications registry**: add brands, publications and gurus; rename (the old name is kept as another name); change other names, pub codes and publication types; link a brand to a PubCommand brand; move a publication; add or change mailing lists; put gurus on publications; remove a publication (it can be brought back within 12 hours); add, rename or archive publication types; merge a duplicate publisher (try it first as a dry run).
- **Help guides**: publish, rewrite or take down a Support guide. You can do the same with **New tutorial** under **Platform Support**.
- **Organizations**: suspend or resume, change a plan or app access, add a member, run a job.

## Tips

- Give each agent the lowest level that does the job. Platform Viewer is enough for checking pages and answering questions.
- Open the MCP Advisor weekly, or when someone says their agent "has no access".
- Agent call records are kept 180 days, then removed nightly. Advisor reports are kept a year.

## Common questions

| Question | Answer |
| --- | --- |
| Can an agent delete an organization or a user? | No. Those tools don't exist. |
| Can an agent switch the MCP back on itself? | No. Only a person can flip either switch, and agents are refused while it is off. |
| Can an organization admin give an agent a platform level? | No. Organizations only see and pick organization levels. |
| Can a role view let the agent see more than it should? | No. A role view only takes access away. |
| Where do I see what an agent changed? | On its page (**Activity**), and in **Usage → Audit**. |
| Why doesn't the agent see the console in screenshots? | The console needs a staff member's own sign-in, so agents read console data through their tools instead. |
