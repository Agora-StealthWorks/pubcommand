# PubCommand's system emails

PubCommand sends a few emails on its own behalf, never on an organization's: invites, sign-in links and password resets. Organizations' own email (website members, forms, funnels, reports) is set up separately in each organization's **Settings → Email** and is not covered here.

## The emails

| Email | Sent when | Placeholders |
| --- | --- | --- |
| Invite to an organization | Someone adds a person to an organization (Settings → Members, or Organizations in the console) | `{organization}` |
| Invite to PubCommand staff | A super admin adds someone under Users → Add a staff member | none |
| Sign-in link | Someone uses "Email me a link" on the login page (only when `EMAIL_LOGIN_ENABLED=true`) | none |
| Password reset | Someone uses "Forgot password" on the login page | `{minutes}` |

The catalog, default copy and placeholder rules live in `packages/core/src/system-emails.ts`. They are sent through Resend with PubCommand's own key (`RESEND_API_KEY`). The From address is the one in `EMAIL_FROM`; the From name is set under Layout (**PubCommand** by default), so they arrive as `"PubCommand" <login@pubcommand.com>` (`systemEmailFrom()` in `apps/web/src/lib/mail.ts`). Without a key nothing is sent and the sign-in link is logged.

## Editing and previewing (Admin → Emails)

The platform console has an **Emails** page (`admin.pubcommand.com/emails`) for super admins only (permission `platform.emails.manage`). For each email you can:

- Edit the subject, heading, body, button label and footnote. The body has a simple WYSIWYG editor (the app's rich-text editor with colours, headings, images and videos turned off): bold, italic, underline, strikethrough, links, bulleted and numbered lists, left / centre / right alignment per paragraph, quotes (sent as plain paragraphs) and an **Insert tag…** menu for the email's placeholders. Only those tags are kept: the body is cleaned on save and again when sent (`cleanRichBody` / `richBodyEmailHtml` in `packages/core/src/email-rich-text.ts`), so pasted scripts, styles, images and unsafe links are dropped. Older plain-text bodies (and the defaults) still work and open in the editor as one paragraph per blank-line block.
- See a live preview as you type, at desktop or phone width, plus the plain-text version. The preview is rendered by the same function as the real send (`renderSystemEmail`), with sample values for placeholders, so it matches what goes out.
- **Send a test to me**: emails the copy in the form, saved or not, to your own address only, with "[Test]" in the subject. Its button goes to the login page, not a real sign-in link.
- **Save**: every email of that kind uses the new copy from then on.
- **Reset to the default copy**: removes the edits.
- **Layout (every system email)**, saved together with **Save layout** and applied to every system email and test send. The preview changes straight away.
  - **From name**: the name people see in their inbox (default **PubCommand**, up to 80 characters, no quotes, `@`, `<` or `>`). The address stays `EMAIL_FROM`. It is also the masthead logo's alt text.
  - **Content alignment**: **Left** (default) or **Centered**. Centered puts the heading, body text, button, the spelled-out link and the footnote in the middle (the content cell gets `align="center"` and the button table `align="center"`, which Outlook needs). Single paragraphs can still be aligned on their own in the body editor.
  - **Logo width in the masthead**: a slider and number (80–400 px, default 240 px) for the size of the PubCommand logo at the top.

Rules: subject, heading, body (its text, not just empty lines) and button label can't be empty; each field has a length limit; only the placeholders listed for that email are allowed. The button always carries the person's own secure link, which can't be edited.

Edits are stored in `platform_settings` under the key `system_email_copy` (one entry per edited email, plus `layout: { logoWidth, fromName, align }` for the shared layout). If they can't be read, emails go out with the default copy and the default logo width rather than failing. Saves, resets, layout changes and test sends write platform audit rows (`system_email.copy.updated`, `system_email.copy.reset`, `system_email.layout.updated`, `system_email.test_sent`, target `platform_setting` / `system_email_copy`).

## Where the links point

Password reset links never point at the console. Someone who uses **Forgot password** on `admin.pubcommand.com` gets a link to `app.pubcommand.com/reset-password` (`passwordResetLinkOrigin()` in `apps/web/src/lib/mail.ts`); the sign-in cookie covers every PubCommand host, so staff still reach the console afterwards. Requests from the app host or an organization's own address keep that address.

## How they look

Every system email uses the same template (`pubcommandSystemEmail` in `packages/core/src/email-layout.ts`):

1. The PubCommand masthead: the PubCommand logo centred on white, at the width set under Layout (default 240 px). The image carries both a `width` attribute (Outlook reads only that) and a CSS width with `height:auto` and `max-width:100%`, so it keeps its shape and fits phones.
2. Directly under it, a skinny black bar with the white "By Agora StealthWorks" logo centred (`/brand/agora-stealthworks-white.png`).
3. The heading, the body, a violet button (left-aligned or centred, per Layout), the link spelled out, and the footnote, on a lilac page.
4. A footer: "PubCommand by Agora StealthWorks · pubcommand.com".

Logos are PNGs served from the site the link points at, because many email clients block SVG.
