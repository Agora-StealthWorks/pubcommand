# 2026-12-02: Bulk invites, deleted users hidden, Platform Admin badge

## What shipped
- Paste up to 50 emails, with an optional role after each, in four places: org Settings → Users, the console organization page, console Users → Add staff members, and a new console Users → Invite people to an organization (roles grouped under each organization; the picker must be chosen).
- Shared parser `packages/core/src/bulk-invite.ts`, runner `apps/web/src/features/invites/bulk.ts` (sends spaced for Resend, one retry), and form `components/bulk-invite-form.tsx`.
- Settings → Users now enforces the seat limit (it never did). Member audits no longer store emails.
- Console Users hides deleted accounts unless "Disabled or deleted" is ticked; super admins/admins show a green "Platform Admin (All)".

## Open
- No action-level DB tests for the bulk paths; there was no local Postgres. CI runs the existing DB suite.

## Lessons
- `~/GitHub/pubcommand` is shared by several sessions and may hold another session's uncommitted edits. Work in your own `git worktree` (`../pubcommand-wt-<topic>`); never switch branches in the shared checkout.
- A new worktree needs `prisma generate` before the web typecheck, or every Prisma row type shows as implicit any.
