---
title: Connect an AI assistant to PubCommand
app: ai-agents
category: AI & tools
audience: platform-wide
order: 10
summary: Connect Claude, ChatGPT or GrokBot to PubCommand so it can look things up, draft posts and update records for you. It starts by only reading; an admin decides if it may do more.
---

# Connect an AI assistant to PubCommand

**Who it's for:** everyone (admins decide how much each assistant may do) · **Where:** left menu → **AI Agents MCP**

> **Words to know**
> - **PubCommand MCP**: the connection that lets an AI assistant work in PubCommand. It is made by Agora StealthWorks.
> - **AI agent**: an AI assistant connected to PubCommand. It belongs to you and works in one organization.
> - **Level**: how much an agent may do (see below). Every agent has one.
> - **Connector**: the place in Claude or ChatGPT where you add outside tools.
> - **API key**: a secret code that lets a tool act for you. Treat it like a password.
> - **GrokBot**: PubCommand's name for the Cursor AI editor.

## What it is

The PubCommand MCP lets your own AI assistant (Claude, ChatGPT or GrokBot) work in PubCommand for you. You ask it in plain words, and it reads or changes things in your organization, but only what its level allows.

## When to use it

- You want quick answers from your own data: "How did XAI do this year?", "What's on the calendar next week?"
- You want help with routine work: drafting a post, adding issues to the calendar, building a form.

## Connect your assistant

1. Open **AI Agents MCP** in the left menu and click **Connect an assistant**.
2. Pick your assistant's card:
   - **Claude**: click **Add to Claude** if you see it. Otherwise click **Open Claude connectors**, choose **Add custom connector**, name it **PubCommand MCP**, paste the address (use **Copy address**) and click **Connect**.
   - **ChatGPT**: click **Add to ChatGPT** if you see it. Otherwise open **Settings → Apps & Connectors** in ChatGPT, choose **Create**, name it **PubCommand MCP**, paste the address and pick **OAuth** sign-in. (Some plans need **Developer mode** turned on first, under Advanced settings.)
   - **GrokBot**: click **Add to GrokBot**. A page opens and asks to open GrokBot: confirm, and GrokBot asks you to sign in. If nothing opens, click **Or open GrokBot directly**, or follow **If GrokBot doesn't open** on the card: in GrokBot open **Settings → MCP**, add a custom MCP server, paste what the card shows and click **Connect**.
3. When asked, **sign in with your PubCommand account**, pick the organization and approve.
   *You'll see:* your agent on the **Agents** tab of AI Agents MCP, at the **Org Viewer** level.

The one-click buttons (**Add to Claude**, **Add to ChatGPT**) appear once PubCommand is listed in those apps. The custom connector steps always work.

**For scripts and API tools** (Grok API, OpenAI API, Claude API): open **Advanced: with an API key** at the bottom of the **Agents** tab, make a key and paste it into the tool. *The key is shown only once*, so copy it straight away.

## The levels

| Level | What the agent can do |
| --- | --- |
| **Org Viewer** | Reads everything your organization has: the Brain, the calendar, Track Record, Reporting, funnels and the other apps. It changes nothing. Every new agent starts here. |
| **Org Editor** | Everything a Viewer does, plus creating, editing and publishing. It can't delete, merge or change settings. |
| **Org Admin** | Everything an Editor does, plus your organization's admin work, including deleting and merging. Each delete or merge needs a reason and can be undone. |
| **Custom** | An admin picks, app by app: **None**, **View**, **Edit** or **Manage**. |

No agent, at any level, can manage AI agents, people, roles, domains, billing or passwords.

Open your agent (click its name) to see in plain words what it **Can** and **Can't** do.

## Ask for more access

1. Open **AI Agents MCP** and click your agent's name.
2. Under **Why does it need more? (optional)**, say what you want it to do (for example "It drafts our Mini-Blog posts").
3. Click **Request Org Editor access**.
   *You'll see:* "You asked for Org Editor". An admin approves or denies it. Once it is an Org Editor, you can ask for Org Admin the same way.

## For admins: decide what agents may do

You need the right to manage AI agents (an organization admin right).

1. **Answer requests**: open **AI Agents MCP → Requests**. Each request shows the agent, who asked, their note and what the agent **could do once approved**. Click **Approve** or **Deny**.
2. **Set a level yourself**: open the agent, pick a level under **Change level** and click **Save level**.
3. **Custom access**: on the agent's page click **Custom access: pick each app**, choose **None**, **View**, **Edit** or **Manage** for each app and click **Save custom access**.
4. **Add an agent for someone else**: on the **Agents** tab, use **Advanced: with an API key** and pick the owner and starting level. When you connect an assistant yourself, the sign-in screen also lets you pick its starting level.
5. **Publishing**: open **AI Agents MCP → Settings** and turn **Allow publishing by AI agents** on or off. When it is off, anything an agent publishes waits in **AI Agents MCP → Approvals** for a person.

## For admins: switch off all AI agents in an emergency

If an agent is doing something it should not, you can stop every AI agent in your organization at once. You need the right to manage AI agents.

1. Open **AI Agents MCP → Settings**.
2. In **Emergency off**, write why under **Why are you switching it off?** The reason is kept in the audit log, so don't include names or email addresses.
3. Tick the box to confirm, then click **Switch off all AI agents**.
   *You'll see:* a red banner on every AI Agents MCP page saying when and why agents were switched off (admins who manage AI agents also see who did it). Every agent is refused straight away, nobody can connect a new one and no new keys can be made.
4. When it is safe again, open **AI Agents MCP → Settings** and click **Switch back on**.
   *You'll see:* "AI agents are switched back on". Every agent works again at once.

Nothing is deleted: agents, keys and connections stay, so nobody has to reconnect. To stop just one agent, pause it on its page instead.

If the card says **Switched off by PubCommand**, PubCommand has switched agents off for a while. They come back on when PubCommand switches them on.

Agents set up before levels existed kept exactly the access they had. They show as **Custom (kept from role …)**. On the agent's page you can click **Switch to this level** to give it a level, or **Edit custom access** to fine-tune it.

In **Settings → Users**, agents show their level. Their access is changed only in AI Agents MCP (click **Manage in AI Agents MCP**).

## What it can do for you

Ask in plain words. Depending on its level, an agent can:

- **Read and answer**: your Brain, the calendar, Track Record, Promo Analyzer, Reporting, list sizes (Pub Size) and these Support guides.
- **Editorial calendar** (Editor): add, edit and move events, issues and promos.
- **ChartBuilder, Forms, Research, Websites, Mini-Blog** (Editor): make and edit charts, forms, research outlines and posts.
- **Live Rooms chat** (Viewer reads, Editor posts): read a room's chat and post as your brand's bot, once an admin saves the bot under **Live Rooms → Bots → Use with AI agents**.
- **Publications** (Admin, or Manage on Publication Setup): add and edit your own publications and their mailing lists. It never sees other organizations' publications.
- **Delete or merge** (Admin only): always with a reason, and it can be undone.

Try asking: "Add Thursday's issue of XAI to the calendar", "How much did our lists grow this month?", or "What are our best promos and why?"

## Tips

- Start with Org Viewer. Ask for Org Editor only when you want it to make things.
- The agent runs on **your own** AI account. PubCommand doesn't charge for it, and agents don't use a seat.
- Every change an agent makes is in your organization's activity log, under the agent's name.
- On Claude Team and Enterprise, an owner can add the connector once for everyone; each person then connects and signs in with their own PubCommand account.
- More about the PubCommand MCP, and its privacy policy, is on the public **PubCommand MCP** page (pubcommand.com/mcp).

## Common questions

| Question | Answer |
| --- | --- |
| The agent says it has no access | Its level doesn't allow that. Open the agent to see what it **Can** do, then ask for more access. |
| Who decides my request? | An admin of your organization who manages AI agents. They see it under **AI Agents MCP → Requests**. |
| The agent stopped working | Its owner may have left the organization, the agent was paused, or AI agents were switched off (a red banner shows in AI Agents MCP). Ask your admin. |
| I lost my API key | Open your agent and make a new key, then replace it in the tool. |
| Can it reach other organizations? | No. It works only in the organization you picked when you signed in. |
