---
title: Invite and password reset links work more reliably
date: 2026-12-02
summary: Clicking Continue twice on an invite no longer shows an error. If you asked for an invite or a password reset more than once, any of those emails now works, not just the newest. If a link was already used, the message tells you to click "Forgot your password?" to get back in.
apps: [account]
---

- **Why:** newly invited admins clicked **Continue** twice (a double click, or a second click because the first
  was slow). The first POST used up the single-use link and signed them in; the browser then showed the second
  POST's refusal ("That sign-in link is invalid or expired."). Opening the email again also failed, and they had
  no password yet.
- **Continue page** (`apps/web/src/app/api/auth/magic-link/verify/route.ts`, `continuePage`): the form disables
  its button on submit and changes the label to "Signing you in…", so a double click sends one POST.
- **Refused links** (`refused()` in the same route, used by both GET and POST): `refusedMagicLink(token)` in
  `apps/web/src/lib/auth.ts` looks up the hashed token and returns `reason` (`used` when `consumedAt` is set,
  which covers used and replaced invites; `invalid` for unknown, expired or non-sign-in links) and the owner's
  `userId`. If `signedInUserId()` (reads the session without touching it) matches the owner, the person is
  redirected as if the link had worked: staff who still need two-factor go to `/2fa`, others with no password to
  Your account, everyone else to `loginDestination`. This helps when the email is opened again or the second
  click comes after the first finished; a fast double click is stopped only by the disabled button.
- **Earlier emails keep working:** a new invite or "Forgot your password?" request no longer cancels the earlier
  unused link. Using any one link retires that person's other unused links of the same kind (`markConsumed` in
  `apps/web/src/lib/auth.ts`). Before, people who asked twice clicked the first email to arrive and got
  "invalid or expired".
- **Messages:** `used` → "That link was already used. If you are not signed in,
  click "Forgot your password?" below to set a password." `invalid` keeps "That sign-in link is invalid or expired."
- Links stay single use: the refused path never signs anyone in or creates a session.
- Test: `apps/web/src/features/auth/magic-link-verify.test.ts`.
