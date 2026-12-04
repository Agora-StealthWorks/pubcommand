---
title: Find your way around the platform console (staff)
app: console
category: Platform staff
audience: platform-admin
order: 5
summary: "Manage users, organizations, apps, roles and PubCommand's own emails across the whole platform."
---

# Find your way around the platform console (staff)

**Who it's for:** PubCommand staff · **Where:** the console (`admin.pubcommand.com`)

You only see the pages your staff role allows. Some (Roles & groups, AI Agents MCP, editing emails) are for super admins.

## The menu

The menu starts with a small **Admin Panel:** label. **Admin Settings** is at the bottom by default; staff who manage apps can change the order in **Apps → Menu & icons → Admin console menu**.

- **Organizations** (the console opens here), **Users**, **Domains**, **Apps** (**App settings** and **Menu & icons**), **Roles & groups**
- **Master Brain**: **Brain** and **BrainChat**
- **Promo Analyzer**, **VidRipper**, **Track Record**
- **iSpy**: **Inbox** (every email iSpy received, in two tabs: **From pubs** for publications' own sends, internal and external, and **Affiliate lists**), **Lists** (every list iSpy reads; tick two and **Merge**) and **Settings** (inboxes and routing, mail log, new lists, reports, promos, copies, access, import, providers and alerts)
- **Reporting**: **Sales**, **Pub Size** (each publication's list size) and **Sources**
- **Admin Settings**: **Overview**, **Emails**, **Usage** (with Activity, Audit and Jobs), **AI Models**, **AI Agents MCP** (with a **Permissions** tab), **Changelog**, **Platform Support**

Press **Ctrl + K** (**Cmd + K** on a Mac) and type a page name, such as "Emails", to jump there.

At the bottom of the menu, **Collapse menu** shrinks the menu to two letters in a circle per item (point at one to see its name). Click it again to open the menu; it is remembered on this browser. Dark mode is in **Your settings → Appearance** and follows your account everywhere.

## Find or manage a person

**Users** has two tabs: **People** (customers and staff) and **AI agents** (each agent with its organization, owner, last activity and status).

1. Open **Users → People**.
2. Type in **Search name, email or organization**. Tick **Staff only** or **Disabled or deleted** to narrow it. Deleted accounts are hidden from the list (and the count) unless you tick **Disabled or deleted**.
   The **Organizations** column shows a green **Platform Admin (All)** for super admins and admins, because they can reach every organization. Click **Search** (**Clear** resets).
3. To change a staff member's **Staff role**, pick it in the row and click **Save**.
4. Click a person to see their profile, password, 2FA, sessions and organizations. From there: **Reset 2FA**, **Sign out of all sessions**, **Disable account**, add them to an organization, or change their role there (**Save role**, **Remove**).

### Add staff members

1. Open **Add staff members** above the table.
2. Paste one or more emails (one per line), pick the **Staff role for everyone else**, and click **Add staff**. To give someone a different role, write it after their email: `sam@example.com, Admin`.
   *They get:* a sign-in link by email (good for 7 days). People who already have a password just get the staff role, with no email.

### Invite people to an organization from Users

1. Open **Invite people to an organization** above the table.
2. Paste the emails, then in **Invite to** pick the role under the right organization (roles are listed under each organization's name).
3. To give someone a different role in that organization, write it after their email: `sam@example.com, Admin`.
4. Click **Send invites**. People already in the organization get the new role; everyone else gets a sign-in link.

## Manage an organization

1. Open **Organizations**. Search by name or address. Tabs: **Active** and **Deleted (n)**.
2. Click **Edit** to open its page: plan (**Change plan**) and members (**Save role**, **Remove**, and **Invite people**, which takes one email or a pasted list, with an optional role after each email).
3. **More actions** has the rare tools: **Add me as admin**, **Impersonate** (type a member's email), **Suspend** / **Reactivate**.
4. **Organization logo** on the same page: the organization's own logo (for example The Oxford Group) for light and dark backgrounds, and its **Main color**. It shows on the organization's card on the Home page and on its sign-in page. Choose a file or type a color like `#1f2a44`, then click **Save <organization> branding**. Organization admins can change it too, in **Settings → General**.
   **Brand branding** below it does the same for each brand (for example MTA, The Oxford Club). The organization's menu uses brand logos; the Home card uses a brand logo only when the organization has no logo of its own.
5. **Open org** opens its site in a new tab.
6. **New organization**: name, plan, niche and first admin email, then **Create organization**.

**Delete organization** sits in its own red section at the bottom. Use with care.

## Control apps for everyone

These are in **Apps → App settings**.

- **Turn an app off for everyone**: on its card in **Apps**, click **Turn off for everyone** (and **Turn on for everyone** to undo). No organization can open it while it's off.
- **Change an app's dashboard card**: **Configure** → change **Card name** or **On the dashboard** → **Save**. **Upload image** takes PNG, JPEG or WebP, 2:1, up to 2 MB. Arrows change the order.
- **Choose apps new organizations start with**: **Apps → Defaults by niche** → open a niche → tick apps → **Save … defaults**. A niche without its own list uses **General**. Existing organizations don't change.
- **Change the order of every organization's left menu, or its icons**: **Apps → Menu & icons**. See the tutorial "Set the left menu's order and icons (staff)".

Plans are no longer edited in the console menu (super admins can still change one organization's plan on its page).

## Set platform roles and groups (super admins)

- **Roles**: the roles every organization gets (Owner, Admin, Editor, Copywriter, User, plus any you add, such as Copy Chief).
  1. Set each role's level per app and click **Save** for that app.
  2. **Add or manage platform roles** adds, renames or deletes one. A new role starts with no access.
  Organizations follow these settings until their admins customize an app. They can **Reset to platform default** at any time.
- **Groups**: platform groups give their members extra access in every organization they belong to, only for apps that organization has.
  1. Click **Add group** and open it.
  2. Set its **Apps** and click **Save access**.
  3. Find people and click **Add**.

## Edit PubCommand's own emails

**Admin Settings → Emails** holds the emails PubCommand sends itself: invites, sign-in links and password resets.

1. Pick an email, edit the words and check the preview.
2. In **Body**, use the toolbar like a word processor: **B** for bold, **I** for italic, **Link**, **• List**, and the align buttons to centre a paragraph. **Insert tag…** adds a placeholder such as `{organization}`.
3. Open **Layout (every system email)**:
   - **From name** is the name people see in their inbox. Leave it blank for **PubCommand**.
   - **Content alignment**: pick **Centred** to put the heading, text and button in the middle.
   - **Logo width in the masthead**: 80 to 400 px, 240 by default.
   - Click **Save layout**. **Discard changes** puts back what is saved.
4. Click **Send a test to me** to check it in your inbox before you save.

Tip: "Forgot password" emails always link to the app address (app.pubcommand.com), never the admin console address, even when the request came from the console.

Organizations' own emails are in their **Settings → Email**, not here.

### See every email that went out

1. Go to **Platform Settings → Emails** and click **Sent emails**.
2. Each row shows when it was sent, who it went to, the subject, the organization (or PubCommand), the type, whether it was delivered, and how many times it was opened and clicked.
3. Type a subject or a full email address in **Search**. Pick **PubCommand's own** under **Show** to see only invites, sign-in links and password resets.
4. Click **Older emails** at the bottom to go further back.

Tip: opens and clicks show "—" until the Resend webhook is set up (an engineer adds it once). Opens are a rough guide: some mail apps open every email by themselves.

## Troubleshooting

| What's happening | What to do |
| --- | --- |
| I can't see Roles & groups or AI Agents MCP | They're for super admins. |
| An organization's card on Home has no logo | Open the organization → **Organization logo** and upload one (or ask its admin: **Settings → General**). |
| An organization says an app is missing | Check **Apps** first (is it off for everyone?), then the organization's plan on its **Edit** page, then its own **Settings → Apps** switch. |

## Good to know

- Old links still work: Staff opens **Users** with **Staff only** ticked, and Plans and App cards open **Apps**.
- Every console change is logged in **Admin Settings → Usage → Audit**.
