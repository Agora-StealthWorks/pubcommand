---
title: Keep the support guides and changelog up to date (staff)
app: console
category: Platform staff
audience: platform-admin
order: 10
summary: "Write and edit PubCommand's own help guides, decide who sees them, answer unanswered questions, and connect the support chat."
---

# Keep the support guides and changelog up to date (staff)

**Who it's for:** PubCommand staff (changes need super admin) · **Where:** console → **Admin Settings → Platform Support** and **→ Changelog**

> **Words to know**
> - **Guide (tutorial)**: one help article.
> - **Audience**: who may read a guide: **Platform Wide** (everyone), **Org Admin** (organization admins), **Platform Admin** (staff) or **Agents only** (only the support chat agent reads it, like the links guide).
> - **Sync**: copying guides from the code repository into PubCommand.
> - **Access profile**: one support chat agent or AI tool, with the audiences it may read and its key.

## Where guides come from

Guides and changelog entries are written as files in the code repository by the coding team. They copy into PubCommand on every start, every night, and when you click **Re-sync from repo**.

## Write a new guide

1. Open **Admin Settings → Platform Support** and click **New tutorial**.
2. Fill in **Title**, **Link name** (lowercase words joined by hyphens, like `exporting-form-results`) and **Summary** (one plain sentence).
3. Pick the **App / feature**, the **Section**, the **Audience (who can read it)** and its **Order in its section**.
4. Write the guide in **Tutorial (Markdown)** and click **Publish**.
   *You'll see:* the guide live at once for its audience. It has no repository file, so syncing keeps it.

## Edit a guide

1. Open **Admin Settings → Platform Support** and click a guide.
   *You'll see:* its title, summary, app, section, audience, order and text, plus its state: from repo, edited here, repo updated, generated or archived.
2. Edit and save. Your edit is kept when the repository syncs.
3. If the repository version changes later, the guide shows **Repo updated, review**. Choose the repository version, or keep yours. **Drop my edit** goes back to following the repository.

Generated guides (**Which apps each organization has**, **How PubCommand links work**) are rebuilt automatically and can't be edited.

## Take a guide down

1. Open the guide.
2. Click **Take this guide down**.
   *You'll see:* it hidden from everyone, including the support chat. Syncing from the repository leaves it down.
3. To bring it back, click **Restore this guide**.

## Let an AI agent edit guides

A platform AI agent (for example GrokBot connected to the console) can write new guides, rewrite guides and take them down for you.

1. Open **Admin Settings → AI Agents MCP** and open the agent.
2. Set its level to **Platform Admin** and click **Save**.
3. Ask the agent to write a new guide or improve one. It reads the guide, then saves its rewrite, or publishes the new one.
   *You'll see:* the new guide in the list, or the guide's **Last updated** date change. Every change is in the audit log.

## Manage audiences

Open **Audiences** to add, rename, reorder or archive them. An audience that still has guides can't be archived.

## Answer unanswered questions

1. Open **Unanswered questions**. Searches that found nothing are listed, with a count.
2. Write or fix a guide, then mark the question answered with that guide. Or dismiss it.
3. You can also paste in questions you've heard elsewhere.

## Connect the support chat

1. Under **Agents, ElevenLabs & API**, connect the platform's ElevenLabs key (once).
2. Add an access profile, tick the audiences it may read, and paste the ElevenLabs agent ID. Keep **Agents only** ticked: it holds guides only the agent reads, like the links guide.
3. Optional: in **Agent context**, write anything extra the agent should know or do (tone, who it helps, when to send someone to a person). Click **Save**.
4. Click **Push to ElevenLabs**. The agent gets the guides, its tools and its instructions.
5. Under **Chat widget**, paste the agent's embed code and turn it on.
   *Readers will see:* a chat bubble bottom-right on signed-in pages. It only answers from guides they may read, for apps their organization has.

For other AI tools, make a key on a profile and use the read API. Keys are shown once; never paste them in chat or tickets.

## The changelog

**Admin Settings → Changelog** lists changes newest first, with a plain summary, app filters and **Read more**. Everyone else sees the same list on **What's new**.
