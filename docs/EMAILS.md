# PubCommand's system emails

PubCommand sends a few emails on its own behalf, never on an organization's: invites, sign-in links and password resets. Organizations' own email (website members, forms, funnels, reports) is set up separately in each organization's **Settings → Email** and is not covered here.

## The emails

| Email | Sent when | Placeholders |
| --- | --- | --- |
| Invite to an organization | Someone invites people to an organization (Settings → Users, an organization's page in the console, or console Users → Invite people to an organization) | `{organization}` |
| Invite to PubCommand staff | A super admin or admin adds people under Users → Add staff members (people who already have a password get no email) | none |
| Sign-in link | Someone uses "Email me a link" on the login page (only when `EMAIL_LOGIN_ENABLED=true`) | none |
| Password reset | Someone uses "Forgot password" on the login page | `{minutes}` |

The catalog, default copy and placeholder rules live in `packages/core/src/system-emails.ts`. They are sent through Resend with PubCommand's own key (`RESEND_API_KEY`). The From address is the one in `EMAIL_FROM`; the From name is set under Layout (**PubCommand** by default), so they arrive as `"PubCommand" <login@pubcommand.com>` (`systemEmailFrom()` in `apps/web/src/lib/mail.ts`). These are PubCommand's emails, not an organization's: every invite (including an invite into an organization, sent from that organization's Settings → Users), sign-in link and password reset goes out from PubCommand's sender and PubCommand's Resend account, never an organization's sender name, address or Resend key. The organization is only named in the words of the invite. Without a key nothing is sent and the sign-in link is logged.

## Editing and previewing (Admin → Emails)

The platform console has an **Emails** page (`admin.pubcommand.com/emails`) for super admins only (permission `platform.emails.manage`). For each email you can:

- Edit the subject, heading, body, button label and footnote. The body has a simple WYSIWYG editor (the app's rich-text editor with colours, headings, images and videos turned off): bold, italic, underline, strikethrough, links, bulleted and numbered lists, left / centre / right alignment per paragraph, quotes (sent as plain paragraphs) and an **Insert tag…** menu for the email's placeholders. Only those tags are kept: the body is cleaned on save and again when sent (`cleanRichBody` / `richBodyEmailHtml` in `packages/core/src/email-rich-text.ts`), so pasted scripts, styles, images and unsafe links are dropped. Older plain-text bodies (and the defaults) still work and open in the editor as one paragraph per blank-line block.
- See a live preview as you type, at desktop or phone width, plus the plain-text version. The preview is rendered by the same function as the real send (`renderSystemEmail`), with sample values for placeholders, so it matches what goes out.
- **Send a test to me**: emails the copy in the form, saved or not, to your own address only, with "[Test]" in the subject. Its button goes to the login page, not a real sign-in link.
- **Save**: every email of that kind uses the new copy from then on.
- **Reset to the default copy**: removes the edits.
- **Layout (every system email)**, saved together with **Save layout** and applied to every system email and test send. The preview changes straight away.
  - **From name**: the name people see in their inbox (default **PubCommand**, up to 80 characters, no quotes, `@`, `<` or `>`). The address stays `EMAIL_FROM`. It is also the masthead logo's alt text.
  - **Content alignment**: **Left** (default) or **Centred**. Centered puts the heading, body text, button, the spelled-out link and the footnote in the middle (the content cell gets `align="center"` and the button table `align="center"`, which Outlook needs). Single paragraphs can still be aligned on their own in the body editor.
  - **Logo width in the masthead**: a slider and number (80–400 px, default 240 px) for the size of the PubCommand logo at the top.

Rules: subject, heading, body (its text, not just empty lines) and button label can't be empty; each field has a length limit; only the placeholders listed for that email are allowed. The button always carries the person's own secure link, which can't be edited.

Edits are stored in `platform_settings` under the key `system_email_copy` (one entry per edited email, plus `layout: { logoWidth, fromName, align }` for the shared layout). If they can't be read, emails go out with the default copy and the default logo width rather than failing. Saves, resets, layout changes and test sends write platform audit rows (`system_email.copy.updated`, `system_email.copy.reset`, `system_email.layout.updated`, `system_email.test_sent`, target `platform_setting` / `system_email_copy`).

## Where the links point

Password reset links never point at the console. Someone who uses **Forgot password** on `admin.pubcommand.com` gets a link to `app.pubcommand.com/reset-password` (`passwordResetLinkOrigin()` in `apps/web/src/lib/mail.ts`); the sign-in cookie covers every PubCommand host, so staff still reach the console afterwards. Requests from the app host or an organization's own address keep that address.

## Email log (sent emails, opens and clicks)

Every email PubCommand sends through `sendEmail()` (`apps/web/src/lib/email.ts`) or `deliverMagicLink()` is logged in `email_messages`: when, the From header, who it went to, the subject, what sent it (`kind`, such as `password_reset`, `invite_organization`, `form_notification`, `website_member`, `track_record_report`, `intel_digest`, `cub_*`) and the outcome. The body is never stored. Logging never blocks a send (`recordEmail()` in `apps/web/src/features/email-log/store.ts` never throws).

- **Admin → Emails → Sent emails** (`admin.<root>/emails/log`, super admins, `platform.emails.manage`): every logged email, PubCommand's own and organizations', with an Organization column. Search by subject or a full email address; **Show** narrows to PubCommand's own; **Older emails** pages back 50 at a time.
- **Settings → Email → Sent emails** (`/settings/email/log` on an organization's address, `settings.manage`): only that organization's emails (invites into it, website member emails, form notifications and confirmations, Track Record reports, Intel digests, CUB emails, test emails). PubCommand's own emails (no organization) and other organizations' never show: the tenant client filters by organization and row-level security hides rows whose `organization_id` doesn't match.

Each row shows Sent, To, Subject, Type, Status (Sent, Delivered, Delayed, Bounced, Marked as spam, Failed, Not sent) and Opens / Clicks. Hover Opens for the first open, Clicks for the last link clicked.

**Opens and clicks** come from Resend's webhook, `POST https://app.<root>/api/webhooks/resend` (`app/api/webhooks/resend/route.ts`). It needs, once, in Resend: open and click tracking turned on for the sending domain, and a webhook to that address for `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained`, `email.opened` and `email.clicked`, whose signing secret goes in `RESEND_WEBHOOK_SECRET` on Railway. Each delivery's Svix signature is checked (HMAC-SHA256, five-minute window) and its id is stored in `email_message_events`, so a retried delivery is counted once. Events for emails not in the log are acknowledged and ignored, except one under two minutes old, which gets a 404 so Resend retries it (it most likely arrived just before its log row was written). Writing a log row never holds a send up for more than 1.5 seconds, and a log failure never stops an email. Without the secret the route answers 503 and both pages say opens and clicks aren't tracked yet; they show "—" instead of numbers. Emails an organization sends through its own Resend account show "—" too: their events go to that account.

The log keeps 180 days: the nightly job `platform.email-log-cleanup` (03:25) deletes older entries and their events. An organization's entries are also deleted when the organization is purged.

Opens are approximate: some mail apps load every image automatically (Apple Mail Privacy Protection), so an email can show as opened without being read, and others block the tracking image.

## How they look

Every system email uses the same template (`pubcommandSystemEmail` in `packages/core/src/email-layout.ts`):

1. The PubCommand masthead: the PubCommand logo centred on white, at the width set under Layout (default 240 px). The image carries both a `width` attribute (Outlook reads only that) and a CSS width with `height:auto` and `max-width:100%`, so it keeps its shape and fits phones.
2. Directly under it, a skinny black bar with the white "By Agora StealthWorks" logo centred (`/brand/agora-stealthworks-white.png`).
3. The heading, the body, a violet button (left-aligned or centred, per Layout), the link spelled out, and the footnote, on a lilac page.
4. A footer: "PubCommand by Agora StealthWorks · pubcommand.com".

Logos are PNGs served from the site the link points at, because many email clients block SVG.
