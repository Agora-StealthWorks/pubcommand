# 2026-11-30: system email settings and the email log

**Shipped:** [Agora-StealthWorks/pubcommand#70](https://github.com/Agora-StealthWorks/pubcommand/pull/70)

- Admin → Emails → Layout: **From name** (default PubCommand; address stays `EMAIL_FROM`), **Content alignment**
  (Left / Centred: heading, body, button, link, footnote), logo width; one **Save layout**, collapsible.
- Body uses the shared TipTap `RichTextEditor` (new feature flags `quotes`, `dividers`, `source`). `packages/core/src/email-rich-text.ts`
  cleans it to an allow-list on save and send and writes the plain-text version. Old plain-text bodies still work.
- Password reset links only keep app and organization hosts; admin., marketing and unknown (forged `X-Forwarded-Host`) go to `app.`.
- Email log: `email_messages` / `email_message_events` (RLS; null organization = PubCommand's own). Every `sendEmail()` /
  `deliverMagicLink()` send is recorded. Pages: console `/emails/log`, organization `/settings/email/log`. Resend webhook
  `/api/webhooks/resend` (Svix signature) fills delivery, opens, clicks. Nightly `platform.email-log-cleanup` keeps 180 days.

**Open:**
- Opens and clicks need Stephen to: turn on open/click tracking for the domain in Resend, add the webhook
  `https://app.pubcommand.com/api/webhooks/resend` (delivered, delivery_delayed, bounced, complained, opened, clicked),
  and set `RESEND_WEBHOOK_SECRET` on Railway.
- Invite emails sent from the console still link to `admin.` (only the reset link was in scope). Ask Stephen.
- UI proposal: move Layout to its own tab on Admin → Emails instead of under every email.
- Organizations that use their own Resend key: opens/clicks go to their account (log shows "—"). Stephen (2026-11-30): no per-organization Resend setup for now; don't build it.
- Stephen's rule: every PubCommand email (invites, including into an organization, sign-in links, resets) comes from PubCommand's sender and Resend account, never the organization's. Locked by `features/email/mail-delivery.test.ts`.
- Log search is row-by-row; add GIN (`recipients`) and `pg_trgm` (`subject`) indexes, built CONCURRENTLY, once the table is large.

**Lesson:** `apps/web/vitest.config.ts` only includes `src/features/**/*.test.ts`. Tests under `src/lib` (the old `node:test`
`mail.test.ts`) never ran in CI; put new web tests under `src/features/`. Also: `prisma format` rewrites every schema file;
don't run it on the whole folder. After a squash merge, merge main back into the session branch rather than resetting it
(a force-push is blocked in cloud sessions).
