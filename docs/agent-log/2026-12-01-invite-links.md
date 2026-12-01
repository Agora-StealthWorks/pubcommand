# 2026-12-01: Invite links last 7 days and survive email scanners

## What happened
An invite to a corporate address landed on "That sign-in link is invalid or expired." Invites used the 20-minute `login` token, and `GET /api/auth/magic-link/verify` used the token up, so a link scanner (Safe Links, Mimecast, Proofpoint) or a late click killed it. Stephen reset that person's password by hand as a stopgap.

## What shipped
- New `invite` token purpose (7 days). `createInviteLink` replaces `createLoginLink` at all three invite call sites, and a newer invite voids the person's older one in the same transaction.
- Verify GET only checks the token and shows a Continue page (with `frame-ancestors 'none'` and `Referrer-Policy: same-origin`). POST uses the token, and only when it comes from the same origin: a missing, `null` or bad Origin is refused, and so is a cross-site `Sec-Fetch-Site`.
- Invite email copy now says "stays good for 7 days". Updated ARCHITECTURE.md (Auth), the signing-in tutorial, a changelog entry and the schema comment.

## Open
- `password-reset.test.ts` (the route tests) runs only in CI; there was no local Postgres.

## Lesson
- A link that does something on GET will be used up by email security scanners. Any one-time emailed link must confirm with a POST.
- If a page sets `no-referrer`, its POSTs send `Origin: null`. Use `Referrer-Policy: same-origin` so a strict Origin check still works.
## Lesson (CI)
- A Next.js route file may only export route handlers and config. Exporting a helper (`sameOriginPost`) passes typecheck and tests but fails `next build`. Run the web build before pushing route changes.
