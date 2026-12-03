# 2026-12-02: Invite links "invalid or expired" after a double click

## What shipped
- Continue page on `/api/auth/magic-link/verify`: the button turns off after one click ("Signing you in…") and turns back on when the page is restored with Back.
- A refused link whose owner is already signed in on that browser now sends them on, with the same landing as a successful click (2FA for staff, Your account when they have no password).
- A used or replaced invite says so and points to **Forgot your password?**. Unknown and expired links keep the old message.
- Test: `apps/web/src/features/auth/magic-link-verify.test.ts`. Docs: ARCHITECTURE, `docs/tutorials/signing-in.md`, changelog.

## How it was found
Two Oxford Group admins were stuck. The Railway HTTP logs (`railway logs --service pubcommand --http`) showed a slow POST (the real sign-in) followed 1–10 s later by a fast POST (refused, because the link was used), then repeated GET 307s. The production DB could not be reached from a laptop: `railway ssh` needs a registered key, and Postgres has no public proxy.

## Open
- The two admins: use **Forgot your password?** on the login page, or get a fresh invite.
- A fast double click is stopped only by the disabled button. The first response's cookie never reaches the browser, so the server cannot recover it without a reuse grace window, which we chose not to add.

## Lesson
One-time links combined with a slow POST invite double submits. Make submit buttons on one-time-token pages single-use, and check the Railway HTTP logs for paired POSTs before suspecting scanners.
