# 2026-12-08: Website API free sign-up as a member (`auth/signup`)

## What shipped

- `POST /api/websites/v1/auth/signup` `{ email, firstName, publicationIds?, source?, ip? }`: finds or creates the site's `web_member` (one per site + email), records free `web_signups` linked to it, returns `memberId` and, only for a member with no password and no entitlement, a 60-day `signup` session. Members with a password or paid access get `session: null` + `signIn`. QA caught that a signup session could set the first password (takeover of a free account, kept after purchase): signup sessions now cannot set a password and die once the member has a password or entitlement.
- Rate limited per email and per IP (in memory), audited (`websites.member.signed_up` / `signup_returned`, target `web_member`).
- README conflict settled: `subscribe` (and the site's `/subscribe` form) is an email subscription only and never creates a member; the README line saying it did was wrong.
- For Webinar Rooms (`~/GitHub/webinar-rooms`, `src/lib/website-api.ts` `recordSignup`): switch the key from `s:<email hash>` to `m:<memberId>` using this call.

## Open

- Webinar Rooms must keep `created`/`signIn` server-side and send `ip`; to let a webinar sign-up set a password, send them through `auth/link`.
- The site's own `/subscribe` form (`public-routes.ts`) still has its own copy of the sign-up loop; it could reuse `recordSignups`.

- The site must be **live** (409 `site_not_live` otherwise), like `subscribe`, which records nothing on a non-live site.

## Lesson

- `pnpm` was not on PATH in this desktop session; `npx -y pnpm@9` via a shim worked. Run `pnpm --filter @pubcommand/db generate` before DB tests in a fresh worktree, or tests fail with "Unknown field" from a stale Prisma client.
