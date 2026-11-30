# Settings

Shell module, not one of the seven product modules. Route: `/settings`. Phase 1 implements organization settings, users, the role matrix, module entitlements, and the org audit log behind this manifest. The shell is always entitled so an organization cannot lock itself out of settings.

## General

Settings → General (`settings.manage`): display name, timezone, support email, **Organization logo** and the
web address (subdomain). The organization logo is the organization's own look (for example The Oxford Group),
separate from its brands' logos (Settings → Brands → Brand defaults): a logo for light backgrounds, a logo for
dark backgrounds and a main color, stored in `organization_branding`. It shows on the organization's card on the
PubCommand home page (falling back to the first brand's logo) and on its sign-in page (`<org>.<root>/login`).
Platform staff can set it from the console too. Saves are audited (`targetType: organization_branding`).

## Roles & access

`/settings/roles`, for people with `settings.roles.manage`. Two tabs:

- **Roles.** One table per app the organization has: a level for each role (No access, View, Edit, Manage), with every permission under "Advanced". Apps the organization does not have are listed separately and cannot be set.
  - **Platform roles** (Owner, Admin, Editor, User, and any role PubCommand adds, such as Copywriter) come from the console and appear in every organization. Each column shows, for that app, **Platform default** (it follows PubCommand's changes) or **Customized here**. Changing an app customizes it; the "Platform roles" panel lists what is customized and has **Reset to platform default**, which copies PubCommand's setting back in. Platform roles keep their names and cannot be deleted here. The Owner always has everything, and nobody can take user or role management away from their own role.
  - **Roles the organization adds** belong to it only (optionally limited to one brand). They start with no access and can be renamed or deleted when nobody has them.
- **Groups** (`/settings/roles/groups`). Groups give their members extra app access on top of their role. Org admins create the organization's own groups, add and remove members (people in this organization), and choose a level per app (only apps the organization has). Platform groups that include people in this organization are shown read-only. A person's own app access in Settings → Users still wins over any group.

Each person's page in Settings → Users lists the groups they are in. Every change is in the activity log (`role`, `user_group`).
