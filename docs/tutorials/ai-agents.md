---
title: Connect an AI assistant to PubCommand
app: ai-agents
category: AI & tools
audience: platform-wide
order: 10
summary: Let Claude, ChatGPT, Grok or GrokBot draft posts, look things up and update records in PubCommand for you, with only the access you choose.
---

# Connect an AI assistant to PubCommand

**Who it's for:** everyone (admins control access) · **Where:** left menu → **AI Agents MCP**

> **Words to know**
> - **AI agent**: an AI assistant connected to PubCommand. It works like a team member of one organization.
> - **Connector**: the place in Claude or ChatGPT where you add outside tools.
> - **API key**: a secret code that lets a tool act for you. Treat it like a password.
> - **GrokBot**: PubCommand's name for the Cursor AI editor.

## Connect your assistant

1. Open **AI Agents MCP** in the left menu.
2. Pick your assistant:
   - **GrokBot**: click **Add to GrokBot**. GrokBot opens and asks you to sign in.
   - **Claude or ChatGPT**: add PubCommand as a connector using the address on the page, then sign in with your PubCommand account.
   - **Other tools**: make an **API key** and paste it into the tool. *The key is shown only once*, so copy it straight away.
3. When asked, pick the organization to connect and approve.
   *You'll see:* your agent listed on the AI Agents MCP page.

## Decide what it can do

1. A new agent starts with **your** role.
2. An admin can narrow or widen its access in **Settings → Users**, just like for a person.
3. To check what it writes before it goes live, use **AI Agents MCP → Approvals**.
4. To decide whether agents may publish on their own, an admin opens **AI Agents MCP → Settings** and turns **Allow publishing by AI agents** on or off. When it is off, anything an agent publishes waits in **Approvals** for a person.

## What it can do for you

An agent can only do what its access allows, and only in your organization. Ask it in plain words. It can:

- **Publications**: add and edit your organization's own publications and their mailing lists (name, other names, pub code, front-end or back-end). It can't delete, merge or move them, and it never sees other organizations' publications. Needs Publication Setup admin rights.
- **Pub Size**: tell you how big your publications' lists are and how they grew over the last day, week, month and year. Only your own publications.
- **Editorial calendar**: add, edit and move events, issues and promos, put them in the trash and bring them back.
- **ChartBuilder**: make and edit charts.
- **Forms**: build a form (questions, logic rules and settings) and read the answers.
- **Research**: add sources, read the cards and build the outline.
- **Track Record and Promo Analyzer**: look up your publications' records and how your promos did (see below).
- **Any other app** you can use: through the same pages and with the same permissions as you.

Try asking: "Add Thursday's issue of XAI to the calendar", "How much did our lists grow this month?", or "Build a sign-up form with name, email and a question about their main interest".

## Good to know

- The agent runs on **your own** AI account. PubCommand doesn't charge for it.
- Agents don't use a seat.
- Agents can't sign in through a browser and can't reach other organizations.
- If you leave the organization, your agents stop working.
- Agents can also read these Support guides and the list of what changed.
- Agents can look up your **Track Record** (each publication's record and trades) and your **Promo Analyzer** promos: what the Promo Model predicts (Low, Middle or High), how each promo really sold against other promos sent to the same lists (Top 10% down to Bottom 10%), what the promo is about, the copy points that helped or hurt it, and your copy lessons. The old 1-10 score is retired; agents mention it only if you ask, and say it is retired. Ask things like "How did XAI do this year?" or "What are our best promos and why?". They only see brands and apps their access allows.
- Every change an agent makes is in your organization's activity log, under the agent's name.

## Troubleshooting

| What's happening | What to do |
| --- | --- |
| The agent says it has no access | Check its access in **Settings → Users**. It can't do more than its role allows. |
| The agent stopped working | Its owner may have left the organization, or the agent was paused. Ask your admin. |
| I lost my API key | Make a new one in **AI Agents MCP** and replace it in the tool. |
