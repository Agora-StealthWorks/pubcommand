---
title: The platform console (staff)
app: console
category: Platform staff
audience: platform-admin
order: 5
summary: Find your way around the PubCommand console: users, organizations, apps, roles and groups, and PubCommand's own emails.
---

# The platform console (staff)

## What it is
The **console** (`admin.<root>`) is where PubCommand staff run the whole platform. You only see the pages your staff role allows; some (Roles & groups, AI Agents, editing emails) are for super admins.

## The menu
- **Overview**, **Organizations**, **Users**, **Domains**, **Apps**, **Roles & groups**.
- **Master Brain**: **Brain** and **BrainChat**.
- **Promo Analyzer**, **VidRipper**, **iSpy**, **Track Record**.
- **Platform Settings**: **Overview**, **Emails**, **Usage** (with Activity, Audit and Jobs), **AI Agents**, **Changelog** and **Platform Support**.

Press **Ctrl + K** (**Cmd + K** on a Mac) and type a page name to jump there, for example "BrainChat" or "Emails".

Your picture at the top right opens **Your settings**, **Downloads**, **Support** and **Log out**. The PubCommand logo takes you to the app home page.

## Users
There are two tabs. **People** has every person's account in one table: customers and PubCommand staff. **AI agents** lists every AI agent with its organization, owner, when it was last active and whether it is active, paused or removed; click one to open its account.

In **People**, each row shows the person's picture (or their initials), their organizations with their role in each (for example "Acme · Admin", and "+2 more" when there are more), their staff role, when they were last active and whether the account is active.

1. Open **Users**.
2. Type in **Search name, email or organization**. Tick **Staff only** or **Disabled** to narrow the list. Click **Search**. **Clear** resets it.
3. A staff member's **Staff role** can be changed in the row: pick it and click **Save**.
4. Click a person to see their **Profile**, password, 2FA, sessions and organizations. From there you can **Reset 2FA**, **Sign out of all sessions**, **Disable account**, and add them to an organization. Each organization has its own role list with **Save role** and **Remove**, the same as on the organization's page.

### Add a staff member
1. Open **Add a staff member** above the table.
2. Type their email, pick a staff role and click **Add staff**.
3. They get a sign-in link by email and must set up 2FA before the console opens.

## Organizations
1. Open **Organizations**. Search by name or slug. The **Active** and **Deleted (n)** tabs under the heading split the list.
2. **Edit** opens the organization's console page. Up front: its plan (**Change plan**) and members (**Save role**, **Remove**, **Add member**).
3. Click **More actions** to open the less common tools: **Add me as admin**, **Impersonate** (type a member's email) and **Suspend** / **Reactivate**. It opens by itself when you are not a member yet. **Delete organization** stays in its own red section at the bottom.
4. **Open org** opens the organization's own site in a new tab.
5. **New organization** creates one: name, plan, niche and first admin email, then **Create organization**.

## Apps
**Apps** decides which apps exist for everyone, how their dashboard cards look, and which apps a new organization starts with. Plans are no longer edited here or anywhere else in the console.

### Turn an app off for everyone
1. Open **Apps**.
2. On the app's card, click **Turn off for everyone**. No organization can open it, whatever its plan or switches say. The card shows **Off for everyone**.
3. Click **Turn on for everyone** to bring it back.

### Configure an app's card
1. Open **Configure** on the app.
2. Change the **Card name** or **On the dashboard**, then click **Save**.
3. Choose an image and click **Upload image** (PNG, JPEG or WebP, 2:1, 2 MB at most). **Remove upload** goes back to the default.
4. Use the up and down arrows to change the order.

### Defaults by niche
1. Open **Apps**, then the **Defaults by niche** tab.
2. Open a niche, tick the apps a new organization in that niche starts with, and click **Save … defaults**.
3. A niche without its own list uses **General**. **Use General instead** removes a niche's own list. Existing organizations are not changed.

## Roles & groups
Super admins only.

- **Roles**: the platform roles every organization gets (Owner, Admin, Editor, User, and any you add, such as Copywriter). Set each role's level per app and click **Save** for that app. **Add or manage platform roles** adds, renames or deletes one; a new role starts with no access. Organizations follow these settings until their admins customize an app; they can **Reset to platform default** at any time.
- **Groups**: platform groups give their members extra access in every organization they belong to, only for apps that organization has. Click **Add group**, open it, set its **Apps** and click **Save access**, then find people and click **Add**.

## Emails
**Platform Settings → Emails** holds the emails PubCommand sends itself (invites, sign-in links, password resets).

1. Pick an email, edit the words and look at the preview.
2. Under **Layout (every system email)**, set **Logo width in the masthead** (80 to 400 px, 240 by default) and click **Save logo width**. **Undo** puts back the saved size.
3. Click **Send a test to me** to check it in your inbox before you save.

Organizations' own emails are set up in their **Settings → Email**, not here.

## Tips
- Old links still work: Staff opens **Users** with **Staff only** ticked, and Plans and App cards open **Apps**.
- Every change in the console is in **Platform Settings → Usage → Audit**.

## Common questions
**I cannot see Roles & groups or AI Agents.** They are for super admins.

**An organization says an app is missing.** Check **Apps** first (is it off for everyone?), then the organization's plan on its **Edit** page, then its own **Settings → Apps** switch.
