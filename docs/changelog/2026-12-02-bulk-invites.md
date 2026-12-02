---
title: Invite many people at once, with different roles
date: 2026-12-02
summary: You can now paste a list of up to 50 emails to invite people in one go, and give anyone a different role by writing it after their email. This works in Settings → Users, on an organization's page in the console, for console staff, and from the console's Users page. Deleted accounts no longer show in the console's Users list, and platform admins show a green "Platform Admin (All)".
apps: [settings, console]
---

- One shared parser (`packages/core/src/bulk-invite.ts`): one email per line or separated by commas, semicolons, tabs or spaces; `Name <email>` and `mailto:` work; a non-email word on a line is a role for every email on that line, matched by name, slug or id ignoring case and punctuation. Repeats are dropped, bad addresses are reported, and at most 50 per batch.
- One runner (`apps/web/src/features/invites/bulk.ts`) adds people one at a time, so one bad line never stops the rest. Each new invite gets its own 7-day link; the page shows who was invited, who was updated and why others were skipped.
- Used by organization **Settings → Users** (`inviteUser`), console organization page (`addOrganizationMember`, seat limits per person), console **Users → Add staff members** (`inviteStaff`; admins can only give the roles they may assign), and a new console **Users → Invite people to an organization** (`inviteUsersToOrganization`, needs `platform.orgs.manage`).
- Console Users hides deleted (scrubbed) accounts from the list and its count; the **Disabled or deleted** filter still finds them. Super admins and admins show a green **Platform Admin (All)** in the Organizations column instead of "None".
- The organization invite audit no longer copies the email into metadata (the target id is the user).
