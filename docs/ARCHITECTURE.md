# Architecture

Phase 1 is the shell. Later phases fill the modules. This document is the contract those phases should keep.

## Ownership and branding

PubCommand is owned by Agora StealthWorks. PubCommand's own screens (the console, every organization's app, the login and the organization picker) end with a footer carrying the black horizontal "By Agora StealthWorks" logo (`/brand/agora-stealthworks-horizontal-black.svg`, `OwnerFooter` in `apps/web/src/components/brand.tsx`). Customers' public sites (websites, funnels, mini-blogs) never show it. PubCommand's system emails carry the white logo in a black bar under the PubCommand masthead (`docs/EMAILS.md`).

## Tenancy

Platform, then Organization, Brand, Workspace, and User. A user is a global identity. Membership joins a user to one organization and one role. A role may be limited to a brand or workspace. The membership may be limited the same way.

Every tenant table has `organization_id` (the organization row uses its own `id`). Identity tables (`users`, `sessions`, `magic_links`) and platform tables (`plans`, `platform_staff`, `platform_audit_logs`) do not.

The app sets the organization with `set_config('app.current_org_id', ..., true)` inside a transaction, and a Prisma client extension also injects `organizationId` into tenant queries. Postgres row-level security uses that setting. The official Railway Postgres role is a superuser, and superusers bypass RLS, so the extension is what enforces isolation on the deployed database. RLS is the backstop for a non-owner role. Tests cover both: a non-superuser role cannot read another org, and the extension cannot read another org even as a superuser.

The tenant client (`tenantDb(orgId)`) supports `findMany`, `findFirst`, `findUnique`, `count`, `groupBy`, `aggregate`, `create`, `updateMany` and `deleteMany`; every one but `create` and `findUnique` gets the organization filter added to its `where` (`create` gets the organization id, `findUnique` results are checked). Anything else (`update`, `delete`, `upsert`, `createMany`) throws `TenantIsolationError`: use the `…Many` forms with an id in the `where`.

Do not query tenant tables with the raw client from an organization request. Bootstrap queries that must see every membership for the signed-in user filter on `userId` explicitly.

### Shared platform data (iSpy, the Master Brain)

Some data belongs to no organization: the Master Brain (`main_brain_*`) and iSpy's shared competitor-email registry and feed (`ispy_*`). Reporting's Agora sales tables (`report_sources`, `sales_captures`, `sales_records`) have no organization either: they are console-only (see `docs/REPORTING.md`). The Promo Model's tables (`promo_pulls`, `promo_predictions`, `promo_readings`, `promo_model_versions`, `promo_model_experiments`) are platform tables too: `promo_predictions` and `promo_readings` keep an `organization_id` as a plain reference that server code filters on, but the Prisma field is `orgId`, so they stay off the tenant client and row-level security only allows `platformTx`. The model's organization tables (`promo_codes`, `promo_versions`, `copy_lab_comparisons`) are ordinary tenant tables (see `docs/REPORTING.md`, Same-list pull). Track Record's shared Airtable connection (`track_record_connection`, one row) also has no organization: only the console writes it, and organizations' syncs read it on the server; its secrets never reach a page. These tables have no `organization_id`, so the tenant client cannot reach them, and row-level security only allows a transaction that sets `app.bypass_rls` (`mainBrain()` and `ispyDb()`). Organizations read iSpy only through `features/ispy/read.ts`, which filters by the feeds the organization may see: its brands' niche (finance/general → FinPub, health → Health) plus staff overrides in `ispy_feed_access`. Staff change the registry in the console (`platform.ispy.manage`). A publisher or publication can be linked to an organization and brand; that organization then sees its mail as Internal and its Brain learns from it. Staff link an organization to its publisher on its console page (**Link to publisher**), which brings its brands and Publication Setup records into the registry at once (`docs/DATA-MODEL.md`). `ispy_analyzer_sends` is the one iSpy tenant table (an organization's Promo Analyzer copies). The email log (`email_messages`, `email_message_events`) is a tenant table whose `organization_id` may be null: null rows are PubCommand's own emails, which no organization matches, so only `platformTx` (the console and the Resend webhook) reads them (`docs/EMAILS.md`).

### The Content Library (a separate Brain area)

`content_library_notes` holds what Content Aggregator feeds learn (article notes, voice samples from sources with Learn
voice on, daily summaries, chart descriptions) for future content-generation tools. It is platform-only (RLS
`platform_only`, read and written only through `contentLibrary(fn)` in `features/aggregator/library.ts`), has no
organization, brand, feed or person column (a one-way hash `origin_ref` prevents duplicates), and is never pushed to
brand Brains or the Master Brain. Staff read it in the console (Master Brain → Aggregator content) and platform agents
through `search_content_library`; nothing on an organization host reads it. Removing an article takes back
its article and chart notes, and muting a source (or turning Learn voice off) its writing-voice note (`deleted_at`),
unless another feed still holds them. Full-text search uses a generated `search_vector`.


## Permissions

`can(subject, permission, scope)` in `@pubcommand/core` is the only organization check. It passes only when:

1. The membership covers the scope.
2. An allow grant covers the permission and the scope.
3. The module is not switched off for everyone (Admin → Apps), the organization plan (or a staff override) entitles it, and the org has not disabled it.
4. No exclusion and no deny grant covers that scope.

The settings module is always entitled so an organization cannot lock itself out of `/settings`. Product modules are not.

Platform permissions are separate. `platformCan(role, permission)` reads the staff role. An organization role never grants them, even when the email matches the super admin.

#### Live Rooms staff sign-in

Each organization membership has a Live Rooms chat role (`memberships.chatroom_role`: none, moderator, host, admin or guest_expert), with an optional chat label (`memberships.chatroom_label`, up to 24 characters, shown on their messages instead of the role, e.g. "Publisher"), set in Live Rooms → Moderators, organization Settings → Users → a person (**Save chat role**) or in the console's Users → a person, per membership. Changes are audited (`member.chatroom_role.changed`, target `membership`).

`GET app.<root>/api/live-rooms/staff-sign-in?return=<room URL>` signs staff into Webinar Rooms. Signed-out people log in first and come back. `return` must have exactly one of the Live Rooms origins: any brand's stored room host from Webinar Rooms' `GET /live/api/admin/brand-hosts` (all brands, no `brandRef`), `ROOMS_PUBLIC_URL` (else `ROOMS_API_URL`) (`allowedRoomOrigins`, `apps/web/src/features/rooms/brand-host.ts`, cached 60 s), or `https://<slug>.<root>` of an organization that exists (`orgSlugOfRoomsOrigin`, rooms there are forwarded by the middleware, see Hosts). Origins are compared parsed and exact (scheme, host and port), so look-alike hosts and prefixes never pass; anything else is a 400. People with no role (none everywhere, removed memberships, suspended or deleted organizations, AI agents) get a 403 page "You don't have a Live Rooms chat role". With `silent=1` (Webinar Rooms sends people from PubCommand there, and PubCommand's own room links use it), anyone signed out, without a role or an AI agent is sent straight back (303) to the room with `staff=none`, never to the login page or an error. Otherwise the route answers with a page that auto-posts `token` and `return` to `<the return address's origin>/live/api/staff/sso`, so staff are signed in on the brand's own room domain. The token is `base64url(JSON) + "." + base64url(HMAC-SHA256(key, payload part))`, payload `{v:1, sub, name, photoUrl, roles:[{brandRef, role, label?}], iat, exp: iat+120, nonce}`, key = the hex string of SHA-256(`"staff-sso:" + ROOMS_API_TOKEN`) (Webinar Rooms calls that token `ADMIN_API_TOKEN`), so there is no extra secret. `photoUrl` is null for now (PubCommand profile pictures at `/api/avatar` need a PubCommand sign-in, so room viewers could not load them; rooms show initials). `brandRef` is the organization brand id (all the organization's brands, or the membership's one brand). Webinar Rooms uses each nonce once. Each sign-in is audited per organization (`rooms.staff_sign_in`, target `user`, never the token). The page has its own CSP: only its nonce script runs and `form-action` is that same room origin. Code: `apps/web/src/features/live-rooms-sso/`.

## AI agents' access

AI agents never get a person's or a super admin's subject. `loadAgentSubject()`
(`packages/db/src/access.ts`) is the one choke point: it builds an agent's subject from its level
(`packages/core/src/agent-levels.ts`: Org/Platform Viewer = each app's View, Editor = Edit,
Admin = Manage, Custom = per-app levels), minus the permissions no agent ever gets
(`AGENT_NEVER_PERMISSIONS`). Organization agents set up before levels (`access_from_role`) get
`loadAccessSubject` minus `AGENT_NEVER_PERMISSIONS`. The MCP server (`features/agents/context.ts`) and the page bridge
(`getOrgContext` in `lib/org.ts`) both use it, and the MCP tools are gated once by effect
(`toolOffered` in `features/agents/tools.ts`). See `docs/AI-AGENTS.md`.

### Roles and groups

The grants in an access subject (`loadAccessSubject` in `packages/db/src/access.ts`) come from three places, and `can()` still makes the only decision:

1. **The member's role** (`role_permissions`).
2. **Their groups**: allow grants for each app a group gives (View, Edit or Manage; the highest wins when several groups give the same app). Groups only add access.
3. **Their own app access** (Settings → Users, `member_app_access`): Edit adds grants; View and No access become exclusions, which beat any role or group grant.

The organization's entitlement caps all three, because `can()` checks it first: no role, group or override can reach an app the organization does not have.

**Platform roles.** Super admins (`platform.staff.manage`) manage roles for every organization in the console at **Roles** (`admin.<root>/roles`). A platform role (`platform_role_templates`, with its permission keys in `platform_role_template_grants`) is a template: every organization has a role with the same slug linked to it (`roles.template_id`). The built-in Owner, Admin, Editor, Copywriter (Editor plus `copy-tools.write` and `research.write`) and User are platform roles (created on boot with the permissions organizations always had; when PubCommand gains a new app, boot adds that app's default permissions to them once, tracked in `known_modules`, and never re-adds what staff removed from an app they already know); staff can add others, such as Copy Chief, set their apps with the same per-app table organizations use, rename them and delete them. The Owner cannot be edited (it always has everything), and the Admin role always keeps `settings.users.manage` and `settings.roles.manage`.

Organizations follow the platform role app by app. In an organization, an app on a platform role is either **Platform default** (it follows every change staff make) or **Customized for this organization** (`role_app_overrides`: the organization's own grants for that app are kept). An org admin who changes an app in Settings → Roles & access customizes it; changing it back to exactly the platform setting, or pressing **Reset to platform default**, makes it follow again. Org admins only see and set apps their organization has, cannot change the Owner, and cannot take user or role management away from their own role. Platform roles keep their names and cannot be deleted inside an organization. Roles an organization adds itself stay that organization's own.

Syncing (`packages/db/src/role-templates.ts`) is idempotent and runs on every boot (`ensure-roles`), when an organization is created, and right after staff change a platform role. It creates the role in organizations that lack it, links an existing role with the same slug (marking every app where it differs as customized, so linking never changes anyone's access), and copies the platform role into every app that is not customized. It copies all apps, not only the organization's current ones, so turning an app on later needs no sync. Deleting a platform role deletes the organization roles nobody has and keeps the others as those organizations' own roles.

**Groups.** A platform group (`platform_user_groups`, `_members`, `_apps`; console → Roles → Groups) applies in every organization its members belong to. An organization group (`user_groups`, `user_group_members`, `user_group_apps`; Settings → Roles & access → Groups, `settings.roles.manage`) applies only there. Groups can give only apps with read or write permissions (never the Settings or admin-only apps), and an organization group only apps that organization has. Organizations see platform groups read-only, for their own members.

Platform role and group tables have no `organization_id`; row-level security lets only `app.bypass_rls` transactions read or write them, and tenant code reads them through `platformTx`. `role_app_overrides` and the `user_group*` tables are ordinary tenant tables. Changes are audited as `role`, `user_group` (organizations) and `platform_role_template`, `platform_user_group` (console).

Web search in AI calls (`webSearch` on `runStructured`) works on every model: Claude models get Anthropic's web search
tool; any other model gets OpenRouter's web plugin (`plugins: [{ id: "web" }]`, `engine: "native"` for `x-ai/` models,
which also searches X). See `packages/ai/src/provider.ts` (`webSearchRequest`).

## Hosts

`ROOT_DOMAIN` is `pubcommand.com` in production.

| Host | Site |
| --- | --- |
| `pubcommand.com`, `www.pubcommand.com` | Marketing and login |
| `app.pubcommand.com` | Home (your organizations), Your settings, Downloads, Support, the extension pages |
| `admin.pubcommand.com` | Platform console, staff only |
| `{slug}.pubcommand.com` | That organization |

Module routes are the manifest slug: `/knowledge`, `/editorial`, `/performance`, `/promo-studio`, `/ispy` (the Intel module, shown as iSpy; `/intel` redirects to it), `/forms`, `/charts`. `/settings` is the shell. There is no Billing app (removed: no plans to bill in the product); every organization still keeps a plan row, which only sets the apps it starts with. Product modules are manifests only. TODO: do not build their features in this PR. Disabled or unentitled modules show an upsell. Unknown slugs 404.

Middleware parses the `Host` header (and, only on bare localhost, `?org=` or `?site=`). It rewrites to an internal route that includes the slug. The server resolves the slug again from the host, loads the organization, and requires a membership before any tenant query. The host is not authorization. Old slugs live in `organization_slug_history` and redirect to the current slug.

Middleware runs on the Node.js runtime. With it, Next 15.5 swaps a request's body for its buffered copy without waiting for the upload to finish, so a route handler that waits on anything (a token check, a database query) before it reads the body could receive a cut-off upload. Every route handler that accepts a body (`POST`, `PUT`, `PATCH`, `DELETE`) is therefore exported through `withBufferedBody()` (`apps/web/src/lib/buffered-body.ts`), which reads the whole body first (up to a per-route size cap, 413 above it) and hands the handler a copy backed by it. A test fails if a route is not wrapped. The extension API (`/api/extension/*`) skips middleware entirely and reads its body once as text. Server actions (promo files, Brain vault zips, Book Library, form and funnel uploads in the signed-in apps) are not affected: Next reads their body before anything else runs.

Auth cookies use `Domain=.pubcommand.com` when `ROOT_DOMAIN` is a real domain, so one login works across subdomains. Localhost cookies stay host-only. Use `?org=` and `?site=` locally.

### Live Rooms on organization hosts (`/live`)

On an organization host (`{slug}.pubcommand.com`, and `{slug}.localhost` / `?org=` locally), `/live` and `/live/*` belong to Webinar Rooms, the separate Live Rooms service: a brand's rooms are at `https://{slug}.pubcommand.com/live/<room>` (`modules/rooms/README.md` "Room address"). The middleware forwards them first, before the `/sites` guard, sign-in, the admin gate or any organization lookup, because they are public pages (`apps/web/src/features/rooms/proxy.ts`):

- `NextResponse.rewrite(new URL(pathname + search, ROOMS_API_URL))`: the same path and query on Webinar Rooms, whose pages and API all live under `/live` (its basePath). Without `ROOMS_API_URL` and `ROOMS_API_TOKEN` the answer is a plain 404.
- Request headers: `x-rooms-host` (the host as typed, lowercase), `x-rooms-proxy` (hex HMAC-SHA256 of that host; the key is the hex text of SHA-256(`"rooms-proxy:" + ROOMS_API_TOKEN`), used as a string, as Webinar Rooms' `proxyKey()` builds it from its `ADMIN_API_TOKEN`), and `x-forwarded-proto: https`. Webinar Rooms trusts `x-rooms-host` only with a valid signature, and then builds links, redirects, the staff sign-in return and the brand-address check on it.
- **Cookies:** only `wr_pass`, `wr_staff` and `wr_admin` are sent on. Every other cookie is removed, above all PubCommand's session and admin-gate cookies (they are `Domain=.pubcommand.com`, so the browser sends them to every organization host). Webinar Rooms sets its cookies without a `Domain`, so they stay host-only on that organization host; Next's proxy passes `Set-Cookie` through unchanged.
- The rewrite is synchronous (no await), so the middleware's body rule above does not apply: Next's proxy (http-proxy) streams the request body on from its buffered clone (up to `middlewareClientMaxBodySize`, 60 MB), so form posts and uploads (`POST /live/api/me/avatar`, 2 MB) pass unchanged, and streams the response back unbuffered. The room's live updates are Server-Sent Events (`/live/api/rooms/<slug>/stream`, `cache-control: no-store, no-transform`, so the compression middleware leaves it alone; a ping every 25 s); `experimental.proxyTimeout` is 120 s (the default 30 s idle limit was too close).
- Organization **custom domains** (Settings → Domains) are forwarded the same way with their own host as `x-rooms-host`: `/live` and `/live/*` on any custom domain (before the domain lookup, so still synchronous), and every path of a domain pointed at **Live Rooms** (target `/live`: `/` → `/live`, `/my-room` → `/live/my-room`, after the lookup; uploads go to `/live/api/*`, which never waits). `docs/DOMAINS.md` "Live Rooms". `app.`, `admin.` and the marketing host are not forwarded. No PubCommand page lives at `/live` on organization hosts (Live controls are `/rooms/<id>/live`).

Reserved organization slugs: `www`, `app`, `admin`, `api`, `platform`, `mail`, `status`, `docs`, `help`, `billing`, `auth`, `static`, `cdn`. Slugs are lowercase, 3–40 characters, `[a-z0-9-]`, and cannot start or end with a hyphen.

### The signed-in shell: sidebar and top bar

Organization pages and the platform console share one frame (`components/app-frame.tsx`).

- **Sidebar.** PubCommand's logo at the top links to the app host's home (`app.<root>/?home=1`, where you choose an organization). In an organization, the current brand's logo (Settings → Brands → Brand defaults) sits directly under it. Then the apps (organizations) or the console's sections.
- **Menu order and icons.** Platform staff with `platform.modules.manage` set the order of both sidebars in Console → **Apps → Menu & icons** (`/apps/menu`), which has two tabs. **Organizations menu**: drag the sections (the app categories; "Pinned" shows with no heading under Dashboard) and drag apps within and between sections, then **Save menu order**. A pencil next to each section and app renames it: section names are saved in the same setting (`label`), app names on the app's `app_cards.name` (its one name everywhere, also the dashboard card; audit `app_card.renamed`). The order is one platform setting, `sidebar_menu` (`features/navigation/menu-layout.ts`, `features/app-cards/store.ts`); apps and sections it does not mention keep their built-in place after the ones it does, and **Back to the built-in order** deletes it. Dashboard stays first, AI Agents MCP and Settings last. The same page uploads a round icon per menu item (every app, plus Dashboard, AI Agents MCP and Settings as `nav-dashboard`, `nav-agents`, `nav-settings`), a light and a dark theme version, stored on the item's `app_cards` row (`icon_light_*`, `icon_dark_*`; PNG, JPEG or WebP sniffed from the bytes, 512 KB at most) and served at `/api/app-cards/<id>/icon/<light|dark>?v=<updated>`. Without a dark version the light one is used for both; without either the item keeps its emoji. **Admin console menu** (`/apps/menu?menu=console`): drag the console's top-level entries and the pages inside each group (pages stay in their group), and rename any of them with the pencil; saved as platform setting `admin_menu` (`order` of entry keys, `group:<id>` or a link's href, `children` per group id, `labels` by key, and `showIcons`; `applyAdminMenuLayout` in `features/navigation/admin-nav.ts`), with the same "keep the built-in place" rule and a reset; each staff member still sees only the pages their permissions allow. **Icons** on the same tab: the **Show icons in the console menu** switch (off by default) and a light/dark icon upload per entry and page, stored on `app_cards` rows with ids `admin-<key>` (`adminIconId` in `features/navigation/admin-nav.ts`; e.g. `admin-group-reporting`). With the switch on, entries show their icon, or two letters until one is uploaded, and pages show theirs when uploaded; off, the console menu shows names only (two letters when collapsed). Audit `admin_menu.icons_toggled`. Audit: `sidebar_menu.reordered`, `sidebar_menu.reset`, `admin_menu.reordered`, `admin_menu.reset` (`platform_setting`), `app_card.icon_uploaded`, `app_card.icon_removed` (`app_card`). Platform AI agents at Platform Admin level make the same changes, and reorder the dashboard app cards and set their images, through `features/app-cards/menu-admin.ts` (the console's own save functions; MCP tools `menu_get`, `menu_set_order`, `app_image_set`, `app_card_update`, see `docs/AI-AGENTS.md`).
- **Collapse and dark mode.** On wider screens, **Collapse menu** sits at the bottom of the sidebar (`components/app-frame.tsx`, `components/sidebar-state.tsx`) and narrows the sidebar to its icons (organizations: the app icons; console: two letters in a circle per item; hover shows the name). In the collapsed menu, an app with sub-pages opens the app, and a console group opens the menu again. The phone menu always shows everything. Collapse is remembered in this browser (`localStorage` `pc-sidebar`, per host). **Dark mode** is each person's choice in **Your settings → Appearance** (`users.theme`, null = light; `setOwnTheme` in `packages/db/src/profile.ts`, audit `account.theme.updated`), so it is the same on every host; the shells pass it to `AppFrame` through `UserMenuModel.theme`. A small script applies both before the first paint as `data-theme` / `data-sidebar` on `<html>`, and the frame removes them when it unmounts. The footer's "By Agora StealthWorks" logo is black in light mode and white in dark mode. Dark mode swaps the Tailwind colors (`ink`, `muted`, `line`, `canvas`, `accent` are CSS variables) and maps white surfaces and the common light tints to dark ones in `app/globals.css`. It only applies to PubCommand's own screens: customers' public pages (websites, funnels, forms, Mini-Blogs) never load the script and stay light.
- **The sidebar follows the page you are on.** The console nav (`components/admin-nav.tsx`) and the organization nav and page title (`components/org-nav.tsx`) are client components that read the current page with `usePathname`: the shell's layout is not re-rendered between pages, so a pathname from the layout's request would keep the previous page highlighted.
- **Page tabs follow the page you are on, too.** Tab bars drawn by an app's `layout.tsx` (Reporting, Settings, Calendar, Brain, Websites, console Publications, Usage…) use `TabLink` (`components/tab-link.tsx`), which highlights itself from the browser's address. In a tab bar the tab with the longest matching path wins (`features/navigation/tab-active.ts`), the same rule as the sidebar.
- **Top bar, right side.** The **organization switcher** and, in organizations, the **Brand** picker, then your **user menu** at the far right: your picture (or initials) and name. It opens **Your settings**, **Downloads** and **Support** (all on the app host) and **Log out** (`POST /api/auth/logout`). Escape or a click outside closes it. On small screens the two pickers move into the phone menu (the sidebar drawer); the user menu stays in the bar. ⌘K (Ctrl+K) still jumps anywhere, by keyboard only; it also lists Your settings, Downloads and Support. Code: `components/user-menu.tsx`, `features/navigation/user-menu.ts` (links, built with `buildSiteUrl`), `features/navigation/load-user-menu.ts`.
- **Organization switcher.** Every organization you can open; the one you are in is ticked. Super admins and admins (once two-factor is done, when it is required) see every organization, not just their memberships; ones they are not a member of say "Super admin access". Below the list: the Platform console (staff) and All workspaces. With more than seven organizations, a search box filters them by name. Your settings and Log out are not in it (they are in the user menu), and neither are brands (the Brand picker). Code: `features/navigation/switcher.ts` (pure model), `features/navigation/load.ts` (memberships, staff), `components/site-switcher.tsx`.

### The app host (app.<root>)

- **App host pages** (home, What's new, Support, Downloads, Your settings; `components/app-host-frame.tsx`): platform staff get the platform console's own sidebar (`AdminNav` with its links going to the console) and the organization switcher; everyone else gets a plain top bar (logo and user menu) and no sidebar until they open an organization. The user menu sits at the top right.
- **Home (`/`).** A greeting with your picture; organization cards in each organization's branding (a banner in the organization's own branding (`organization_branding`: Settings → General → Organization logo, or the console's Organization logo; logo at `/org-logo/<orgId>`, for anyone signed in) or, without one, the primary color of its first branded brand with that brand's logo, served from the app host itself at `/org-logo/<orgId>/<brandId>` for members of that organization (a brand-limited member only their brand) and super admins, the organization name, your role, its brands, and an **Open** button; every card has the same black line under its logo and the platform's blue **Open** button, whatever the organization's brand color; your primary organization first). Super admins see **All organizations** (the console's own workspace included) and open any of them without being a member ("Super admin access"); everyone else sees the ones they belong to. Under the cards, PubCommand staff (only) see the platform numbers that used to be the console's Overview (organizations, active staff, platform audit events, each linking into the console). Then **Open platform console** for staff, **What's new** (the latest changelog entries, `features/changelog/load.ts`) and quick links to Support, Downloads and Your settings. Someone who is not platform staff and has exactly one organization never sees the home: it always sends them straight into that organization (the sidebar logo then simply reloads their organization's dashboard).
- **Your settings (`/account`).** Every signed-in person's own account, organization members and platform staff alike (it is the console users' "edit my account" page too): picture (upload or remove), name, position, primary organization (one of your active memberships; a membership that ends stops counting), social links (X, LinkedIn, Facebook, Instagram, YouTube, website: a handle becomes a link, links must be https on the right site) and password (set or change; changing it signs you out elsewhere). Email is shown read-only: there is no confirm-the-new-address flow, so support changes it. An organization's `/account` redirects here (keeping `?welcome=1` for invited people setting their first password). It always edits the real signed-in person, also while staff are viewing an organization as someone else. Actions: `server/account-actions.ts`; data: `packages/db/src/profile.ts`, rules: `packages/core/src/profile.ts`. Each change writes `account.profile.updated` (field names only, never values), `account.avatar.uploaded` / `account.avatar.removed`, or `account.password.*` to the platform audit and to the primary organization's audit.
- **Profile pictures** live in `user_avatars` (one row per person, PNG/JPEG/WebP, 512 KB at most), not on `users`, so loading a user never loads image bytes. The browser crops the picture to a centered 256 px square before upload; the server checks the type from the bytes and the size again. `GET /api/avatar/<userId>?v=<updated time>` serves it on every host to signed-in people (private cache, a year); without a picture, `components/avatar.tsx` shows initials on a color picked from the name. Deleting a user removes the picture and clears the profile.
- **Downloads (`/downloads`).** Everything people can download, from the list in `features/downloads/items.ts` (today the PubCommand Extension; add an item there for a new download).
- **Support (`/support`).** The support knowledge base.

## Staff and 2FA

`PlatformStaff` is the staff flag. Roles:

- `SUPER_ADMIN` — everything, including platform roles and groups (Admin → Roles, `platform.staff.manage`; see "Roles and groups" above), inviting and removing staff and editing PubCommand's own system emails (Admin → Emails, `platform.emails.manage`; see `docs/EMAILS.md`). Seeded for Stephen. Among super admins only Stephen's account can change staff, and only on `admin.pubcommand.com`.
- `ADMIN` — every permission a super admin has: every organization without a membership, platform AI agents, users, staff, plans, domains, deletes, system emails. One limit: an admin cannot remove a super admin. They cannot grant `SUPER_ADMIN`, and cannot demote, remove from staff, disable, delete, or change the email, password or 2FA of an active super admin (those accounts show read-only to them). The rule lives in `adminSuperAdminBlock()` (`packages/core/src/staff.ts`) and is enforced in `packages/db/src/accounts.ts` and `userDeleteCheck()`.
- `SUPPORT` — view organizations and users, create organizations, manage organization members, impersonate, read the platform audit.
- `BILLING` — retired: there are no billing staff. It can no longer be given (Users only offers Super admin, Admin, Support and Ops); an old row only views organizations. Plans are changed by super admins on an organization's console page.
- `OPS` — view and create organizations, manage members, suspend organizations, manage platform subdomains and apps (Admin → Apps), read the platform audit.

Staff are managed on the **Users** page (`admin.pubcommand.com/users`; the old `/staff` redirects to `/users?staff=1`). It has two tabs. **People** is one table of every person's account: picture (or initials), name and email, organizations with their role in each, platform staff role, last active (latest `sessions.last_active_at`) and status (active, disabled, deleted). **AI agents** (`?tab=agents`) lists every AI agent account (`ai_agents`, organization and platform agents): name and platform, organization, owner, last active and status (active, paused, removed); agents never appear among People. Filters: search (name, email or organization), **Staff only**, **Disabled**. Whoever may manage staff (the staff manager) adds staff there and changes a staff role from the row; removing staff, resetting 2FA and disabling an account are on the person's page (`/users/[userId]`). Each change writes a platform audit row.

### Console navigation

The console sidebar (`features/navigation/admin-nav.ts`, rendered by `components/admin-shell.tsx`) has top-level links and groups with sub-items; a group opens while one of its pages is current. A small "Admin Panel:" caption sits above the links. Organizations comes first (the console opens here; each organization shows its logo, its Organization logo or else its first branded brand's, in the list and on its page; there is no Overview page, its numbers are on the app home for staff), Users, Domains, **Apps** (App settings, Menu & icons), **Roles & groups** (super admins), **Master Brain** (Brain, BrainChat), Promo Analyzer, VidRipper, **Publications** (Publishers, Brands, Publications, Gurus, Unlinked, Manage: the registry's directories and record profiles, `platform.ispy.manage`), iSpy, Track Record, **Reporting** (Sales, Pub Size (publication list sizes), Sources; `platform.reporting.view` for super admins and Ops, Sources `platform.reporting.manage` for super admins; the same three are tabs on the Reporting pages). **Admin Settings** comes last (Emails, Usage, AI Agents MCP, Changelog, Platform Support; landing page `/platform`). Each link keeps its platform permission and is hidden from roles without it. The ⌘K palette lists the same pages ("Master Brain › BrainChat"). Plans are not in the console any more: every organization keeps a plan (new ones get the default plan), and which apps exist is set in Admin → Apps.

The **Organizations** page (`/orgs`) is a table: name, slug, brands, members, apps on, status (active, suspended, deleted), created, with **Edit** (the console page) and **Open org** (the organization's own site, `buildSiteUrl`, in a new tab). A search box filters by name or slug; the Deleted tab lists deleted organizations.

Creating an organization, adding or removing a member, and adding yourself require `platform.orgs.manage` plus an active staff row, confirmed TOTP, and a verified session. Each of those actions writes a platform audit row and an organization audit row. The create form asks for a name, a subdomain, a plan, and the first admin's email. It creates the default brand and workspace, owner and admin roles, and that admin's membership, then emails a sign-in link. When `RESEND_API_KEY` is unset the link is logged as `[magic-link]` and is never shown on the page in production.

**Staff 2FA is currently paused.** `STAFF_TWO_FACTOR_PAUSED` in `packages/core/src/platform.ts` is `true`, so no staff member is asked for an authenticator code, even when `REQUIRE_STAFF_2FA=true`. A password or magic-link sign-in opens the console. To turn 2FA back on, set the constant to `false` and set `REQUIRE_STAFF_2FA=true` on the web service. Every check goes through `staffTwoFactorRequiredBy()` / `staffTwoFactorRequired()` and `staffReady()`; the rest of this section describes behaviour when 2FA is on.

Lucia does not issue a second factor. Phase 1 implements RFC 6238 TOTP for staff only. The secret is encrypted with `AUTH_SECRET`. A staff session is created with `mfaVerified=false` and a signed gate cookie. Middleware rejects any admin-host session that does not carry a staff gate. Staff who have not enrolled, or who have not entered a current code, can open only `/2fa`. Pending enrollment does not open the console. The admin layout checks the staff row and `mfaVerified` again. Organization users are not prompted for 2FA in this phase.

Impersonation is a signed cookie plus a banner. It uses the target member's permissions. Start and stop are platform audit events. Mutations during impersonation are audited to both logs.

`platform_audit_logs` is append-only. The Prisma client refuses update and delete, and a database trigger rejects both.

## Auth

Lucia sessions. Magic link and optional password. SSO is an interface (`SsoHooks`) with no provider. The seeded super admin has no password.

Emailed links (`magic_links`, stored hashed, single use) each have a purpose: `login` ("Email me a link", 20 minutes), `invite` (organization, console and staff invites, 7 days) and `password_reset` (30 minutes). Asking again does not cancel earlier emails (people ask twice and click whichever arrives first, and scanned company mail arrives late); using any one link retires that person's other unused links of the same kind. `/api/auth/magic-link/verify` accepts `login` and `invite`, never `password_reset`. Opening the link (GET) only checks it and shows a **Continue** page; the click (POST, same-origin only) uses it up and signs the person in. This is so company email scanners, which open every link before the person sees the email, cannot use up the link. Someone signing in by link with no password yet goes to Your account to set one. The **Continue** button turns off after one click ("Signing you in…"), so a double click sends one POST (that button is the only guard against a fast double click: the first response, and its cookie, never reach the browser). When a link is refused but its owner is already signed in on that browser (the email opened again, or a second click after the first one finished), the route redirects on as if it had worked (to Your account to set a password when they have none); otherwise a used link gets "That link was already used…", which points to **Forgot your password?**, and unknown or expired links keep "That sign-in link is invalid or expired." The refused path never signs anyone in (`refusedMagicLink`, `signedInUserId` in `apps/web/src/lib/auth.ts`).

Invites take a pasted list (up to 50, `parseBulkInvites` in `packages/core/src/bulk-invite.ts`, optional role per line) everywhere people are invited: organization Settings → Users, the console organization page, console Users → Add staff members and console Users → Invite people to an organization. `runBulkInvites` (`apps/web/src/features/invites/bulk.ts`) adds each person on their own (one failure never stops the rest), emails each new invite its own link and reports who was invited, updated or skipped.

Sessions end after a period without activity: 12 hours by default, set per person in the console (Users → a person → Sign-ins and usage, `users.idle_timeout_minutes`). `readSession()` checks `sessions.last_active_at` and ends an idle session; every request counts as activity (written at most once a minute), and the in-app heartbeat counts only when the person touched the page. The 30-day Lucia expiry still caps a session. See `docs/USAGE.md`.

## AI

`AnthropicProvider` matches a completion-shaped interface and does not call the network.

## Storage

Objects, when a later phase uploads them, use:

`org/{organizationId}/brand/{brandId}/workspace/{workspaceId}/{moduleId}/{object}`

`storagePrefix()` builds that key. Phase 1 does not upload. The bucket is Railway bucket `pubcommand-files`. See `DEPLOY.md` for `S3_*`.

## Jobs and events

Modules declare jobs and events. The worker lists jobs, probes Redis when `REDIS_URL` is set, and does not attach a queue.

Scheduled jobs run inside the web app's job runner (`lib/jobs/runner.ts`). `JOBS_INCLUDE` / `JOBS_EXCLUDE` (comma-separated name prefixes) choose which jobs a server runs: the `ispy` Railway service runs the same app with `JOBS_INCLUDE=ispy.` so iSpy's mail polling, landing-page fetching and imports never run on the web server, and the web service sets `JOBS_EXCLUDE=ispy.`. Slot claims in `job_runs` stop two servers from running the same slot either way.

The Calendar's `editorial.calendar-sync` job runs every minute (`* * * * *`): it picks, in one SQL query, the connected Microsoft 365 and Google calendars (`calendar_sync_connections`) that a save asked for, that were never run or not checked for 15 minutes, and that are not backing off (`retry_after`), least recently synced first. Saves also run at most two connections right after the response (`after()`, the saver's own first), so changes reach the remote calendar within a minute either way. Removing a member or deleting an account drops that person's connections and subscribe links (`dropCalendarAccess`) (`modules/editorial/README.md`, Calendar sync).

A job can declare `acceptsDryRun`: a manual run (`runJobNow(name, actorId, { dryRun: true })`, from the platform MCP tool `run_job`) then gets `ctx.dryRun` and must write nothing; the run's details say `dryRun: true`. A dry run of any other job is refused, so it can never run for real by mistake. Admin → Jobs → Run now always runs for real.

## Phase 6, not built

Optional per-organization custom domains, for example `hub.agora.com`, added from inside the hub through the Railway API, with a DNS verification status screen. Phase 1 does not call the Railway API. New organization slugs work from the wildcard domain alone.

## Organization branding

An organization has its own look, separate from its brands' branding: `organization_branding` (one row per
organization, row-level security like every tenant table) holds a logo for light backgrounds, a logo for
dark backgrounds and a main color. Organization admins (`settings.manage`) edit it in **Settings → General →
Organization logo**; platform staff with `platform.orgs.manage` in the console (an organization → Organization
logo). Both writes are audited (`targetType: organization_branding`). It is shown on the organization's card on
the app host's Home (falling back to the first branded brand) and on the organization's sign-in page
(`<org>.<root>/login`: the logo and "Log in to <name>"; the logo is public at `<org>.<root>/org-logo`).
Code: `apps/web/src/features/org-branding/server.ts`, form `components/org-branding-form.tsx`.
