---
title: Add and update your publications
app: pubsetup
category: Apps
audience: org-admin
order: 120
summary: Record each publication once (name, code, editors, prices, branding) so every other app uses the same facts.
---

# Add and update your publications

**Who it's for:** organization admins · **Where:** **Settings → Publications** (`/settings/publication-setup`)

> **Words to know**
> - **Publication**: a newsletter or paid service your brand sells.
> - **Code**: a short key for the publication, such as `WAR`. Send stats are matched to issues by this code.
> - **Dedicated list code**: the code used for its sponsored (dedicated) sends, such as `WARD`.
> - **Editor (guru)**: the expert who writes the publication.

## Why it matters

The Wiki, Calendar, Websites, Promo Analyzer, Track Record, iSpy and the Brain all read publication details from here. Change it once and they all update.

## Add a publication

1. Open **Settings**, then the **Publications** tab.
   *You'll see:* your publications grouped by category (for example "Front-end" and "Back-end"), with **Current** and **Archived** counts, and tabs for **Editors**, **Categories** and **Import**.

2. Click **+ Add publication**.
3. Fill in the required fields: **Name**, **Code** and **Status**. Everything else can wait.
4. Add what you have now. The form is grouped into **Basics**, **Description**, **Pricing**, **Price points and offers**, **Links**, **Sample issues** and **Questions and answers**.
5. Click **Add publication**.
   *You'll see:* the publication in the list.

Tip: the more you fill in (audience, positioning, prices), the better the AI in Promo Analyzer and the Brain understands the publication.

## Set its publishing schedule

The publishing schedule says how often the publication sends. Every send day goes on the Calendar as a planned item, the Calendar's **Editorial Calendar** shows which still need planning, and websites show its frequency ("Weekdays", "Weekly"…).

1. Open the publication and find the **Publishing schedule** card. Click **Set a schedule** (or **Edit**).
2. Under **How often**, pick **Every day** (weekends included), **Daily on weekdays**, **Weekly** (then click the days), **Every other week** (click the days and pick the **First week starting**; empty means this week), **Monthly** (for example "the 2nd Wednesday" or "day 15") or **Custom** (type the dates).
3. Under **On a market holiday**, pick **Skip market holidays**, **Move to the next business day** or **Publish anyway**.
4. Set the **Send time**, how many weeks to **Plan this far ahead** (or tick **Indefinite** to keep it going with no end: the Calendar always has the next 2 weeks of a daily letter, 6 weeks of a weekly one, 3 months of a monthly one), and the **Usual writer** (they are filled in when someone plans an issue).
5. Check **Next issues** on the right, then click **Save schedule**.
   *You'll see:* the schedule on the publication's page, each send day on the Calendar as a planned item (it follows the schedule until someone edits it), and the slots in Calendar → Editorial Calendar.

Tip: the schedule page has three parts: **Issue**, **Update** and **Livestream**. Set an Update or Livestream schedule if the publication also sends updates or holds livestreams on set days; each part saves on its own, and the frequency websites show comes from the Issue part.

Tip: a publication that sends only when there is something to send (alerts) can stay on **No schedule**: the Editorial Calendar shows no slots for it.

Tip: to see and change every publication's schedule for a brand in one list, use **Settings → Calendar → Publishing schedules**. It is the same schedule.

## Add or change its editor

1. Open the **Editors** tab to add an editor and their photo.
2. Open the publication and link the editor, with a role such as **Lead editor** or **Co-editor**.

Editors can also arrive by themselves: every **Editor** of your publisher in the console's Publications list shows up
here (on their publication, when it is here), so you only need to add their photo, title and bio. Contributors (people
who only appear in emails) are not added and are not shown in the Wiki. If you remove an editor from a publication or
archive them, PubCommand does not add them back.

- An editor added from Publications shows on the brand's website once it has a **Short bio**. Until then it is in
  Publication Setup and the Wiki only. Editors you add yourself show on the website as before.
- When a publication had no editors, the first editor added this way (A to Z by name) becomes its **Lead editor** and
  the others **Co-editors**. You can change the roles any time.

## Name, code and Pub type are shared with Publications

Your publication's **Name**, **Code** and **Pub type** are the same everywhere: in Publication Setup and in the
console's **Publications** list that the Promo Model, Reporting and iSpy use.

**Pub type** says what kind of publication it is: **Front-end**, **Back-end**, **Pro**, **Free** and the other types
PubCommand staff list in the console. To change it:

1. Open the publication and click **Edit details**.
2. Under **Basics**, pick the **Pub type** (next to **Category**).
3. Click **Save publication**.
   *You'll see:* the new type next to the publication in the list, the Wiki and the publication's page.

- Pub type decides where the publication sits in the Wiki and on this page, whether your website treats it as a free
  newsletter, and how the Promo Model grades its promos.
- It replaced the old **Tier** field. If a publication had a Tier but no type yet, PubCommand gave it the matching type
  (Free, Front-end or Back-end) overnight.
- If the Pub type is shown as text you can't change, the publication belongs to another organization in Publications:
  ask PubCommand staff. "Not in Publications yet" means staff have not added it to Publications yet.

- When you change the name, code or Pub type here and click **Save publication**, the publication record everywhere
  updates too. The edit form reminds you: "Name, Code and Pub type: shared with Publications (console)".
- If the platform team changes them in **Publications**, you see the new name and code here.
- When a code changes (here or in **Publications**), everything that uses it moves with it: Calendar issues, the
  Calendar's list mappings (which list belongs to which publication) and promos in the Calendar's promo pipeline. You
  don't need to fix any of them by hand.
- If the new code is already used by another publication, it is not changed there, and you see a short message
  after saving.

Editors are matched to the expert (guru) with the same name in Publications. Open an editor to see
**Registry guru:** and the name it was matched to. If it says "not matched yet", ask the platform team to add or
fix the guru in Publications; nothing is created from the editor's name.

- When you remove an editor from a publication, archive the editor, or change their role from **Lead editor** or
  **Co-editor** to another role, Publications is updated the same way. (Links the platform team set by hand stay.)
- If the platform team renames the guru in Publications, the editor's name here changes to match.

## Add retail prices and the order form

Your customer support assistant quotes these, so keep them right.

1. Open the publication and click **Edit details**.
2. Under **Pricing**, fill in **Retail price** (annual), **Unlimited / lifetime price** and **Other retail price** (another tier, for example "Gold - $6,000/yr").
3. Paste the retail **Order form URL**: the page people buy from.
4. Put the terms and guarantee in **Pricing notes**.
5. When the prices are right, set **Retail prices** to **Confirmed**. (Only people who can publish in Support Knowledge can do this. If you change a price without that right, it goes back to **Not confirmed yet** until someone confirms it.)
6. Click **Save publication**.

Tip: support assistants only quote prices that are **Confirmed**. They never quote the **Typical sale price**.

## Control the order on your website

Use the **Categories** tab. Websites list publications by category.

## Connect a publication's SMS list (Integrations)

Each publication has its own SMS account. Funnel SMS forms that pick the publication send their sign-ups there.

1. Open **Integrations** at the top of Publication Setup.
2. Click **Set up** next to the publication.
3. Type the **API address** and **System** your publisher gave you. (The Oxford Group's publications already have these filled in.)
4. Type the publication's **Default list code(s)**, and its source code and campaign name if you have them.
5. Fill in the **Consent defaults**: who the texts come from, the program name, and the privacy and SMS terms links.
6. Tick **Send sign-ups to this publication's SMS system** and click **Save SMS signup**.
   *You'll see:* "Connected" next to the publication.

The status next to each publication tells you where it stands: **Not set up** (nothing entered yet), **Incomplete**
(something entered, but it isn't switched on or is missing something, often the list code) or **Connected**.

## Retire a publication

Archive it. It leaves every picker, but old issues and stats keep it. You can restore it from **Archived**. When you
restore it, it takes the name and code it has in Publications now, in case they changed while it was archived.

## Good to know

- Only admins can open Publication Setup.
- AI agents connected to your organization can add and update publications for you.
- Bulk-add with the **Import** tab.
- Every color box takes a typed hex code as well as the color picker: type `#1D4ED8`, `1d4ed8` or the short `#14d`. A code that isn't a color turns the box red and shows a message; nothing changes until you fix it.

## Troubleshooting

| What's happening | What to do |
| --- | --- |
| A publication is missing from the Calendar or Wiki | Check it's **Current**, not archived. |
| A Track Record or send stats don't match | Check the **Code** and **Dedicated list code** are exactly right. |
| After saving you see "already has the pub code" | Another publication in Publications uses that code. Pick another code or ask the platform team. |
| An editor shows "Registry guru: not matched yet" | The name matches no guru (or more than one) in Publications. Ask the platform team. |
