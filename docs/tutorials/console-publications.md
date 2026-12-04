---
title: "Publications: publishers, brands, publications and gurus (staff)"
app: console
category: Platform staff
audience: platform-admin
order: 22
summary: "Publications (console sidebar) is the one list of publishers, brands, publications and gurus every app uses. Each has its own page, and a new publication of ours goes straight into its organization's wiki. Add with + Add, remove several at once (with Undo), merge duplicates with Merge, and see what needs a publisher or pub code in Needs mapping."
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

## Add a publisher, brand, publication or guru

You can add a record straight from its list, without going into **Manage**.

1. Click **Publications** → **Publishers** (or **Brands**, **Publications**, **Gurus**).
2. Click **+ Add publisher** (or **+ Add brand**, **+ Add publication**, **+ Add guru**) at the top right.
3. Fill in the few boxes:
   - **Publisher**: its name, **Type** (ours, competitor, affiliate…), **Feed** and, if it is one of ours, its **Linked organization**.
   - **Brand**: its name and its **Publisher**.
   - **Publication**: its name, its **Publisher** (required), its **Brand** (optional), its **Pub code**, **Publication type** (front-end, back-end, Pro or Supplement) and its **Editor** (optional; only editors are listed).
   - **Guru**: their name, their **Publisher** (required: a guru has one publisher) and the publications they are **Editor of** (optional).
4. Click **Add publisher** (or **Add brand**, **Add publication**, **Add guru**).

You land on the new record's page. A new publication of **one of our publishers** (one linked to a PubCommand organization) also gets its own **Publication Setup** record in that organization straight away, so it shows up in the organization's **Wiki** and in **VidRipper**'s Publication list. For that it needs a **Pub code** and a brand (its own brand, the publisher's linked brand, or the organization's only brand). The green message says **Added to the organization's Publication Setup and wiki.** If something is missing it tells you what to add (for example "Add a pub code ..."); add it and save again. If the organization already has a Publication Setup record with the same pub code or name, the two are linked instead of making a second one. If that record has the same name but a **different** pub code, nothing is linked and the message says so: fix the code on one side (or use **Merge**) and save again.

If a record with the same name, or another name it goes by, already exists, nothing is added: you see **Already exists:** with a link to it. A pub code that another publication of the same publisher already has is refused too.

The same check runs when you add a new publisher, group, brand or guru from **Manage**: if one with that name (or one of the "also called" names you typed) already exists, nothing is added and a red message names the existing one, for example "The publisher Banyan Hill already exists. Open it instead of adding another." Open that record and edit it instead. Editing a record that already exists is not checked this way.

A new **brand** of one of our publishers becomes a brand of that organization too, so it shows in the organization's **Settings → Brands** and its apps. If the organization already has a brand with that name, the two are linked instead of making a second one. The green message says **added to its organization's brands** (or **linked to its organization's brand**). Brands added before this worked are picked up when you link or save the publisher, and every night.

It works the other way too. A brand the organization adds in its **Settings → Brands** appears under its publisher here. Renaming a brand on either side renames the other, and the old name is kept as an alias. If the organization removes a brand, the brand here stays but is no longer linked, and PubCommand does not add it back. If you unlink a brand on purpose (**Edit brand** → no PubCommand brand), it stays unlinked until you link it again. A brand linked to an organization's brand can't be removed here: unlink it first. Changing a publisher's organization in **Manage** works like **Link and sync** and **Unlink**.

## Remove several records at once

1. Open **Publications**, **Gurus**, **Publishers** or **Brands**.
2. Tick the box next to each one you want to remove, or tick **Select all on this page** (it picks every row you can see, so use the search and filters first).
3. A bar appears at the bottom of the screen. Click **Remove N selected**.
4. Read what will happen, then click **Yes, remove N …** (or **Cancel**).

What removing does:

- **Publications** and **publishers** are taken out of the lists and pickers. **Gurus** are marked ignored. **Brands** are taken out and their publications stay, without a brand.
- Nothing is erased for good, and nothing else is removed with them.
- Promos linked to a removed publication, publisher or guru stay, but lose that link. They show up again in **Unlinked promo fields**, so you can link them to the right record.
- A publisher that still has publications, brands, lists or gurus is skipped: remove or move its publications first. A publisher linked to a PubCommand organization is skipped too: unlink it first. (A link to an organization that was permanently deleted does not count.)
- A removed guru's Publication Setup editors are no longer linked to it. **Undo** links them again.
- If the records have too many linked promos to undo safely, nothing is removed and you are asked to remove fewer at a time.
- **Remove** on a publication in **Manage** does exactly the same thing.

**Undo:** right after removing, the green message has an **Undo** link. Click it to bring the same records back, with their promo links. It works for 12 hours, for the person who removed them, once. If someone added a new record with the same name or pub code in the meantime, that one record stays removed and the message says why (for example "XAI now belongs to …"), so you never end up with two.

To bring back a guru later, open **Manage gurus**, find them and untick **Ignored**.

## Merge duplicates

When the same publisher, brand, publication or guru is in the list twice, merge them into one.

1. Open **Publishers**, **Brands**, **Publications** or **Gurus** and search for the name.
2. Tick the box next to each copy (two or more).
3. In the bar at the bottom of the screen, click **Merge N…**. A popup opens.
4. Under **Which one do you keep?**, pick the record to keep. PubCommand suggests one (marked "suggested"): the one linked to an organization, a PubCommand brand or a Publication Setup record, otherwise the one with the most promos and emails. Each row shows its key facts and what it has (publications, gurus, emails, promos).
5. Read **These move into …**: how many publications, lists, gurus, emails and promos move across, and the other names the kept record will also go by.
6. If a yellow box asks you to tick it (for example, publications under different publishers), read it and tick it.
7. Click **Merge into …**.

What merging does:

- Everything linked to the others moves to the one you keep: publications, lists, gurus, emails, inboxes and promos.
- The others' names are kept as **Also called** on the one you keep, so emails and promo text that use them still match.
- The others are removed, not erased. **Merges can't be undone** from the page; if you merged the wrong ones, ask the platform team to recover them by hand.
- They are merged one at a time. If one can't be merged, it stops there and the message says which one and why; the ones before it are already merged.

The rules:

- **Every type**: records of different feeds (FinPub and Health) can't be merged. The rules are checked again just before each one is merged, so if something changed after you opened the popup, it stops with the reason.
- **Publishers**: publishers linked to two different organizations can't be merged. If one is linked to an organization, keep that one. A publishing group and a publisher can't be merged.
- **Brands**: only brands of the same publisher can be merged, and never two brands linked to different PubCommand brands. To empty a brand into one under another publisher, use **Move a brand's publications to another brand** (below).
- **Publications**: two publications linked to different Publication Setup records, different organizations or different PubCommand brands are two real publications and can't be merged. Publications under different publishers can be merged after you tick the box: their lists, mail and promos move to the kept one's publisher. The kept publication keeps its pub code (it takes another's only if it has none); the popup lists codes that are not kept.
- **Gurus**: only gurus of the same feed (FinPub or Health). If both were on the same publication, the **Editor** role wins over Contributor. The kept guru keeps its publisher, or takes the other's if it has none. Publication Setup editors linked to the others are linked to the one you keep.
- **Brands folding together**: the kept brand's publications take its PubCommand brand and organization.
- The same rules apply to the merges on **Manage** and to AI agents that merge publishers.

Lists are merged in **iSpy → Lists** (below).

## Move a brand's publications to another brand

Use this when a brand's publications belong under another brand (for example, a brand that was folded into another one). It works across publishers too.

1. Open **Brands**, search for the brand and open it.
2. Click **Move publications to another brand (N)**.
3. Under **New brand**, pick the brand. Each brand shows its publisher in brackets.
4. Leave **Then remove … and keep its name as another name of the new brand** ticked if the old brand should disappear (most of the time).
5. Tick **Yes, move all N publications and their lists, emails and promos**.
6. Click **Move N publications**.

What it does:

- Every publication of the brand moves to the brand you picked, with its lists, emails, inboxes and promos. If the new brand is under another publisher, they move to that publisher too.
- Each publication keeps its name, pub code and Publication Setup record. If its Publication Setup record is in another PubCommand brand of the same organization, the record moves too, with its issues, send-stat lists, calendar promos, testimonials, Track Record service, its editors (when they edit nothing else) and its notes in the brand's Brain. If the new brand isn't linked to a PubCommand brand yet, it is linked to the organization's brand with the same name when there is exactly one.
- With **Then remove …** ticked and everything moved, the old brand is removed and its name becomes an **Also called** name of the new brand. Reporting's Affiliate, promos and the Brain then show the new brand wherever the old name appears, including sales sheets that still use it. You land on the new brand's page.
- Unticked (or if some publications could not move), the old brand stays. A brand with no publications shows **Fold into another brand** instead: pick the brand and click **Fold … in** to do the same later.
- A brand of a PubCommand organization is one record with its organization brand: folding it into another brand of the same organization also moves its Publication Setup publications, Brain notes and editors, and removes its organization brand. If that organization brand still has other things (forms, websites, promos, members limited to it…), the message lists them: move or remove them in the organization first.
- The green message says how many moved and names any that didn't, with the reason. Possible reasons: its **Publication Setup** record is in another organization, the new brand has no PubCommand brand (pick one under **Edit brand** and move again), or its pub code is already used under the new publisher or brand.

## Merge duplicate lists (iSpy → Lists)

1. Click **iSpy** → **Lists**.
2. Search for the list (its name, publication, publisher or pub code) and click **Apply**.
3. Tick the copies of the same list (two or more) and click **Merge N…**.
4. Pick the list to keep. The popup shows each list's emails, inboxes, routing rules, promo sightings and gurus, and what moves into the one you keep.
5. If the lists are in different publications, tick the box: their mail, inboxes and rules move to the kept list's publication.
6. Click **Merge into …**.

The kept list takes the others' names as **Other names (synonyms)**, and their Publication Setup link and pub codes when it has none. Lists linked to two different Publication Setup records can't be merged.

## Edit a record

1. Open the record's page.
2. Click **Edit publisher** (or **Edit brand**, **Edit name, pub code and publication type**, **Edit guru**).
3. Change what you need and click **Save**.

If you rename a guru, the organization's Publication Setup editors linked to that guru take the new name too.

For a publisher, **Also called** lists the other names it goes by, for example the name Reporting's sales data uses ("Oxford Financial Group" for The Oxford Group). Separate names with commas. If you rename a publisher, its old name is kept there.

For a publication, **Edit Publication Setup details** changes the tagline, descriptions, status, links and offers. Frequency is shown but follows the publishing schedule, set in the organization's Publication Setup. For a guru, **Edit bio** changes the title, bios and specialties. These are the organization's own wiki records, not copies: saving here updates its wiki too. The page says so next to the boxes.

Moving a publication to another publisher and editing lists are done on **Manage** (the **Advanced: Manage** link takes you there). Merging is done from the lists (above).

## Link an organization to its publisher

1. Click **Organizations** and open the organization.
2. Find the **Publisher** box.
3. Pick the publisher in **Link to publisher**, or pick **Create a new publisher with this organization's name**.
4. Click **Link to publisher**.

Its brands and all its Publication Setup publications appear under that publisher straight away. It works the other way too: the publisher's publications that are already in Publications get their Publication Setup record (so they show in the organization's wiki), however old they are. Each one needs a **Pub code** and a **brand**; the green message lists any that are missing one. Add it and click **Link and sync** again. The publisher's page shows the organization, and the organization's page shows the publisher. An organization has one publisher: linking another one replaces it. Click **Link and sync** again any time to bring in new publications; **Unlink** removes the link but keeps the publications, and PubCommand will not link it again by itself until you do.

Linking also brings the publisher's **editors** into the organization's Publication Setup and wiki. Every guru who is an **Editor** of one of the publisher's publications (or a guru of the publisher with no publications yet) gets an editor there:

- in the brand of the publication they edit, and put on that publication (**Lead editor** if they are its only editor, otherwise **Co-editor**);
- if none of their publications is in Publication Setup yet, they still get an editor, without a publication, in their publication's brand, the brand with the publisher's name, or the organization's first brand.

**Contributors are never added.** If the organization already has an editor with the same name, that editor is used (no duplicate). The green message says how many editor gurus the publisher has, how many editors were added, how many were put on publications and how many contributors were skipped. Bios and titles are left for the organization to fill in.

## Set a publication's pub code and publication type

1. Open the publication's page (**Publications** → **Publications** → the publication).
2. Click **Edit name, pub code and publication type**.
3. Fill in **Pub code** (for example TPU) and pick its **Publication type** (for example **Front-end**, **Back-end**, **Pro** or **Supplement**). Supplements are products too: add a supplement as a publication of its brand and pick **Supplement**.
4. Click **Save publication**.

Every promo linked to that publication now shows that type ("from publication"), unless someone overrode it on the promo. A **Pro** publication's promos are kept apart: they are never graded as front-end or back-end, and show "Not graded yet: Pro is its own group".

## Give a group more than one niche

A publishing group can publish in more than one niche. Agora, for example, has financial publishers and health ones (MAHA Movie, NewMarket Health).

1. Open **Publications** → **Manage**.
2. Find the group and click its **Settings** (or click **+ Group** to add one).
3. Under **Niches**, tick every niche it publishes in: **FinPub**, **Health** or both.
4. Click **Save group**.

The group now shows on both the **FinPub** and the **Health** tabs of **Manage**, so you can put publishers of either niche in it (a publisher's **Settings** → **In group**). Each publisher keeps its own niche: in Reporting, MAHA Movie's sales count as Health and Agora's financial publishers stay Financial.

## Publication types

The list of types a publication can have is the same for every organization. You change it in one place.

**Where:** console sidebar → **Admin Settings** → **Publication types** (there is also a link at the top of **Publications**).

Each publication picks one of these types. Pickers list them in this order. In the wiki, a type other than Front-end or Back-end gets its own section after the type listed above it.

1. **Add a type:** under **Add a type**, type a **Name** (for example "Pro"), choose **Graded by the Promo Model as**, and click **Add type**.
2. **Rename a type:** click **Edit** under the type, change its **Name** and click **Save**. Every page shows the new name within a minute.
3. **Choose how promos are graded:** click **Edit**, then pick **Front-end** or **Back-end** (its promos are compared with that group), **Separate (not graded yet)** (its promos are kept apart), or **Never graded**. Click **Save**. Only Front-end and Back-end promos get a grade today. The promos of its publications are re-graded at once.
4. **Change the order:** use **↑** and **↓**.
5. **Archive a type:** click **Archive**. It is no longer offered for other publications. Publications that already have it keep it, and you see how many.
6. **Bring one back:** under **Archived**, click **Restore**.

Tips:
- **Front-end** and **Back-end** can be renamed and moved, but not archived, and their grading is fixed: they are the Promo Model's two groups.
- **Supplement** is for supplements and other health products. Like Pro, its promos are kept apart and not graded yet.
- **Pro** is its own type, graded **Separate (not graded yet)**. Pro promos are never counted as front-end or back-end, and the Promo Model does not grade them yet: their promo page says "Not graded yet" and the Promo Directory shows **Not graded**.
- To use this page you need access to **Publications**.
- In each organization's **Wiki**, every type gets its own section (Front-end, Back-end, Pro…).
- Every change is recorded in the audit log.

## Editors and contributors

Every guru on a publication is one of two things:

- **Editor**: the publication's main guru, the person who writes it (for example Mark Skousen on *The Skousen Report*).
- **Contributor**: support staff who sometimes appear in its emails. They are only used to work out who an email is from. **Contributors do not count as gurus**: they are left out of every guru count and list, and they have no profile, bio or Brain note.

Where you see them:

- A publication's page lists its **Editors**. Its contributors sit folded under one line, **Email-only contributors (N)**: click it to see them.
- The **Gurus** list and its total show editors only. Click **Show email-only contributors** to see the people who are only ever contributors.
- A guru's page lists the publications they are **Editor of**, and folds the rest under **Email-only contributor on (N)**.
- The **Publications** list has an **Editor** column: the publication's main editor (the lead editor in Publication Setup, else another editor). Contributors never count, so it shows a dash when no editor is linked.
- The guru numbers on the Publishers and Brands lists count editors only.

To change a role:

1. Open the guru's page (or the publication's page).
2. Next to the publication (or the guru), click **Make editor** or **Make contributor**.

The change is saved straight away and logged. PubCommand never changes a role you set. When you make a guru an **Editor** of one of our publishers' publications, the guru also appears as an editor in that organization's Publication Setup and wiki (on the publication, if it has a Publication Setup record). The green message says so. In **Manage gurus** you can also click **make editor** / **make contributor** next to each publication, or pick **Editor** or **Contributor** when you link a guru to a publication.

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
4. Click **Re-check all** to have PubCommand look at every waiting row again. Rows that now match one record are linked and leave the list. PubCommand also does this every night.
5. Click **Link promos now** to have PubCommand try to match every promo again (it also does this every night).

**What links by itself:**

- A **brand's name** links to that brand's publisher. For example "Money and Markets" links to its publisher, as long as Money and Markets is a brand here.
- An **old publisher name** links to the publisher it became. This covers a renamed publisher, a publisher merged into another, and a publisher you turned into a brand with **Make it a brand of**.
- When you add or rename a publisher or brand (or give it another name under **Also called**), rows with that name are checked right away.
- A promo whose links someone set by hand is never changed. If a name could mean two different publishers, the row stays for you to pick.

## Tips

- Every record has its own note in the Master Brain, kept up to date by itself. Click **Brain note** on the page to read it. If you edit that note by hand in the Master Brain, PubCommand stops updating it.
- A new name keeps the old one as "also called", so emails and promos that use the old name still match.
- Merging (tick the rows, **Merge N…**, or **Merge…** on **Manage**) keeps the duplicate's name as "also called" on the one you keep, and moves everything linked to it across. The duplicate is removed, not erased. A platform AI agent can merge two publishers for you too: it shows what would move first.
- PubCommand never adds a publisher, publication or guru by itself from promo text. Only you can.
- Every change here is recorded in the audit log.

## Common questions

**I added a publication but it is not in the organization's Wiki or in VidRipper.** Open it and check it has a **Pub code**, a brand, and that its publisher is linked to the organization. Then click **Edit name, pub code and publication type** and **Save publication**: it gets its Publication Setup record right away. Publications added in the last 14 days are also picked up every night.

**Where did the other names ("also ...") under each publication go?** The Publications list no longer shows them, to keep it short. They are still on the publication's page (**Also called**), and searching for one still finds the publication.

**Why don't I see a publication?** Check **All feeds** is picked: Health publications are listed too. If it belongs to one of our organizations, link that organization to its publisher (above).

**Why can't I find a guru in the Gurus list?** They may be a contributor only (click **Show email-only contributors**), or they were removed (find them in **Manage gurus**).

**I added a brand but the organization doesn't have it.** Check that its publisher is linked to the organization (the publisher's page shows it). Saving the publisher, or **Link and sync** on the organization, adds any missing brands right away; it also happens every night.

**I removed the wrong records. Can I get them back?** Yes: click **Undo** in the green message right after (within 12 hours). Later, a guru comes back from **Manage gurus** (untick **Ignored**); a publication, publisher or brand is kept in the database and the audit log, so the platform team can restore it.

**Can a guru have two publishers?** No. Each guru has one publisher. A guru who writes for several is mapped to the publisher with the most links.

**A row on Unlinked promo fields is a brand's name. What do I do?** Make sure the brand exists under its publisher (**Publications** → **Brands**, or **+ Add** → **Brand**). The row links by itself within a moment. Or click **Re-check all**.

**Why does a promo still show the old text?** It is not linked yet. Link it on **Unlinked promo fields**, or open the promo and click **Link to Publications**.

**Where did iSpy's Publications and Gurus tabs go?** They are this menu now (the old editor is **Manage**). iSpy keeps its mail tabs (inboxes, routing, mail log, lists, approvals).

**I merged the wrong records. Can I undo it?** Not from the page: merges can't be undone. The merged records are kept as removed records (gurus as ignored), so the platform team can recover them by hand.
