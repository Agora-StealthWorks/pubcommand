---
title: Support guides and the changelog (staff)
app: console
category: Platform staff
audience: platform-admin
order: 10
summary: How PubCommand staff keep these guides and the changelog current, and connect the support chat.
---

# Support guides and the changelog (staff)

## What it is
In the console, **Platform Settings → Platform Support** manages these guides for every PubCommand user. **Platform Settings → Changelog** lists what changed, newest first (everyone else sees the same list on the **What's new** page).

## Where the words come from
- Guides: `docs/tutorials/<app>.md` in the repository.
- Changelog: `docs/changelog/YYYY-MM-DD-<topic>.md`.
- Both sync on every start and every night. **Re-sync from repo** does it now.

## Edit a guide
1. Open **Platform Settings → Platform Support** in the console and click a guide.
2. Edit and save (super admins). Your edit is kept when the repository syncs.
3. If the file changes later, the guide shows **Repo updated, review**: take the repository version or keep yours.
4. To hide a guide from everyone, click **Take this guide down**. It stays down until you click **Restore this guide**.

### Let an AI agent edit guides
A platform AI agent (for example GrokBot connected to the console) can rewrite guides and take them down for you.
1. In the console, open **Platform Settings → AI Agents** and open the agent.
2. Turn on **Can make admin changes** and save.
3. Ask the agent to improve a guide. It reads the guide, then saves its rewrite. Every change is in the audit log, and the guide's **Last updated** date changes.

## Audiences
Each guide has one audience. **Platform Wide** is for everyone, **Org Admin** for organization admins, **Platform Admin** for PubCommand staff. Super admins can add, rename and archive audiences under **Audiences**.

## Unanswered questions
Searches that found nothing are listed. Write a guide, then mark the question answered.

## Chat and AI tools
1. Under **Agents, ElevenLabs & API**, connect the platform's ElevenLabs key.
2. Add an access profile, tick the audiences it may read, and paste the ElevenLabs agent id. Keep **Agents only** ticked: it holds guides only the agent reads, like the links guide.
3. Optional: write in **Agent context** anything extra the agent should know or do (tone, who it helps, when to send someone to a person). Click **Save**.
4. Click **Push to ElevenLabs**. The agent gets the guides, the tools and its instructions.
5. Under **Chat widget**, paste the agent's embed code and turn it on. Each person's chat only answers from guides they may read, for apps their organization has.

Other AI chat tools: make a key on a profile and use the read API. **Which apps each organization has** is a guide PubCommand writes by itself; it cannot be edited.
