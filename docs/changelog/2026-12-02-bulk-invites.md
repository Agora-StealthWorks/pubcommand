---
title: Invite many people at once, with different roles
date: 2026-12-02
summary: You can now paste a list of up to 50 emails to invite people in one go, and give anyone a different role by writing it after their email. This works in Settings → Users, on an organization's page in the console, for console staff, and from the console's Users page. Deleted accounts no longer show in the console's Users list, and platform admins show a green "Platform Admin (All)".
apps: [settings, console]
---

- One shared parser (`packages/core/src/bulk-invite.ts`): one email per line or separated by commas, semicolons, tabs or spaces; `Name <email>`, `Last, First <email>` and `mailto:` work. Words after the last email on a line are a role for every email on that line (names before an address never are), matched by name, slug or id ignoring case and punctuation. Repeats are invited once and reported, bad addresses are reported, at most 50 per batch, and page messages are capped in length.
- One runner (`apps/web/src/features/invites/bulk.ts`) adds people one at a time, so one bad line never stops the rest. Each new invite gets its own 7-day link; emails are spaced about 0.6 s apart for Resend's rate limit and a failed send is retried once. The page shows who was invited, who was updated and why others were skipped; with `AUTH_DEV_EXPOSE_LINKS` a single invite's link is shown as before.
- Used by organization **Settings → Users** (`inviteUser`), console organization page (`addOrganizationMember`, seat limits per person), console **Users → Add staff members** (`inviteStaff`; admins can only give the roles they may assign), and a new console **Users → Invite people to an organization** (`inviteUsersToOrganization`, needs `platform.orgs.manage`).
- Console Users hides deleted (scrubbed) accounts from the list and its count; the **Disabled or deleted** filter still finds them. Super admins and admins show a green **Platform Admin (All)** in the Organizations column instead of "None".
- Settings → Users now enforces the plan's seat limit (as the console and the registration page always did): people who don't fit are listed as "No open seats on your plan". Settings skips people who are already members; the console gives them the new role.
- Member invite, update and removal audits no longer copy the email into metadata (the target id is the user). Staff can only pick staff roles they are allowed to give; the console org page defaults to the member role, and console Users makes you choose the organization.
