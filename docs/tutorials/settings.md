---
title: "Manage your team: people, roles, groups and apps"
app: settings
category: Settings
audience: org-admin
order: 10
summary: Invite teammates, decide what each person can do, and turn apps on or off for your organization.
---

# Manage your team: people, roles, groups and apps

**Who it's for:** organization admins · **Where:** left menu → **Settings** (`/settings`)

> **Words to know**
> - **Role**: a named set of permissions (Owner, Admin, Editor, User, or one you make).
> - **Access level** for an app: **No access**, **View** (look only), **Edit** (also add and change things) or **Manage** (also the app's admin tools).
> - **Group**: a set of people who all get the same extra app access, on top of their role.
> - **Platform role**: a role PubCommand sets up for every organization. You can adjust it for your team.

## What's in Settings

*You'll see these tabs across the top:* **General**, **Users**, **Roles & access**, **Brands**, **Publications**, **Apps**, **Domains**, **Email**, **Activity**.

## Invite people (one or many)

1. Open **Settings → Users**. Find **Invite people** at the top.
2. In **Email addresses**, type or paste one email per line (commas work too). You can paste up to 50 at a time, even straight from your email program ("Pat Lee <pat@example.com>").
3. Pick the **Role for everyone else**. (It starts on **User**, which is read-only.)
4. Want someone to get a different role? Write it after their email on their own line, like `sam@example.com, Admin`.
5. Click **Send invites**.
   *You'll see:* a message saying who was invited, and who wasn't and why (for example "Already a member", "No role called…" or "No open seats on your plan").
   *They get:* an email with their own sign-in link. It works once and stays good for 7 days. They click **Continue**, then choose their own password.

## Change what one person can do

1. Open **Settings → Users** and click the person.
2. Change their role, or give or remove access to single apps.
3. Save.

A person's own app access always wins over their role and groups.

## Give someone a Live Rooms chat role

1. Open **Settings → Users** and click the person.
2. Under **Live Rooms chat role**, pick **Moderator**, **Host**, **Admin**, **Guest expert** or **None**.
3. Optionally type a **Chat label** (like "Publisher"), shown on their messages instead of the role. Press **Save chat role**. They can now sign in to your live rooms' chat as staff. Someone tied to one brand gets the role in that brand's rooms only.

## Let people sign themselves up (optional)

**Settings → Users** also has a **Registration page**. When you click **Open registration page**, anyone with the link can create an account and join as **User** (read-only), up to your seat limit. Change their role afterwards. It's **Closed** until you open it.

## Set what each role can do

1. Open **Settings → Roles & access**.
   *You'll see:* one table per app, with a column per role.
2. In an app's table, pick a level for each role: **No access**, **View**, **Edit** or **Manage**. For fine control, open **Advanced: each permission**.
3. Click that app's save button (for example **Save Forms**).

**About platform roles.** Owner, Admin, Editor and User come from PubCommand. Each shows either:
- **Platform default**: it follows PubCommand's settings.
- **Customized here**: someone in your organization changed it, so it no longer follows PubCommand for that app.

To undo your changes, open **Platform roles**, find the role and click **Reset to platform default**.

**Make your own role.** Open **Add or manage roles**, type a role name, choose the whole organization or one brand, and click **Add role**. It starts with no access, so set it in the tables. You can rename or delete your own roles, but not platform roles. The Owner always has everything.

## Give a group of people the same extra access

1. Open **Settings → Roles & access**, then the **Groups** tab.
2. Type a group name (for example "Copywriters") and, if you like, what it's for. Click **Add group**.
3. Click the group to open it.
4. Under **Apps**, pick a level for each app and click **Save access**. Only apps your organization has are listed.
5. Under **Members**, choose a person and click **Add to group**. **Remove** takes someone out.
6. To rename or delete it, use **Rename or delete**.

**Platform groups** are set by PubCommand for people in several organizations. You can see them but not change them.

## Turn an app on or off

1. Open **Settings → Apps**.
   *You'll see:* a card for every app with a short description. Some say "Shows for finance brands only".
2. Switch the app on or off.

Turning an app off hides it but **keeps its data**.

## The other tabs

- **General**: the organization's name (**Display name**: changing it renames the organization everywhere, including the menus), timezone, support email, your **Organization logo**, **Promo sharing** (see below) and your web address (subdomain).
- **Brands**: add a brand and set its defaults, such as its logo. If your organization is linked to its publisher in the platform's Publications list, a brand you add, rename or remove here is added, renamed or unlinked there too, and a brand the platform team adds for your publisher appears here.
- **Publications**: Publication Setup (see its own guide).
- **Domains**: connect your own web address to a website, funnel, form, Mini-Blog or a brand's **Live Rooms** (pick the brand under **Live Rooms** in **Page to show**, for example `live.yourbrand.com`; once the domain is **Active**, that brand's rooms open there).
- **Email**: your organization's email settings. Click **Sent emails** there to see every email sent for your organization: who it went to, the subject, whether it was delivered, and how many times it was opened and clicked. Search by subject or a full email address. Emails sent through your own Resend account show their opens and clicks in Resend instead.
- **Activity**: who changed what, and when.

## Share your promos with other organizations

Other organizations on PubCommand can see your promos that are shown to **all organizations** (in their Promo
Directory, marked with your organization's name). This is on unless you turn it off.

1. Open **Settings → General**.
2. Under **Promo sharing**:
   - **Share our promos with other organizations**: untick it to stop sharing.
   - **Include the copy**: untick it to share the promo's details and grades but not its copy.
3. Click **Save promo sharing**.

What other organizations see: the title, publisher, publication, guru, mail date, the grades and results tier, and the
copy if you include it (never your drafts). They never see your revenue, orders or other money, and they can't change anything. Which
promos: by default those with a creative code; a promo of your own publication without a creative code stays with
you. PubCommand's platform admins can change this for any promo. If PubCommand has sharing turned off for everyone, nothing is shared
whatever you choose. Every change shows in **Settings → Activity**.

## Add your organization's logo

Your organization's own logo (for example The Oxford Group) is separate from your brands' logos (for example MTA or The Oxford Club). It shows on your organization's card on the PubCommand home page and on your sign-in page.

1. Open **Settings → General**.
2. Under **Organization logo**, choose a file for **Logo for light backgrounds** (dark artwork) and, if you have one, **Logo for dark backgrounds** (light artwork).
3. Optional: type a **Main color** like `#1f2a44`.
4. Click **Save … branding**.

Tick **Remove this logo** to take one away. Brand logos stay in **Settings → Brands → Brand defaults**. If you add no organization logo, the home page card uses your first brand's logo instead.

## Troubleshooting

| What's happening | What to do |
| --- | --- |
| An app has no table in Roles & access | Your organization doesn't have it. Turn it on in **Settings → Apps**, or ask PubCommand. |
| I changed a platform role by mistake | **Roles & access → Platform roles → Reset to platform default**. |
| An app can't be switched on | PubCommand may have turned it off for everyone, or your plan doesn't include it. Ask PubCommand support. |
| A group didn't give someone access | Groups never give access to an app your organization doesn't have. |
