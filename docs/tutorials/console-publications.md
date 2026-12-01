---
title: "Publications: publishers, brands, publications and gurus (staff)"
app: console
category: Platform staff
audience: platform-admin
order: 22
summary: "Publications (console sidebar) is the one list of publishers, brands, publications and gurus that every app uses. Each one has its own page with its organization, wiki details, emails and promos, and you can edit it right there. Gurus are Editors or Contributors, and Needs mapping lists what still needs a publisher or pub code. Link an organization to its publisher from Organizations."
---

# Publications: publishers, brands, publications and gurus (staff)

**Publications** in the console sidebar is the one place where publishers, brands, publications, lists and gurus are kept. Every app links to these records: the Promo Analyzer, iSpy, the Promo Directory, the Brain and the AI agents. Change something here once and it changes everywhere. You see it if you can manage iSpy.

It has six tabs:

- **Publishers**, **Brands**, **Publications** and **Gurus**: a list of every record, in every feed (FinPub and Health). Click one to open its page.
- **Unlinked promo fields**: promo text that still needs a match.
- **Manage**: the full editor (groups, lists, inboxes, moving and merging).

## When to use it

- You want to see everything about a publisher, a publication or a guru in one place: its organization, wiki details, emails and promos.
- A name, pub code, front-end/back-end, tagline, description or bio is wrong.
- A new organization joined PubCommand and its publications should appear here.
- A promo shows a grey, slanted publisher or guru (not linked yet), and the record is missing here.

## Find a record

1. Click **Publications** → **Publishers** (or **Brands**, **Publications**, **Gurus**).
2. Type in the search box (a name, another name it goes by, or a pub code like TPU).
3. Narrow it down with the filters: **All feeds**, **All publishers**, **Any type** (ours, competitor, affiliate…) and **Linked or not** (to a PubCommand organization).
4. Click **Apply**. Click a row (or a card on your phone) to open its page.

Each page shows:

- the record itself (type, feed, pub code, front-end or back-end);
- for a publisher, its **Linked organization**, with **Open org app** and **Open wiki**;
- its brands, publications, lists and gurus (click any of them to jump to its page);
- for a publication, its **Publication Setup (wiki)** details (tagline, description, frequency, offers, status, editors) and **Open in … wiki**;
- for a guru, the **Bio** from Publication Setup;
- the newest 20 **Emails** iSpy captured (click one to read it) and the newest 20 **Promos**, with how each did and its prediction.

## Edit a record

1. Open the record's page.
2. Click **Edit publisher** (or **Edit brand**, **Edit name, pub code and publication type**, **Edit guru**).
3. Change what you need and click **Save**.

For a publisher, **Also called** lists the other names it goes by, for example the name Reporting's sales data uses ("Oxford Financial Group" for The Oxford Group). Separate names with commas. If you rename a publisher, its old name is kept there.

For a publication, **Edit Publication Setup details** changes the tagline, descriptions, frequency, status, links and offers. For a guru, **Edit bio** changes the title, bios and specialties. These are the organization's own wiki records, not copies: saving here updates its wiki too. The page says so next to the boxes.

Moving a publication to another publisher, merging two records and lists are done on **Manage** (the **Advanced: Manage** link takes you there).

## Link an organization to its publisher

1. Click **Organizations** and open the organization.
2. Find the **Publisher** box.
3. Pick the publisher in **Link to publisher**, or pick **Create a new publisher with this organization's name**.
4. Click **Link to publisher**.

Its brands and all its Publication Setup publications appear under that publisher straight away. The publisher's page shows the organization, and the organization's page shows the publisher. An organization has one publisher: linking another one replaces it. Click **Link and sync** again any time to bring in new publications; **Unlink** removes the link but keeps the publications, and PubCommand will not link it again by itself until you do.

## Set a publication's pub code and front-end or back-end

1. Open the publication's page (**Publications** → **Publications** → the publication).
2. Click **Edit name, pub code and publication type**.
3. Fill in **Pub code** (for example TPU) and pick **Front-end** or **Back-end**.
4. Click **Save publication**.

Every promo linked to that publication now shows that type ("from publication"), unless someone overrode it on the promo.

## Editors and contributors

Every guru on a publication is one of two things:

- **Editor**: the publication's main guru, the person who writes it (for example Mark Skousen on *The Skousen Report*).
- **Contributor**: support staff who sometimes appear in its emails. Contributors have no profile, bio or Brain note.

Where you see them:

- A publication's page lists its **Editors** first (click one to open their page), then its **Contributors** as plain names.
- The **Gurus** list shows editors. Click **Show contributors** to see the people who are only ever contributors. Use **Editor** or **Contributor** at the top to filter by role.
- A guru's page lists each publication with the guru's role there.

To change a role:

1. Open the guru's page (or the publication's page).
2. Next to the publication (or the guru), click **Make editor** or **Make contributor**.

The change is saved straight away and logged. PubCommand never changes a role you set. In **Manage gurus** you can also click **make editor** / **make contributor** next to each publication, or pick **Editor** or **Contributor** when you link a guru to a publication.

## Needs mapping: gurus and publications to check

PubCommand fills in what the data makes clear (a job staff run from **Usage → Jobs**: `publications.auto-map`, which can do a dry run first):

- a guru with no publisher gets the publisher of the publications they are linked to. If they are on several publishers' publications, the one with the most links wins (editor links count double). A tie, or a winner with only one link, is left for you;
- a guru gets a publisher from a short list of well-known editors (for example Joel Litman → Altimetry) when their own links don't say otherwise;
- a contributor becomes the **Editor** of a publication when its Publication Setup record lists them as its editor, when their name is in its title ("The Skousen Report"), or when they are its only guru;
- a publication with no pub code takes the one code its lists use, unless another publication of the same publisher already has it;
- a publication with no pub code takes the product code Reporting's sales data sells it under (for example "BRK - The Oxford Income Letter" gives The Oxford Income Letter the code BRK), when its publisher sold it under one code only and no other publication of that publisher has it;
- a publication with no front-end/back-end takes the one most of its Reporting sales say (FRONTEND or BACKEND).

It never changes something a person set. To see what is left:

1. Click **Publications** → **Gurus** (or **Publications**).
2. Click **Needs mapping**.
3. Each row says **Why** it was left (a tie, too few links, no links, a suggestion its links contradict, a code clash, or its lists and Reporting using different codes), the **Suggestion**, and the evidence: how many links the guru has to each publisher, and their lists (for a publication: the codes its lists use, and the codes and number of sales Reporting has for it).
4. Open the record and fix it: pick the guru's publisher in **Manage gurus**, or set the publication's code with **Edit name, pub code and publication type**.
5. On the **Publications** tab, scroll down for two more lists from Reporting's sales data:
   - **Reporting affiliates with no publisher**: names Reporting uses that match no publisher, with a **Maybe** suggestion and how many sales they have. Click the row to open the suggested publisher, click **Edit publisher**, add the name under **Also called** and click **Save publisher**. PubCommand never adds these names by itself.
   - **Reporting products with no publication**: products whose publisher is known but whose code and name match none of its publications. Add the code or the name (under **Also called**) to the right publication.
6. Run the mapping job again (**Usage → Jobs**). What you added is used straight away.

## Confirm a publisher set by mapping

A guru whose publisher PubCommand filled in shows **Publisher set by mapping: check** on their page (and "(check)" in the Gurus list). These are also on **Needs mapping**.

1. Open the guru's page.
2. If the publisher is right, click **Confirm <publisher>**. If it is wrong, click **Link publications and lists** and pick the right one under **Main publisher**.

Once confirmed (or changed by you), PubCommand never changes it again.

## Review unlinked promo fields

Some promos were saved with typed names that don't match exactly one record here. They wait on **Unlinked promo fields**.

1. Click **Publications** → **Unlinked promo fields**. The number on the tab is how many are waiting.
2. Use the filters at the top to see only **Publishers**, **Publications** or **Gurus**.
3. For each row, pick one:
   - **Link: <name>**: one of the close matches PubCommand found.
   - **Pick… → Link**: any record from the list.
   - **Create in registry**: the record really is missing. Check the name in the box, then click it. A publication or guru is added under the promo's publisher (link the publisher first).
   - **Dismiss**: it is not a real publisher, publication or guru. It won't come back.
4. Click **Link promos now** to have PubCommand try to match every promo again (it also does this every night).

## Tips

- Every record has its own note in the Master Brain, kept up to date by itself. Click **Brain note** on the page to read it. If you edit that note by hand in the Master Brain, PubCommand stops updating it.
- A new name keeps the old one as "also called", so emails and promos that use the old name still match.
- Merging two publishers (on **Manage**, **Merge…**) keeps the duplicate's name as "also called" on the one you keep, and moves its brands, publications, lists, gurus, mail and promos across. The duplicate is removed, not erased. A platform AI agent can do the same merge for you: it shows what would move first.
- PubCommand never adds a publisher, publication or guru by itself from promo text. Only you can.
- Every change here is recorded in the audit log.

## Common questions

**Why don't I see a publication?** Check **All feeds** is picked: Health publications are listed too. If it belongs to one of our organizations, link that organization to its publisher (above).

**Why can't I find a guru in the Gurus list?** They may be a contributor only. Click **Show contributors**.

**Can a guru have two publishers?** No. Each guru has one publisher. A guru who writes for several is mapped to the publisher with the most links.

**Why does a promo still show the old text?** It is not linked yet. Link it on **Unlinked promo fields**, or open the promo and click **Link to Publications**.

**Where did iSpy's Publications and Gurus tabs go?** They are this menu now (the old editor is **Manage**). iSpy keeps its mail tabs (inboxes, routing, mail log, approvals).
