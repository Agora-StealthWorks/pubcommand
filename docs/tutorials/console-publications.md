---
title: "Publications: publishers, publications and gurus (staff)"
app: console
category: Platform staff
audience: platform-admin
order: 22
summary: "Publications (console sidebar) is the one list of publishers, publications and gurus that every app uses. Edit a name, pub code or front-end/back-end here once and every promo, report and the Brain see it. Unlinked promo fields lists promo text that still needs a match."
---

# Publications: publishers, publications and gurus (staff)

**Publications** in the console sidebar is the one place where publishers, brands, publications, lists and gurus are kept. Every app links to these records: the Promo Analyzer, iSpy, the Promo Directory, the Brain and the AI agents. Change something here once and it changes everywhere. You see it if you can manage iSpy.

It has three tabs: **Publishers & publications**, **Gurus** and **Unlinked promo fields**. (These pages used to be inside iSpy; old links still work.)

## When to use it

- A publication's name, pub code or front-end/back-end is wrong.
- A promo shows a grey, slanted publisher or guru (not linked yet), and the record is missing here.
- You want to check which promo text did not match anything.

## Set a publication's pub code and front-end or back-end

1. Click **Publications** → **Publishers & publications**.
2. Find the publisher (use the search box) and open the publication's **Settings**.
3. Fill in **Pub code** (for example TPU) and pick **Front-end** or **Back-end**.
4. Click **Save publication**.

Every promo linked to that publication now shows that type ("from publication"), unless someone overrode it on the promo.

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

- PubCommand never adds a publisher, publication or guru by itself from promo text. Only you can, here.
- A publication belongs to one publisher. Linking a promo to a publication links its publisher too, and its guru when the publication has only one.
- Every change here is recorded in the audit log.

## Common questions

**Why does a promo still show the old text?** It is not linked yet. Link it here, or open the promo and click **Link to Publications**.

**Where did iSpy's Publications and Gurus tabs go?** They are this menu now. iSpy keeps its mail tabs (inboxes, routing, mail log, approvals).
