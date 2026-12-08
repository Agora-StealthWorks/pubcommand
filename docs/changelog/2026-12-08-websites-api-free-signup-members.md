---
title: "Websites: connected apps can sign people up as members"
date: 2026-12-08
summary: "Apps connected to a website, like Webinar Rooms, can now sign people up for free as website members. Free sign-ups and paid members are now in one list, so each reader has one record."
apps: [websites]
---

New Website API call `POST /api/websites/v1/auth/signup` (`apps/web/src/app/api/websites/v1/[...path]/route.ts`, `freeSignup` in `features/websites/members.ts`).

- Body `{ email, firstName, publicationIds?, source?, ip? }`. Finds or creates the `web_members` row for the site and email (unique per site + email, so no duplicates), fills an empty name, and records `web_signups` for any free publications given, linked to the member.
- Returns `{ memberId, created, session, maxAge, mustSetPassword, signIn, signups }`. A session (method `signup`, 60 days, newest 5 kept per member) is opened only when the member has no password and no entitlement. It reads as signed out for members-only posts, cannot set a password (`setMemberPassword` refuses `signup` sessions: use the emailed link), and `readMemberByToken` drops it once the member has a password or any entitlement. Members with a password or paid access get `session: null` and `signIn: "password" | "link"`.
- Rate limited (10 per 10 minutes per email and per IP in memory, plus 1,000 new members per site per 10 minutes in the database), 409 when the site is not live, 403 for a disabled member. Audited as `websites.member.signed_up` / `websites.member.signup_returned` (target `web_member`; `source` kept only when it is a plain tag or path, never an email).
- `POST subscribe` is unchanged and stays an email subscription only; the Websites README now says so (it wrongly said a free sign-up created a member).
- Tests: `apps/web/src/features/websites/api.test.ts`.
