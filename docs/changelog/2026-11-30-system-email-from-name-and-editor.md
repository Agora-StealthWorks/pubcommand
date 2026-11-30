---
title: System emails get a From name, a text editor and centered layout
date: 2026-11-30
summary: Super admins can now choose the name PubCommand's own emails come from (PubCommand by default), format the email text with bold, links and lists, and center the text and button. Password reset emails now link to the app address instead of the admin console.
apps: [console]
---

- Admin → Emails → **Layout (every system email)** now holds **From name**, **Content alignment** and the logo width, saved together with **Save layout**. They are stored in `platform_settings.system_email_copy.layout` (`{ logoWidth, fromName, align }`); changes write `system_email.layout.updated` with the new values.
- The From header of every system email (invites, sign-in links, password resets, test sends) is `"<From name>" <EMAIL_FROM address>` via `systemEmailFrom()` in `apps/web/src/lib/mail.ts`. Default name: PubCommand.
- **Centered** alignment centres the heading, body, button (table `align="center"` for Outlook), the spelled-out link and the footnote.
- The body field is now the app's rich-text editor with colours, headings, images and video turned off, and an **Insert tag…** menu for placeholders. Bodies are cleaned to a small allowed set (paragraphs with alignment, bold, italic, underline, strikethrough, links, lists, line breaks) on save and on send by `packages/core/src/email-rich-text.ts`, which also writes the plain-text version. Older plain-text bodies keep working. Body limit raised to 6,000 characters to fit the HTML.
- Password reset links requested on `admin.` now point at `app.<root>/reset-password` (`passwordResetLinkOrigin()`); app and organization hosts keep their own address.
