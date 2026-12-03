---
title: "Connect and control platform AI agents (staff)"
app: console
category: Platform staff
audience: platform-admin
order: 45
summary: "Connect an AI assistant to the whole platform, see exactly what every kind of agent may do, and let it check pages, take screenshots, arrange menus and write help guides."
---

# Connect and control platform AI agents (staff)

**Who it's for:** super admins · **Where:** the console, **Admin Settings → AI Agents MCP**

> **Words to know**
> - **Platform agent**: an AI assistant (GrokBot, Claude, ChatGPT or a script) that belongs to a super admin and works on the whole platform.
> - **Organization agent**: an AI assistant connected to one organization. It works like a member of that organization.
> - **Can make admin changes**: the switch that lets a platform agent change things. Without it, it only reads.
> - **Tool**: one thing an agent can do, such as "list publications" or "take a screenshot".

## Connect a platform agent

1. Open **Admin Settings → AI Agents MCP**.
2. Under **Connect a platform AI agent**, pick **Log in (GrokBot, Claude, ChatGPT)** or **With an API key (Grok API, OpenAI API, scripts)**. An API key is shown once; copy it straight away.
3. Leave **Can make admin changes** off unless the agent needs to change things. You can turn it on later.
   *You'll see:* the agent under **Platform agents**, with its owner, calls and last activity.

## See what every agent may do

1. Open **Admin Settings → AI Agents MCP** and click the **Permissions** tab.
2. The page has three parts:
   - **Organization agent**: every tool, grouped by app, with the permission a person would need in **Needs**.
   - **Platform agent (read only)**: what a platform agent can read.
   - **Platform agent with "Can make admin changes"**: the changes it can make, and what is always left out (deleting organizations or users, passwords, 2FA, impersonation, staff and domains).
3. Each tool is marked **Reads** or **Changes**.

The list is read from the tools themselves, so it is always up to date.

## Check pages, take screenshots and run QA

Any platform agent can look at the platform the way a user sees it. It can't change anything while doing this.

- **Look at a page**: ask "Open Forms for Oxford and tell me what's on it".
- **See it as a role**: ask "Show me the Settings page as an editor would see it". The agent sees only what that role sees.
- **Take a screenshot**: on a desktop or phone-sized screen, or the whole page.
- **Run a QA check**: the agent reports page errors, broken links, slow loading, images without a description and fields without a label.

It can check organization pages, public pages (funnels, forms, blogs, websites), the Support pages and custom domains. It does not open the admin console, sign-in pages, accounts or private links.

## Arrange menus, images and logos

With **Can make admin changes** on, a platform agent can:

- Change the order of the organizations' left menu, the console's left menu and the app cards on the dashboard.
- Change an app card's picture and name, and a menu item's round icon (light and dark).
- Change an organization's or a brand's logo and color.

Each change needs a reason and is in the **Audit** page under the agent's name, just like your own changes in **Apps → Menu & icons** or **Organizations**.

## Fix the Publications registry

With **Can make admin changes** on, a platform agent can work in **Publications** the way you do:

- Add a publisher's brand, a publication or a guru.
- Rename a publisher, brand, publication or guru. The old name is kept as another name it goes by.
- Change other names (aliases), a publication's pub code and its type (any type from **Admin Settings → Publication types**, such as Free or Pro).
- Link a brand to a PubCommand brand, or unlink it.
- Move a publication to another publisher or brand, or link it to its Publication Setup record.
- Add or change a mailing list, and put a guru on a publication (or take them off).
- Remove a publication. It can be brought back within 12 hours.
- Add, rename or archive publication types.

Each change needs a reason and shows in the **Audit** page under the agent's name. Merging records stays with you.

## Write help guides

With **Can make admin changes** on, a platform agent can publish a new Support guide, rewrite one, or take one down. New guides are live at once for the audience it picks. You can do the same yourself with **New tutorial** under **Platform Support**.

## Tips

- Give each agent the least access it needs. Read only is enough for checking pages and answering questions.
- Ask the agent to "run QA" on a page after a change goes live.
- Organization agents can also manage their own publications and lists, read list sizes for their own publications, and use the calendar, ChartBuilder, Forms and Research. The **Permissions** tab shows exactly what each needs.

## Common questions

| Question | Answer |
| --- | --- |
| Can an agent delete an organization or a user? | No. Those tools don't exist. |
| Can a role view let the agent see more than it should? | No. A role view only takes access away. |
| Where do I see what an agent changed? | On its row under **Platform agents** (**Activity**), and in **Usage → Audit**. |
| Why doesn't the agent see the console in screenshots? | The console needs a staff member's own sign-in, so agents read console data through their tools instead. |
