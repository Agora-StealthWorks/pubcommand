---
title: Set up Support Knowledge for your customer support assistant
app: support
category: Apps
audience: platform-wide
order: 150
summary: "Decide what your customer support assistant (for example an ElevenLabs chat or voice agent) may tell your readers, and see what it couldn't answer."
---

# Set up Support Knowledge for your customer support assistant

**Who it's for:** support leads, organization admins · **Where:** left menu → **Support Knowledge** (`/support` in your organization)

This is for **your readers'** support. For help using PubCommand itself, see "Get help in PubCommand".

> **Words to know**
> - **Record**: one customer-safe answer (a product, price, policy or how-to).
> - **Agent**: one support assistant and what it's allowed to talk about.
> - **Gap**: a question the assistant couldn't answer.

## Set it up

1. Open **Support Knowledge**.
   *You'll see:* tabs for **Records**, **Sources**, **Agents** and **Gaps**.
2. Add answers: click **+ New record**, or pull them in from **Sources** (for example, publications and editors from Publication Setup).
3. **Publish** the records you're happy with. Only published records reach an assistant.
4. Open **Agents** and add an agent. Choose what it may talk about and for whom (public or members).
5. Connect ElevenLabs with your API key and push, or download the bundle and upload it by hand.

## Turn support chats into FAQs

1. Open **Sources** and find **FAQ import**.
2. Choose one: upload a file (Word, PDF, Excel, CSV, Markdown or text), paste a Google Doc or Sheet link
   (sharing must be "anyone with the link can view"), or paste the text.
3. Click **Make FAQs**.
   *You'll see:* "Reading the file". After a minute or two, refresh the page to see how many FAQs were made.
4. Click **Review the drafts**, check each answer, and **Publish** the good ones.

Names, emails, phone numbers and card numbers are left out. Questions you already have are skipped.

## Add what an editor said in a promo

1. Open **Sources** and find **Promos**.
2. Search for the promo and click **Add**. Only the promo's words come across, never the analysis or results.
3. Open the new draft, check it, and **Publish** it. Click **Refresh** later if the promo copy changes.

## Fill the gaps

Open **Gaps** to see questions the assistant couldn't answer, most asked first.

- Click **Draft it with AI** to have an answer written from what you already have (your records and your Brain).
  Check the draft, then publish it.
- Click **Write it myself** to write the answer by hand.

## Choose how each agent talks

Open **Agents**, pick an agent, and set:

- **Tone**: Warm, Professional, Upbeat or Calm.
- **Topics it must not discuss**: one per line.
- **How it answers a price question**: for example "{service} is usually {price}. If you're ready to join, you can {signup}."

If your wording sounds like advice or a promise ("you should buy", "risk-free"), you'll get a warning to reword it.
Each agent card shows the last 30 days: how many lookups it made, how often it found an answer, and how many gaps (questions it couldn't answer) it reported.

## Keep answers fresh

Published records that nobody changed or checked for 6 months show **Needs a check**. Pick **Needs a check** in the
status filter to list them. Open one and click **Still correct: mark as checked**, or edit it.

## Good to know

- Internal material is blocked from reaching an assistant.
- Prices come from Publication Setup. They reach your assistant once the publication's **Retail prices** is set to **Confirmed** there (or someone with publish rights confirms the price record here). The order form link goes with them. If you edited a price record here by hand, it keeps your text: unlock it to take Publication Setup's prices again.
- Finance brands: a members-only agent with **Track record** can look up closed trades from the official record on the Track Record page, with the same returns. It can also answer "what closed recently?". Change how in **Agents → Track record lookups**: how many days "recent" covers (0 makes people name a ticker, publication or date), the most trades per answer, and whether it may list best and worst trades (off unless you turn it on). Then push your ElevenLabs agents so they use the new settings.
- If an agent's tools did not reach ElevenLabs (for example the agent key was never pasted), its instructions leave those tools out, and the push tells you which are missing. Paste the key and push again.
- Keep API keys private. They're shown only once.
