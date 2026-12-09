# AI Agents MCP

Claude, Grok, OpenAI and other agents can work inside an organization as members: they read
and write posts through PubCommand's MCP server. The sidebar's **AI Agents MCP** section manages them.

## The model

- **An agent is a member of one organization.** It has its own `users` row (email
  `agent-…@agents.pubcommand.invalid`, no password), an ACTIVE membership with a role, and an
  `ai_agents` row naming its **owner** (a person in the organization) and its **platform**.
- **A level decides what it can do** (see **Levels and effects** below). Agents set up before
  levels keep exactly their membership role's access ("Custom, kept from their role") until
  someone gives them a level.
- **No seat.** Seat counts skip agent users (`occupyingSeats` in `packages/db/src/provision.ts`
  and the console counts).
- **No browser sign-in.** `establishSession` refuses agent users. `readSession` ignores them, and
  magic links, password resets, admin-set passwords and invites to the reserved domain are refused.
- **One organization only.** The organization comes from the host the agent calls
  (`<org>.pubcommand.com/api/mcp`). The token is looked up with `tenantDb(thatOrg)`, so another
  organization's token is simply "not valid".
- **Owner leaves, agent stops.** A request is refused unless the owner is still an active member.
- **AI usage is the owner's.** Agents run on their own Claude, Grok or OpenAI account. PubCommand
  only serves the tools and never calls an LLM for them. Publishing a Mini-Blog post still runs
  the usual Brain/Calendar hooks, the same as when a person publishes.

## Levels and effects

Every agent has one **level** (`ai_agents.level`, defined once in
`packages/core/src/agent-levels.ts`):

| Level | Who sees it | What it can do |
|---|---|---|
| Org Viewer | organizations and console | Reads every app the organization has. No changes. |
| Org Editor | organizations and console | Viewer, plus create, edit and publish content (publishing still follows "Allow publishing by AI agents"). No deletes, merges, settings or admin. |
| Org Admin | organizations and console | Editor, plus the organization's admin functions, with deletes and merges only through undoable tools that need a reason. |
| Platform Viewer | console only | Reads any organization's Brain, calendar, track record and reporting, plus monitoring, usage and the Master Brain. |
| Platform Editor | console only | Platform Viewer, plus content changes in any organization. |
| Platform Admin | console only | Platform-wide admin changes (what "Can make admin changes" used to allow), with undoable deletes and merges. |
| Custom | both | Organization part: None / View / Edit / Manage per app (`custom_access.apps`). Platform part: the platform effects a platform admin turns on (`custom_access.platform`). |

Organization pickers only ever list the org levels (`ORG_LEVELS`). Agents that existed before
levels were migrated: organization agents became Custom with `access_from_role = true` (their
membership role, per-app access and groups apply exactly as before), platform agents became
Platform Admin when "Can make admin changes" was on, else Platform Viewer.
`allow_admin_actions` is still stored and kept in step by the save code (`agentLevelColumns` in
`packages/db/src/agents.ts`); read the level instead.

**Effects.** Every MCP tool declares an `effect`: `read`, `write` (create, edit, publish),
`delete` (delete, retire, merge, restore) or `admin` (organization or platform admin functions).
Viewers get `read`; Editors `read` and `write`; Admins all four. Custom gets what its access
reaches (any Manage app: all four; any Edit app: `write`), but an organization Custom agent's
`delete` and `admin` tools also need **Manage on that tool's own app** (`agentAllowsIn` in
`packages/core/src/agent-levels.ts`; the tool's app is its `permission`'s app, else its `area`,
`toolModule()`), so Manage on Charts never lets it delete in the calendar. A delete or admin tool
with no app is never offered to such an agent. The check is made in one place,
`toolOffered()` in `features/agents/tools.ts`: a tool is listed and callable only when the level
allows its effect **and** its own `available(ctx)` (the app is on and readable, the permission,
platform-only or organization-only) says yes. `delete` and `admin` tools always take a `reason`
(added to the schema when a tool does not declare one, and refused without it), and every
`delete` tool names its undo path (`undo`).

**The agent's access in an organization** is built in one place, `loadAgentSubject()`
(`packages/db/src/access.ts`), used by the MCP server (`authenticateAgent`) and by the page
bridge (`getOrgContext` in `lib/org.ts`):

- Org levels: the agent's own active membership (its brand limit applies) with the level's app
  permissions over the organization's apps: Viewer = each app's View, Editor = Edit (never an
  admin-class or `*.manage` permission), Admin = Manage.
- Platform levels, in any organization (no membership): Viewer = View, Editor = Edit, Admin =
  Manage. Platform agents never get the super admin subject.
- Organization agents set up before levels (`access_from_role`): their membership role, per-app
  access and groups, **minus** `AGENT_NEVER_PERMISSIONS` (an agent that copied an Owner or Admin
  role still never manages people, roles, agents or domains).
- Never, at any level: `agents.manage`, `settings.users.manage`, `settings.roles.manage`,
  `domains.manage`, `editorial.drafts.view_all` (`AGENT_NEVER_PERMISSIONS`, taken out of every
  agent's subject). `AGENT_NEVER` says it in words: no agent changes people's passwords, 2FA or
  sign-ins, changes people's roles or removes people, impersonates, manages platform staff, agents
  or agent users, domains or billing, purges organizations or users, or reads other people's promo
  drafts. Draft promos (`promos.lifecycle = 'draft'`) are also left out of every promo tool
  (`promo_search`, `promo_get`, `promo_results`, `promo_best_performers`, the Promo Model tools). Inviting a person into an organization is a
  Platform Admin tool only (`add_organization_member`: audited, needs a reason); no
  organization agent manages people.

**Page bridge.** The agent pass carries the level (`l`); the app re-reads the level from the
agent's row. Every agent is kept off `/agents`, `/account`, `/billing`, `/settings/domains`,
`/settings/users`, `/settings/roles` and `/settings/groups` (`BLOCKED_PAGES`); read-only browsing
may view roles and groups but never the people list. Below Admin, `submit_form` refuses a form
whose button (its text, `aria-label` or `title`, so icon-only "×" buttons count), title or intent
field says delete, remove, discard, archive, merge, purge, trash, clear, reset, unlink, retire or
revoke; an Admin's such submit is logged with target type `page_delete`.

Destructive server actions reachable from organization pages also call
`assertAgentMay("delete", "<app>")` (`lib/auth.ts`, a no-op for people) at their top: forms,
funnels (including discarding drafts), the calendar (delete, trash, purge, reset a template),
charts (including revoking API keys), website posts, Mini-Blog, research, testimonials, Track
Record (portfolios, positions, experts, categories, calls, files, fills, sources), Promo Packager
(components, packages, training examples), the Brain (notes, vault imports, attachments), iSpy
(emails, entities and merges, the Slack webhook), VidRipper videos, Publication Setup (categories,
unlinking an editor, archiving a publication or editor; restoring is not guarded), Promos (promos,
files, performance imports, lessons), Support profiles, deleting a brand and removing the Resend
key. A Custom agent needs Manage on that app. A refusal sends the request back to its page with
`?error=` (the agent sees "This AI agent's level does not allow that…"); without a page it throws
`AgentRefusedError` (`features/agents/agent-guard.ts`), which the bridge also recognizes.

**Read-only passes** (`v`: screenshots, QA, viewing as a role) use the agent's **own** level (a
Platform Viewer sees what a viewer sees; viewing as a role narrows it further). They are refused on
any request that is not GET or HEAD (middleware sets `x-pc-method`) or that sends a body, and
never open exports or downloads of people's details (opt-ins, SMS opt-ins, sign-up and form
exports, form reports, support bundles: `VIEW_BLOCKED_SEGMENT`).

**MCP annotations.** `tools/list` sends `title`, `readOnlyHint` (effect `read`),
`destructiveHint` (`delete` or `admin`), `idempotentHint` (reads) and `openWorldHint: false`
(`toolAnnotations`).

## Connecting

**The server is the PubCommand MCP, by Agora StealthWorks.** That name is used everywhere the
server is named: `serverInfo.title` on `initialize`, the OAuth `resource_name`, the Cursor
deeplink, the Connect page, the consent screens and the directory listings. `initialize` also
returns `websiteUrl` (the public page `<root>/mcp`) and `icons` (absolute addresses of
`/brand/icon-512.png`, 512×512 PNG, and `/brand/icon.svg`, built from the request's root domain),
and the server instructions start "PubCommand MCP by Agora StealthWorks." The shared names and
links are in `features/agents/mcp-brand.ts` (`MCP_NAME`, `mcpPublicLinks`).

**One address for every organization: `https://app.<root>/api/mcp`.** A key or a login says
which organization: on the app host the token is looked up across organizations (its own
organization then applies, exactly as on that organization's host), and the OAuth login screen
(`app.<root>/agents/connect`) asks which of the person's organizations to connect. Each
organization's own host (`<org>.<root>/api/mcp`) keeps working. Platform agents use the same address: on the
app host's login screen, full-access platform staff also see **Connect as a platform agent (all organizations)**
(`canConnectPlatformAgent`, `features/agents/platform-access.ts`). It opens the console's consent page
(`admin.<root>/agents/connect`, which checks the staff session and 2FA and picks the platform level) with the same
OAuth request (plus `via=app`). The console issues the code and answers with the app host's issuer as `iss`
(RFC 9207, `responseIssuer` in `oauth.ts`), since the client read the app host's metadata. The app host's token, revoke and MCP endpoints accept it: a token or
grant of the console workspace is served as a platform agent, and only when the agent's scope is `platform`
(`appHostOrganization` in `context.ts`, `organizationOfGrant` in `oauth.ts`). The console host
(`admin.<root>/api/mcp`) keeps working for platform agents too.

**Connect an assistant** (`/agents/setup` in an organization; the main button on the Agents
page) shows three cards, built by `features/agents/connect-cards.tsx`. Every card offers the
one-click way when there is one **and** the custom connector, which always works:

- **Claude.** "Add to Claude" while the Claude directory listing is live (see Listings below);
  always "Open Claude connectors" (claude.ai/settings/connectors), a copy-address button and three
  steps: Customize → Connectors → Add custom connector, name it "PubCommand MCP", paste the
  address, sign in with PubCommand. On Team and Enterprise an owner adds it once for everyone.
- **ChatGPT.** "Add to ChatGPT" while the ChatGPT listing is live; always the custom connector
  steps: Settings → Apps & Connectors (Developer mode may need to be on), add a connector with the
  address and OAuth sign-in, then sign in with PubCommand.
- **GrokBot.** In PubCommand, Cursor (the AI code editor) is called GrokBot (platform id
  `cursor`). **Add to GrokBot** opens Cursor's web install page in a new tab
  (`https://cursor.com/en/install-mcp?name=PubCommand MCP&config=<base64 {"url": …}>`, `cursorWebInstallLink`),
  which asks to open GrokBot and adds the one address; GrokBot then opens the login. Browsers often drop a click
  on the custom-scheme link silently, so that one is the small **Or open GrokBot directly** link
  (`cursor://anysphere.cursor-deeplink/mcp/install?…`, `cursorInstallLink`); both share `cursorConfigParam`
  (`features/agents/cursor.ts`). The card also shows "If GrokBot doesn't open" steps (Settings → MCP → add a custom
  MCP server) with the `mcp.json` entry to paste. Everything people see says GrokBot, never Cursor. GrokBot signs in with
  `cursor://anysphere.cursor-mcp/oauth/callback` or `http://localhost:8787/callback`, so editor
  app links (`cursor:`, `vscode:`, `vscode-insiders:`, `windsurf:`) are accepted as OAuth
  redirect addresses.
- **Advanced** (collapsed): API keys (the key form on the Agents page), Claude Code
  (`claude mcp add --transport http pubcommand-mcp <address>`), and any other MCP client.

The console's AI Agents MCP page shows the same cards for platform agents, with the console address
and no listing buttons (the listings point at the organization address).

**Sign-in is the same for one-click and custom connectors.** The app opens PubCommand's sign-in
page; the person logs in with their own PubCommand account, picks the organization if they have
several, and approves. The consent screens (org, app and admin hosts) show the PubCommand logo,
"{app} wants to connect to the PubCommand MCP", the connecting app's icon when it registered a
safe one, and the "by Agora StealthWorks" footer.

**Listings (console → `/agents/connectors`, super admins).** The Claude and ChatGPT directory
listing addresses are the platform setting `mcp_listings` (`{ claudeUrl?, chatgptUrl? }`,
`features/agents/mcp-listings.ts`). Addresses must be https on claude.ai / claude.com or
chatgpt.com / openai.com; a bad stored value is ignored. Saving is audited
(`agents.mcp_listings.updated`, target `platform_setting` / `mcp_listings`). As soon as an
address is saved, every Connect page shows the one-click button: no deploy. The page also shows
the listing kit's links and the cards as organization members see them. The submission texts are
in `docs/MCP-CONNECTOR-LISTING.md`.

**Public pages (root domain).** `<root>/mcp` explains the PubCommand MCP, the address, how to
connect in each assistant and the organization levels in plain words (the listings'
documentation link and `websiteUrl`). `<root>/privacy` is the privacy policy for data collected
through the MCP (the listings' privacy link and `op_policy_uri`). There is no terms page yet, so
`op_tos_uri` is left out.

The MCP server is `POST /api/mcp`: Streamable HTTP, stateless, JSON responses. Code:
`apps/web/src/features/agents/mcp.ts` and `tools.ts`.

- **OAuth (Claude and ChatGPT connectors).** The connector gets a 401 with
  `resource_metadata`, reads `/.well-known/oauth-protected-resource` (`resource_name`
  "PubCommand MCP") and `/.well-known/oauth-authorization-server` (with
  `service_documentation` = `<root>/mcp` and `op_policy_uri` = `<root>/privacy`; the middleware
  rewrites these to `/api/oauth/*` on organization, app and admin hosts), and registers itself
  (`/api/oauth/register`, dynamic client registration). Its `logo_uri` and `client_uri` are kept
  only when they are https addresses of 300 characters or fewer (`agent_oauth_clients.logo_uri`,
  `client_uri`); anything else is ignored. It then sends the person to `/agents/connect`, where
  they sign in with their PubCommand account and approve. The code is traded at
  `/api/oauth/token` with PKCE S256 for a 1-hour access token (`pcat_`) and a 60-day refresh
  token (`pcar_`), rotated on every use. A replayed code or a reused refresh token revokes that
  connection.
- **API key (Grok, the OpenAI/Claude APIs, scripts).** A `pca_` key is made in AI Agents MCP and
  sent as `Authorization: Bearer pca_…`. It is shown once and stored as SHA-256.

## Tools

`whoami`, `list_brands`, Websites (`list_websites`, `list_editors`, `list_website_posts`,
`get_website_post`, `create_website_post`, `update_website_post`), Mini-Blog
(`list_miniblogs`, `list_miniblog_posts`, `get_miniblog_post`, `create_miniblog_post`,
`update_miniblog_post`), Publication Setup (`publication_fields`, `list_publications`,
`get_publication`, `create_publication`, `update_publication`, `archive_publication`, `list_gurus`,
`get_guru`, `create_guru`, `update_guru`, `link_guru`, `unlink_guru`; organization agents need
`pubsetup.manage`, platform agents work in any organization and change things only at Platform Admin level
(Publication Setup is admin work); a guru's photo can be given as `photo_url`; a publication's Pub type is
`pub_type` (read in `list_publications` / `get_publication`, set with `create_publication` / `update_publication`,
saved to its Publications record); a publication's publishing schedules (one per category: Issue, Update,
Livestream, each optional) are read with `get_publishing_schedule` (read: `schedules.issue`, `schedules.update`,
`schedules.livestream`, null when not scheduled, plus `summary`, `frequency` and `usual_writer`) and set with
`set_publishing_schedule` (admin: `category` issue (default) / update / livestream, kind daily (every day, weekends included; holidays default keep) / weekdays / weekly with days / biweekly with days (every other week, counted from the week of `starts_on`, default this week; returned as `first_week_starting`) /
monthly nth weekday or day / custom dates / none (on an update or livestream, none removes it), holiday rule skip /
next / keep, send time, plan-ahead weeks (`ahead_weeks` 1–26 or "indefinite": a rolling window that never ends, 2 weeks ahead for daily and weekdays, 6 for weekly and biweekly, 3 months for monthly, 6 months for custom dates), start and end, notes, usual writer by guru name or id (one per publication;
left alone unless `writer` is sent, "" clears it); it saves through Publication Setup's own schedule save, replaces
only that category's schedule, and the frequency word follows the Issue schedule; every schedule's slots are linked calendar items that follow the schedule; `add_to_calendar` / `addToCalendar` are still accepted and ignored, since there is no switch any more).
`set_publishing_schedule` follows the same rule as Settings → Calendar → Publishing schedules: an organization agent
may use it with `pubsetup.manage` in the brand **or** Calendar settings (`canCalendarSettings`: `settings.manage` or
`editorial.settings`, org-wide, Calendar app on). With two doors it has no single `permission`; `run` checks both,
and its app for Custom agents' Manage check is Publication Setup (`area: "pubsetup"`).
`frequency` is no longer a publication field: `create_publication` / `update_publication` still accept it and keep it
as the old note while the publication has no schedule with slots, and otherwise leave it alone and say so; see
`modules/pubsetup/README.md`) and the Brain (`search_brain`, `read_brain_note`, `list_brain_notes`,
`save_brain_note`).

iSpy (`features/agents/ispy-tools.ts`; listed when the organization has iSpy and the agent can
read it): `ispy_feed` (emails, filtered by feed, kind INTERNAL/EXTERNAL/AFFILIATE, type, publisher,
publication, list, guru, topic, search, dates and re-sent only; sorted by date, type, sender,
subject or times seen; paged), `ispy_email` (one email: text, links, why it was routed there,
sender and deliverability facts), `ispy_copy` (one copy: every send with date, list, kind and
subject, takeaways, offer, topics), `ispy_promo` (landing page, aliases, transcript link or not
detected, sightings, copies), `ispy_promos` (a week's Promo Radar, sortable), `ispy_trends` (a
week's niche-wide trends), `ispy_registry` (publishers, publications, lists with their type and
gurus; search, or the linked dropdown options), and `ispy_alerts` (reuse, new-subject and frequency
alerts). BrainChat in the console has the same read tools over both feeds (see below). All read-only, limited to the feeds the organization sees; "internal" means the
organization's own linked publications. See `modules/ispy/README.md`.

Insight tools (`features/agents/insight-tools.ts`, all read-only). Organization agents read their
own organization and need the app's read permission in the brand; platform agents pass
`organization` (slug or id) and optionally `brand`:
- `ticker_lookup` (`performance.read`): everything about one stock in one call:
  - the Track Record trades of the ticker in every tracked publication, with the publication's editors and a summary per publication;
  - the editors whose bios, credentials or track-record text mention the company or ticker;
  - for platform callers, Master Brain notes that mention it, returned as unverified claims from promo and email copy.
  
  Platform callers search every organization unless they name one. Organization agents search their own organization and the brands they may read.
- Track Record (`performance.read`): `track_record_publications` (each tracked publication's record
  by period: opened, closed, winners, win rate, average and weighted return, days held, benchmark,
  best trade; returns as percentages) and `track_record_trades` (one publication by pub code; filter
  by status, from/to dates and symbol; with a summary of the matching trades).
- Promo Analyzer (`promo.read`), on Promo Model v1 data (`docs/PROMO-MODEL.md`); merged duplicates are
  always left out and no tool returns Reporting sales money (only the imported IRIS rows keep their own figures):
  - `promo_search`: the brand's promos, newest first, each with `predicted` (band, percentile 0-100,
    `pre_mail` or `backtest`), `results_tier` (Top 10%, Upper, Middle, Lower, Bottom 10% from the
    same-list pull rank; null with no result yet), `mail_month`, `mail_date` with `mail_date_source` (`reporting`: Reporting's earliest mail date for the creative code;
    `planned`; `approx`) and `mailed_again` (later mail months), bucket and creative code. `promo_get` and
    `promo_model_get` carry the same mail-date fields. A promo whose publication's type is its own group or not
    graded (Pro) has no bucket: `promo_get` and `promo_model_get` add `not_graded` ("Not graded yet: Pro is its own
    group.") and `publication_type` ("Pro"), and the publication carries its `type` name. Saving a publication from
    any tool checks its type against Console → Admin Settings → Publication types.
    `legacy_score` / `legacy_best_performer` appear only when the retired review had them.
  - `promo_get`: one promo's publisher, publication (name, pub code, funnel) and gurus from the Publications registry
    (`linked: false` when it is only the promo's old text), `bucket` with `bucket_source`, breakdown, prediction (band, percentile, parts with details, context,
    late, model version), `results` from the current same-list pull (rank, tier, lists, measured), the
    top 8 held copy factors that moved it (helps or hurts), versions and codes; the imported IRIS rows
    as `iris_results`; `legacy_review` (the retired 1-10 review) only for old analyses with a scorecard.
    A merged promo points to the one it was merged into.
  - `promo_results`: `source` `pull` (default: the same-list results of the brand's promos, best first:
    promo, code, bucket, pull rank, tier, lists, measured), `iris` (the imported IRIS rows, as before) or `both`.
  - `promo_best_performers`: Top 10% and Upper same-list results by pull rank (`basis: "results"`),
    then promos with no result yet predicted High (`basis: "predicted"`); never the retired score.
    Promos starred in the old Analyzer follow as `legacy_starred`.
  - `promo_lessons`: the brand's copy lessons.
  Shared shaping (prediction, factors, tiers) is in `features/agents/promo-model-json.ts`; the rows come
  from the Promo Directory's `brandDirectoryRows` (`features/promo-model/directory.ts`).
  Platform callers (BrainChat) can name `organization: "pubcommand-console"` to read the console
  workspace, which holds the 114 promos imported from the OxfordHub analyzer and all imported promo results.
- Promo Model (`promo.read`, `features/agents/promo-model-tools.ts`): `promo_model_get` (one promo's
  Promo Model v1 view: the prediction's band, percentile in its front-end or back-end bucket, the copy /
  product-average / head-to-head parts, `pre_mail` or `backtest`, late, model version and, once measured,
  where it landed; the scoring state; the breakdown; the top 15 copy factors with their rule status and
  whether they help or hurt; the versions with label, status and band; the codes). It never returns the
  copy text, sales or revenue. Platform callers name the `organization`; BrainChat has it too.
- Agora sales (platform callers only; never listed for organization agents): `sales_report`
  (Reporting → Sales grouped by creative code, pub or affiliate for New York dates, with totals; optional `market` all, financial or health; same
  filters as the Reporting page) and `sales_breakdown` (one row broken down).
- Agora email sends (platform callers only, same Reporting permission as sales): `mailings_report` (Reporting →
  Mailings for mail dates, grouped by send, list, pub, sender, offer or day: mailed, open and click rates, revenue and
  revenue per 1,000 mailed, with totals; optional `market` and the page's filters) and `mailing_send` (one send: its
  offers, its list's last 30 days and the iSpy emails matched to it). BrainChat's router sends both with the sales tools.

**BrainChat** (console, `/brain/chat`) uses these agent tools as well as its own Master Brain tools.
`features/agents/chat-tools.ts` builds a read-only platform context for the signed-in staff member
(`staffChatContext`, never admin changes) and adapts an allowlist of tools (`BRAINCHAT_AGENT_TOOLS`)
to BrainChat's strict schemas (`toChatTool`: every property required but nullable; value limits move
into descriptions, `strictSafeSchema` in `packages/ai`). Agora sales go only to staff whose role has
`platform.reporting.view`. Before each answer the **Jev turn router**
(`features/brain-chat/router.ts`) asks TypeSafe's Jev decision model, in one call of about 0.2 s,
how much work the message needs (quick, normal, deep → effort low, medium, high) and which tool
groups it needs (Track Record, Promos, Sales, iSpy, Publications, Support; a group is sent at 35%
or more). The Brain tools, `list_organizations` and `ticker_lookup` are always sent. Answers use standard speed. Claude's fast mode (up to 2.5× faster output, at a premium price) is off. It can be turned on with `BRAINCHAT_FAST=on`, and it then falls back to standard speed on a fast-mode rate limit. The prompt asks BrainChat to:
- write one short line about what it is checking;
- run independent tools together;
- stop looking once it can answer. The decision is shown as the
first activity line ("Planned the answer: …"). Without `JEV_API_KEY`, or when Jev is slow or fails,
every permitted tool is sent at medium effort. The Jev client is `packages/ai/src/jev.ts` (`askJev`).

Model providers: every AI feature, the agents and the Promo Model's production readers call Anthropic
(`packages/ai`, `ANTHROPIC_API_KEY`). The one exception is the console's Promo Model → Playground, where staff
test other models (Gemini, GPT, DeepSeek, other Claude models) as the promo readers through OpenRouter
(`packages/ai/src/openrouter.ts`: `OPENROUTER_API_KEY` for work a person starts, `OPENROUTER_API_BG_KEY` for the background
jobs, `OPENROUTER_API_DEV_KEY` outside production; DEPLOY.md); it never changes which model production or the agents use
(`docs/PROMO-MODEL.md`, Reader playground).

The Brain tools see what a person of that brand sees: the brand's notes and other brands'
SHARED notes (`modules/knowledge/visibility.ts`). They need `knowledge.read`, and `save_brain_note`
also needs `knowledge.write`. Saved notes are private to the brand, carry source `ai-agent`, and
learn up into the Master Brain like any taught note. An agent can update only notes it saved
itself. No tool calls PubCommand's LLM: the agent's own AI reads the search results. An app's tools are listed only when the app is on and the agent can
read it. Each call checks the agent's permission in the post's brand.

### Platform Support and the changelog (every agent reads; Platform Admin agents edit)

`support_tutorials_search` (search PubCommand's own how-to tutorials; with no query it lists them),
`support_tutorial_get` (one tutorial in full, by slug) and `changelog_list` (what changed in
PubCommand, newest first: date, title, plain summary, apps, and with `details=true` the technical
"Read more"; filter by `app`). Code: `features/agents/support-tools.ts`. Platform agents read every
audience; an organization's agent reads the audiences its own agent user qualifies for
(Platform Wide, plus Org Admin when its role has `settings.manage`) and only tutorials for apps its
organizations have. A search that finds nothing is kept as an unanswered question in the console's
Support page. Platform Admin agents also get `support_tutorial_create`
(publish a NEW tutorial: `slug` (new, lowercase words joined by hyphens), title, summary, `text` in
Markdown, audience (default platform-wide), app, section (default Apps), order (default 100); live at
once, audited as `platform_support.article.created`), `support_tutorial_update` (rewrite a tutorial:
slug plus only the fields to change: title, summary, `text` in Markdown, audience, app, section, order;
that is every field a person can edit, and guides have no drafts) and `support_tutorial_retire` (take
a tutorial down, or `restore=true`). They work exactly like a super admin in the console (Platform
Support → **New tutorial**, or a guide's Edit; `features/platform-support/editing.ts`): the same checks,
kept when the repository syncs, audited as `platform_support.article.*` with the agent's id;
generated articles cannot be changed. See `docs/SUPPORT-KB.md`.

### Your organization's publications in the registry, and Pub Size (organization agents)

Code: `features/agents/org-registry-tools.ts`. An organization agent can manage its **own organization's**
publications in the Publications registry (the one record of each publication: name, aliases, pub code,
publication type; `docs/DATA-MODEL.md`) and their mailing lists:
`list_registry_publications`, `get_registry_publication` (with its lists and gurus),
`create_registry_publication` (name, pub code, funnel, brand), `update_registry_publication` (name, aliases, pub
code, funnel; send only what changes), `create_registry_list` and `update_registry_list` (name, editorial or
dedicated, type, synonyms). `funnel` is the publication's type: a key or name from the site-wide list (Console →
Admin Settings → Publication types: `front_end`, `back_end`, `pro`…), checked against that list (an unknown type is
refused with the allowed names; `""` clears it).

- **What "its own" means.** A registry publication belongs to the organization when its publisher is linked to the
  organization (Console → Organizations → Publisher), the publication is not linked to another organization, and its
  brand (the publication's linked brand, else its registry brand's, else the publisher's, else the organization's only
  brand) is one of the organization's brands. Another organization's publications, competitors and unlinked records
  are never listed, and a request naming one is refused with a clear message.
- **Permission.** Publication Setup admin rights (`pubsetup.manage`) in the publication's brand: the right a person
  needs to manage the organization's publications. A brand-limited agent only sees its brand's publications.
- **Same rules as the console.** Saves go through the registry's own code (`saveRegistryPublication`,
  `editPublicationIdentity`, `saveRegistryList`): a name or alias another publication of the publisher already has is
  refused (no duplicates; staff merge), a pub code is unique per publisher, a renamed publication keeps its old name as
  an alias, a new list is refused when the publication has a list with that name or synonym, and the Publication
  Setup record, promos and Brain notes follow. A new publication goes under the organization's own publisher (and
  its registry brand for the brand picked), and gets its Publication Setup record when it has a pub code and a brand.
- **No delete, archive, merge or move.** There are no such tools, and arguments asking for them are refused: staff do
  that in Console → Publications.
- **Audit.** Every change is on the platform audit and on the organization's (`ispy.publication.created` /
  `.updated`, `ispy.list.created` / `.updated`, target `ispy_publication` / `ispy_list`; the actor is the agent's
  user).

`pub_sizes` (read-only): list sizes (active unique customers) and growth over 1, 7, 30 and 365 days from
Reporting → Pub Size (`docs/REPORTING.md`), largest first, optionally for one `pub_code`. Organization agents need
`performance.read` (the read right of the other performance insight tools) and see **only the pub codes of their own
organization's registry publications** (the rule above), each named from their own record, plus
`codes_without_size` (their pub codes not in the daily sheet). Platform agents see every pub code, or pass
`organization` for one organization's. Organization agents still get no Agora sales tools. A Pub Size row counts as the organization's only when the registry publication the report matched to that code is one of its own (pub codes are unique only per publisher), and agents cannot give their publications a pub code that a publication outside their organization already uses.

### Menus, app images and logos (platform agents; changes need Platform Admin)

Code: `features/agents/console-tools.ts`. Every platform agent reads; changes need **Platform Admin
level** and a `reason`, and go through the console's own save functions
(`features/app-cards/menu-admin.ts`, `features/org-branding/staff.ts`), so the checks and the platform
audit rows are the same as a super admin's, with `agentId`, `agent` and `reason` added to the metadata.

- `menu_get`: the organization sidebar's sections and apps in order (one order for every organization;
  section ids, app ids), the console sidebar's entries and pages in order (keys), every menu item's
  round icon (light, dark, else its emoji; apps plus `nav-dashboard`, `nav-agents`, `nav-settings`),
  and the dashboard app cards (order, name, on the dashboard, image).
- `menu_set_order`: `menu` = `organization_sidebar` (`sections` [{id, apps}]), `console_sidebar`
  (`order`, `children` per group) or `app_cards` (`app_ids`; the rest keep their order after them);
  `reset: true` goes back to the built-in order (sidebars). Audit: `sidebar_menu.reordered` / `.reset`,
  `admin_menu.reordered` / `.reset`, `app_card.reordered`.
- `app_image_set`: `slot` = `card` (the dashboard card image, PNG/JPEG/WebP up to 2 MB) or
  `icon_light` / `icon_dark` (the round sidebar icon, up to 512 KB); `image` is a public https address
  or `data:image/…;base64,…` (fetched safely by `remote-image.ts`); `remove: true` goes back to the
  default artwork or the emoji. Audit: `app_card.image_uploaded` / `image_removed`, `app_card.icon_uploaded` / `icon_removed`.
- `app_card_update`: an app card's `name` (empty: the app's own name) and `on_dashboard`. Audit `app_card.updated`.
- `organization_branding_get` / `organization_logo_set`: an organization's own logo and color, and each
  brand's (`brand`), like Console → Organizations → the organization. `slot` auto (filed by its artwork),
  light or dark; `remove` light, dark or both; `color` (left out keeps the current one). Audit:
  `organization.branding` (`organization_branding`) or `organization.brand.branding` (`brand`), plus the
  organization's own audit row.

### The Permissions tab (Console → AI Agents MCP → Permissions)

The console's AI Agents MCP pages (super admins) have the tabs **Agents · Requests · Permissions ·
Connectors** (`app/sites/admin/agents/layout.tsx`, `TabLink`). `admin.<root>/agents/permissions`
shows the plain summary of every level (from `AGENT_LEVELS`), what no agent ever does, the pages
agents cannot open, and one table: tools down the side, grouped by app or area (collapsible), and
the six levels across the top (Org Viewer, Editor, Admin, Platform Viewer, Editor, Admin) with a ✓
where the level gets the tool. It is built from the tool registry (`features/agents/catalog.ts`
`toolCatalog()` and `levelToolMatrix()`): a tool's lowest level comes from its effect, raised to the
level whose app permissions include every permission its `available(ctx)` checked (recorded with a
made-up agent) plus its optional `permission` field (e.g. `websites.write`). New tools appear
without editing the page. `catalog.test.ts` snapshots the matrix, so every change to who gets which
tool shows up in review.

### Editorial calendar (Calendar app)

`features/agents/calendar-tools.ts`, for a brand's events, issues and promo projects (kind `promo`):
- `calendar_options`: the field keys of each kind, the brand's event stages, types and formats, issue statuses and
  types, the brand's promo project stages (Settings → Calendar), its registry publications (pub codes), the gurus
  linked to them (for promos), channels, repeat choices, and `registry`: the organization's own Publications registry publications, gurus and lists, which events
  (`publication`, `gurus`) and issues (`guru`, `list`) link by id or name. Unknown registry names are refused, never
  created. A guru name that matches several gurus is never guessed: it is kept as typed (a guest host, or the issue's
  writer), goes on Settings → Calendar → Needs linking, and the tool's message says so (send the id to link it).
  An issue's `list` must be a list of its publication (another publication's list is refused, naming the right ones),
  and changing an issue's publication clears its old list. `hosts` (guest hosts) and an issue's `writer` are for
  people who are not gurus, and a typed name that is one of the organization's gurus is linked to that guru.
- `calendar_list`: what is on the calendar between `from` and `to` (default today plus 30 days): events whose window
  overlaps, issues mailed, promo projects launching or targeted; filter by `kinds` and an issue `publication`.
- `calendar_get`: one event (with its series), issue (body) or promo project (stage, publication, gurus, copywriters,
  dates, links, sent copy platform versions). Draft copy is never returned here (the promo draft tools below). Send results are in Reporting (console
  agents: `mailings_report`, `mailing_send`).
- `calendar_create` / `calendar_update`: `kind` plus `fields` (only the fields sent change on an update). A repeating
  event (`repeat`) becomes a series; `series_scope` `following` changes this and every later occurrence. A new
  promo project gets a draft promo in the first stage unless `stage` names another; `copywriters` (member names) only
  on create. Events and issues link to a project with `promo` (its id or title). An issue's `issueType` is its type:
  `issue` (default), `update`, `livestream` (each fills the matching slot in Calendar → Editorial Calendar) or `promo_launch`
  (the send that launches a promo; no Editorial Calendar slot). Labels such as "Livestream" or "Promo Launch" are accepted;
  anything else is refused. A new issue with `promo` and no `issueType` is a `promo_launch`. `calendar_get` and
  `calendar_list` return it, `calendar_list` filters by it (`issueType`), and `calendar_options` lists the four.
  An issue's `restrictions` are its content restrictions (who the content is for): an array of names or ids from the
  brand's list in Settings → Calendar ("Unlimited", "Pro"…), the whole list (`[]` clears; leaving it out keeps them).
  Unknown names are refused and never added to the list. `calendar_get` returns them as `{ id, name }`,
  `calendar_list` as names and filters by one (`restriction`), and `calendar_options` lists the live entries.
  `calendar_get` returns `schedule` (the slot an item was put on the Calendar for by its publishing schedule:
  publication id, category, date, `editedByPerson`) and `offSchedule`; `calendar_list` returns `fromSchedule` and
  `offSchedule` per issue. Removing a linked item skips its slot.
  `calendar_update` never moves a draft promo into the launch stage: it says to use `promo_go_live`.
- Promo drafts (`features/agents/promo-draft-tools.ts`, organization agents only): `promo_drafts_list` (read: a
  project's drafts with uploader, date, note, score and the change since the previous draft; only the count and when
  the copy opens when the agent may not read them), `promo_draft_get` (read: one draft with its copy and analysis),
  `promo_draft_analyze` (write, `editorial.write`: queues the Promo Analyzer score for a draft, default the newest)
  and `promo_go_live` (write, `editorial.write`: makes a draft the live promo, as Go Live on the project page). An
  agent reads drafts only as the person it works for (its owner): the project owner, the people on the project, or
  anyone once the copy has opened. It never holds View promo drafts, so it never reads other people's drafts. There
  is no agent tool to upload or remove a draft: people do that on the project page.
- `calendar_move`: reschedule an event (its whole window moves with the event date), an issue's mail date or a promo's
  launch or targeted date.
- `calendar_delete`, `calendar_trash`, `calendar_restore`: events and issues go to the trash and come back; a promo
  project is taken off the Calendar (its promo stays) and cannot be restored here.

Organization agents work only in their own organization's brands: `editorial.read` to read, `editorial.write` to change.
Platform agents name the `organization` and change things only at Platform Editor level or above (deletes and restores: Admin). Saves go through the
calendar's own save functions (`features/calendar/records.ts`, `features/promo-projects/records.ts`), so validation,
the audit log, project history, launch events and Brain notes are those of a person's save. Stages and statuses must
be from the brand's lists; a promo project's publication must be one of the brand's registry publications and its
gurus ones linked to them, and an event's or issue's registry links must be the organization's own records (never
created from text). See `modules/editorial/README.md`.

### ChartBuilder (charts)

`features/agents/chart-tools.ts`. The chart editor saves from the browser with a JSON server action, so these tools
replace the page tools there:
- `chart_options`: every allowed value (periods, intervals, sizes with pixels, chart types, performance colors, compare
  modes, y-axis range, decimals, fonts, headline tokens, and which design fields a full spec can set), the
  organization's templates and the brand's projects.
- `list_charts` (filter by project or words) and `get_chart` (settings, figures computed from the data, warnings, the
  editor link and file links: PNG, JPG, SVG, PDF, AI on the organization's host; `include_spec` adds the full spec).
- `create_chart` / `update_chart`: the bot API's short request (ticker or CSV data, template, period or from/to,
  interval, compare lines, chart type, size, title, subtitle, footers, headline with tokens, name, project) or a full
  spec. An update changes only the fields sent; a template restyles the chart and keeps its data and words.

Organization agents need `charts.read` or `charts.write` in the brand (everyone who can open ChartBuilder makes charts);
platform agents name the `organization` and save only at Platform Editor level or above. Saves go through ChartBuilder's
`saveChart`: the server fetches the data again, every figure comes from it, and the audit log and Brain note are the same
as a person's. See `modules/charts/README.md`.

### Content Aggregator (organization agents, GrokBot)

`list_aggregator_feeds`, `get_aggregator_feed` and `search_aggregator_articles` (read: aggregator.read or .write) and
`add_aggregator_article` and `add_aggregator_source` (write: aggregator.write). Organization agents only. The agent
works with its owner's feed access (own, shared with the owner, or shared with the organization; admins every feed),
and adds only to feeds the owner may edit whose "Who collects" is GrokBot only or PubCommand and GrokBot, and that are
running. Articles go through the same reading pipeline as PubCommand's own runs (dedupe, muted sources skipped, data
types, tickers, charts, Content Library), tagged `grokbot`, and are audited (`aggregator.article.added`,
`aggregator.source.tracked`). A muted source stays muted. Content Aggregator → Settings shows the GrokBot link,
`mcp.json` and copy-paste instructions (`features/aggregator/grokbot.ts`). Details: `modules/aggregator/README.md`.

### Live Rooms bots (organization agents)

`features/agents/rooms-bot-tools.ts`. An organization agent acts as the brand's Webinar Rooms bot with the bot key an
organization admin stored on Live Rooms → Bots → **Use with AI agents** (`rooms_bot_keys`, one per brand, encrypted with
`AUTH_SECRET`: AES-256-GCM, purpose `rooms-bot-key`):

- `list_room_bot_channels` (read): the bot and the channels it may read and post in (its brand's channels it is ticked
  on, with each channel's room, locked and closed). `GET <ROOMS_API_URL>/api/bot/channels`.
- `read_room_chat` (read): `channelId`, optional `since` (ISO time): up to 100 visible messages, oldest first, and
  `latest` to pass as the next `since`. `GET <ROOMS_API_URL>/api/bot/messages?channel=&since=`.
- `post_room_message` (write): `channelId`, `body` (up to 2,000 characters), posted under the bot's name.
  `POST <ROOMS_API_URL>/api/bot/messages`. Audited as `rooms.bot.agent_posted` (target `room_message`, no chat text).

Each takes an optional `brand` (id, slug or name); without it the agent's default brand is used when it has a key,
else the only brand with one (several: the agent must name one). Reading needs `rooms.read` in the brand (Viewer),
posting `rooms.live` (Editor and up). The key goes only into the `Authorization: Bearer` header to Webinar Rooms (`ROOMS_API_URL`)
(`roomsConfig().baseUrl`), never into a URL, a result, an error or a log, and Webinar Rooms' own error text is not
repeated. Webinar Rooms still limits the bot to its own brand's channels it is ticked on. Details:
`modules/rooms/README.md`.

### Content Library (platform agents)

`search_content_library` (read, platform agents only: `features/agents/content-library-tools.ts`) searches the Content
Library, the notes Content Aggregator feeds learn (article big ideas and summaries, writing-voice notes, daily summaries,
chart descriptions), which are not attributed to any organization. Words use full-text search (plus exact topics or
sites); filters: kind, ticker, since/until (when the note was last written); paging with `offset` / `next_offset`.
Organization agents never see it, because its notes come from every organization's feeds.


### Using the apps (every app, through its own pages)

`list_app_pages`, `open_page` and `submit_form` let an agent use any app the way a person does:
Funnels, Forms, Calendar, Testimonials, Research, Websites, Mini-Blog and the rest, including
apps that have no dedicated tools. `open_page` shows a page's text, its links and every form on it
(fields with labels, current values and choices, plus its buttons). `submit_form` fills in the
fields it is given, keeps the others as they are, presses a button and runs the app's own server
action. It returns the app's message (for example "Saved.") and the page it lands on. File fields
take a public https image address or the file itself as `data:image/png;base64,…` (PNG, JPG, GIF or WebP; a local file path cannot be read).

How it works (`features/agents/page-bridge.ts`): the MCP server requests the app's own pages
internally and adds a signed agent pass (`x-pc-agent`, HMAC with `AUTH_SECRET`, two-minute life,
`features/agents/assertion.ts`). `readSession()` turns a valid pass into the agent's user, after
re-checking that the agent is not paused or removed and its token is live. So every page and
action runs with the agent's own permissions, brand access and audit logging, exactly as for a
person. A pass never works as a browser login, and agents still cannot sign in with cookies.

Editors that save from the browser without a form have their own tools. For a funnel's Design,
Home page and Offer section: `get_funnel_editor` returns the current JSON, the choices (forms,
SMS forms, module and page targets, form themes, and `fonts`: the keys `design.page.font` and `design.page.headingFont` accept) and every block type with its fields;
`save_funnel_editor` saves one part as its Save button does (blocks replace the whole list; a design merges into the saved one, so fields left out keep their values; any field it does not recognise, in the design, a block, a block's style or a package / item row, comes back in a `warning` naming it, since it was not saved, `modules/funnels/editor-fields.ts`); `get_funnel_editor` also lists every allowed option value (`design_options`, `block_options`, `fonts`) and returns signed **preview links** (view only, about a week, no sign-in) so the agent can open or screenshot the draft; and
`add_funnel_image` stores an image from a public https address or from the file itself (`image_base64` plus `filename`; PNG, JPG, GIF or WebP up to 3 MB) and returns the id to use as a logo, image block, logo strip item, package image or testimonial photo. They call
`/agent-api/funnels/<id>`, which accepts only a valid agent pass and runs the editors' own save
actions.

Rules:

- Organization agents work only in their own organization. Platform agents must name an
  `organization` and work there with their level's access (`loadAgentSubject`); submitting needs Platform Editor or above.
  Platform agents can add `as_role` to `open_page` to see a page as a member with that role
  (read-only; see "Browsing, screenshots and QA" below).
- With **Allow publishing by AI agents** off, the agent loses every `*.publish` permission on
  these pages too, so a publish becomes "Submitted for review" and waits in Approvals.
- Off limits: AI Agents MCP, the account, billing, domains, sign-in and password pages, `/api` and
  public site pages.

Each tool call is logged in `ai_agent_calls` (the agent's Activity list, plus a limit of
120 calls a minute). One agent's `submit_form` calls run one after another, so several saves sent at once no longer race; a field name that is not on the form comes back as a `warning` (nothing was saved for it). Writes also go to the organization's audit log as the agent user.

### Forms builder and Research Extractor (the browser-only parts)

Code: `features/agents/builder-tools.ts`. Every organization agent and every platform agent (with
`organization`; saving needs Platform Editor or above) gets them; the endpoints check the same
permissions as the pages (`forms.read` / `forms.write` / `forms.export`, `research.read` /
`research.write` plus the project's own access: owner, admin, shared edit or view). Organization
agents reach only forms and projects of their own organization's brands they may work in.

- **Forms.** Create, publish, close, notify and share, themes and folders are page forms
  (`submit_form`). The builder saves as JSON, so: `get_form_builder` (fields, end rules, settings,
  status, public link, `publish_problems`, every field type with its `config_keys` and defaults,
  themes, folders, a rule guide) and `save_form_builder` (fields and end rules replace the whole
  list, settings merge; a field with a saved id keeps what is not sent; a new field may use a short
  name of the agent's own as its id so rules can point at it; anything not recognised comes back in
  a `warning`). It runs the builder's own `saveForm`. `get_form_responses` returns the Results
  table as JSON and needs `forms.export`. Endpoint: `/agent-api/forms/<id>`.
- **Research Extractor.** Projects, cards, groups, Suggest groups, Condense, sources' re-run and
  remove, and settings are page forms. `get_research_project` returns the whole project (sources
  with extraction status, cards, groups, outline, Markdown export, `working`);
  `add_research_source` adds text, a web link, a PDF / Word / text file (base64), YouTube or an X
  post through the app's `addSource`; `edit_research_outline` applies outline board changes in
  order through `outlineAction` (an `as` name on `addSection` / `addBullet` can be used by later
  changes in the same call). Endpoint: `/agent-api/research/<id>`.
- **Research links.** `get_research_project` shows `links` (the Big Idea id only to its owner, the
  promo project, `owner_only`). `list_linked_research` (read) lists the research linked to a Big Idea (only an idea the agent user owns)
  or a promo project that the agent may open; `link_research` (write, `research.write`) links a
  research project to the agent user's own Big Idea and/or a promo project in its brand;
  `unlink_research` (delete, `research.write`, undo with `link_research`) takes one link away and keeps
  the research. They run the app's own `saveResearchLinks` (PATCH `/agent-api/research/<id>`,
  `/agent-api/research/linked`). Research linked to a Big Idea with no promo project yet is
  owner-only: an agent never sees it unless it acts for the idea's owner.
- **PubCommand's AI.** Adding or re-running a research source, Suggest groups and Condense run
  PubCommand's own extraction, grouping and condensing AI, exactly as when a person presses the
  button: that is the app's normal behaviour, and the usage is the organization's, logged as usual.
  The same is true of any other button an agent presses that runs PubCommand's AI (e.g. Forms →
  Summarize results).

See `modules/forms/README.md` and `modules/research/README.md`.

### Browsing, screenshots and QA (platform agents, read-only)

Platform agents can look at the whole platform the way a user sees it, for QA, support and
checking work. Organization agents do not get these tools. Nothing here can change anything.

- `browse_page`: a page's status, load time, text, links and forms (to read; nothing is sent).
- `screenshot_page`: renders the page in a real browser (headless Chromium) and returns a PNG
  (MCP image content), plus the browser's console errors and failed requests. `viewport`
  `desktop` (1366×900) or `mobile` (390×844); `full_page` captures the whole page (up to 8000 px tall).
- `qa_page`: checks a page: HTTP status and speed, console errors and failed requests in the
  browser, up to 20 of its links (broken, or sending that role to sign in), images without alt
  text, form fields without labels, the title and `<h1>` headings.
- `open_page` also takes `as_role` for platform agents.

Which pages: name an `organization` and a `path` for its app pages (`/funnels`, `/settings`…)
and its public pages (`/l/<funnel>`, `/f/<form>`, `/b/<blog>`, `/w/<website>`, `/register`);
`site: "app"` for the app host (`/support`, `/whats-new`, `/downloads`); or a full `url` on
PubCommand or on a connected custom domain.

**As a role.** `as_role` (a role slug of that organization, such as `user`, `editor` or `owner`)
renders the page with what a member with that role gets: the role's grants, the organization's
exclusions and the plan's apps (no person's own app access or groups). Without it, a platform
agent's read-only browsing sees the organization as a Platform Admin would (`loadAgentSubject`).
The signed agent pass carries the level (`l`), the role (`r`) and a read-only flag (`v`);
`getOrgContext` (`lib/org.ts`) loads the role with `loadRoleSubject` (`packages/db/src/access.ts`)
and narrows it to the agent's own subject (`narrowSubject`, `features/agents/view-as.ts`), so it
can only ever take access away. Only platform agents' passes may carry `r` or `v`, a pass with a
role is always read-only, and a read-only pass is refused on any server action request (the
`next-action` header).

**The pass in the screenshot browser.** Only the page itself (the top-level document) and its static files (styles, scripts, images, fonts, media) are loaded with the agent's pass. Requests a page's scripts make (fetch/XHR) and pages inside frames go without it, so a script on a page cannot read other pages with the agent's access. Requests to other hosts never carry the pass, and every redirect hop is checked: private networks are refused. A read-only pass is refused on any request that sends a body (a server action, a no-JavaScript form post or an `/agent-api` write).

**Read-only.** These tools never send forms. In the browser, every request that is not GET or
HEAD is cancelled (no server actions, form posts or view beacons). Pages blocked only for using
them can be viewed (AI Agents MCP, billing, domains). Never opened: sign-in, sign-out, password and
2FA pages, accounts, `/api`, private token links (`/p/…`: review, research and testimonial links),
and addresses that do something when opened (unsubscribe, opt-in, click and view tracking,
form submit, downloads such as `/zip`, `/draft`, `/sync`).

**The admin console is left out**: it needs a staff member's own browser session and its signed
gate cookie (checked in the middleware before any page runs), and giving agents a console session
would widen what they can do. Platform agents use the platform tools for console data instead.

How the browser works (`features/agents/browser.ts`): `playwright-core` launches Chromium from
`CHROMIUM_PATH` (default `/usr/bin/chromium`, installed in the Docker image; `DEPLOY.md`). The
browser asks for the site's real address, and every request to that host is answered by this same
server (`127.0.0.1:PORT`) with the agent's pass, so the pass never reaches another host; redirects
on the site are followed there too, with the same checks. Other hosts (fonts, CDN images) load
as for a visitor, except private networks. One page at a time per server, 30 seconds at most,
and the browser is closed after each page.

## Emergency off switch

An emergency stop for the PubCommand MCP, at two levels (`features/agents/kill-switch.ts`):

- **Platform** (super admins): Console → AI Agents MCP → **Agents** → **Emergency off** →
  **Switch off the PubCommand MCP for everyone**. Stored in the platform setting `mcp_emergency_off`
  (`{ off, reason, byUserId, at }`).
- **Organization** (admins with `agents.manage`): AI Agents MCP → **Settings** → **Emergency off** →
  **Switch off all AI agents**. Stored on `ai_agent_settings` (`agents_off_at`, `agents_off_by_id`,
  `agents_off_reason`). It cannot be set on the console workspace.

**The platform switch wins.** While it is off, organizations see "Switched off by PubCommand" on their
card and a banner on every AI Agents MCP tab (no names, no reason), and cannot turn agents back on.
Platform agents (the console workspace) follow the platform switch only; an organization's switch stops
only that organization's own agents.

**While off, everything stops** (`mcpSwitchedOff(organizationId)`, two single-row reads on every call, no
cache, so a flip takes effect on the next request):

- `authenticateAgent`: every MCP call on the org, app and admin hosts gets **503** "The PubCommand MCP is
  switched off by an administrator (platform-wide / for this organization)", checked right after the
  organization is resolved and before the token. A call with no token at all on a switched-off organization
  (or admin) host gets the same 503, by design: the host is off, whoever asks. (On the app host the token names
  the organization, so a call without one still gets the usual 401 sign-in answer.) The MCP route logs the
  refusal as status `switched_off` (tool `(switched off)`, at most 30 a minute per agent); it does not count
  toward the rate limit.
- Every `tools/call` re-reads the switch (`runAgentTool`, `features/agents/mcp-call.ts`), so a JSON-RPC batch
  (up to 20 calls) that was let in before the flip stops at its next call: the rest come back as tool errors
  ("switched off") and are not run.
- `readAgentFromRequest` (`lib/auth.ts`): no agent pass works, so the page bridge, `/agent-api/*` and any
  server action reached through them are refused.
- OAuth: the token endpoint (`exchangeToken`) answers HTTP **503** `{"error":"temporarily_unavailable",
  "error_description":"The PubCommand MCP is switched off by an administrator. Try again later."}` with
  `Retry-After: 300` for code and refresh grants, before anything is used up. It never answers `invalid_grant`
  while off (a client that gets `invalid_grant` throws its tokens away), so the same refresh token, or an unexpired
  code, works again afterwards and nobody has to reconnect. The consent pages
  (org, app and console `agents/connect`) show "Agent connections are switched off right now" and no
  Approve button; a replayed approval gets `temporarily_unavailable` instead of a code. On the app host an
  organization switched off is left out of the organization list.
- New API keys (`createAgentWithKey`, `newAgentKey`, `createPlatformAgentWithKey`, `newPlatformAgentKey`) are
  refused through one guard, `keyCreationRefusal`; consent approvals (`approveConnection`,
  `approveAppConnection`, `approvePlatformConnection`) through `consentRefusal`. Revoking keys and disconnecting
  still work.
- The app host's consent page reads the platform switch once and every listed organization's own switch in one
  query (`orgsSwitchedOff`).

**Nothing is deleted.** Agents, keys, tokens and connections stay; switching back on restores them at once,
with no reconnecting. Agents do no background work, so no job needs the switch.

**Who may flip it.** The server actions (`setPlatformMcpSwitch`, `setAgentsSwitch`) check super admin
(`superAdminCtx`, and the staff role again in `setPlatformSwitch`) or `agents.manage` on the server. An agent
can never flip either switch: a request carrying an agent pass (or an agent user) is refused. Switching off
needs a reason and the confirm box.

**Audit.** Platform: `agents.mcp.switched_off` / `agents.mcp.switched_on`, target `platform_setting`
`mcp_emergency_off`. Organization: `agents.switched_off` / `agents.switched_on`, target `ai_agent_settings`
= the organization id. Metadata holds the reason (never contact details: email addresses in a reason are
replaced by "[email]" before it is stored, and the form says "Kept in the audit log. Don't include names or
email addresses."). `agents_off_by_id` has a foreign key to `users` (`ON DELETE SET NULL`).

**Screens.** A red banner on every AI Agents MCP tab while off (when and why; who only for people who can
manage agents). The console also lists
organizations whose own switch is off. The **MCP Advisor** raises a high-severity finding while either
switch is off and counts the calls refused while off ("Refused (switched off)"), kept out of the error and
access-refusal numbers. Calls refused while off are also left out of the call and error counts on the console's
and the organization's agent lists and the `performance_review` tool; `list_ai_agents` shows them separately
(`refused_while_switched_off_24h`).

## Publishing and approvals

**Allow publishing by AI agents** (AI Agents MCP → Settings, `ai_agent_settings`, default on):

- **On:** an agent with publish rights publishes and schedules directly.
- **Off, or no publish right:** its publish becomes `pending`, and it cannot change live posts.

**Approvals** lists every pending Website and Mini-Blog post in the brands where the viewer can
publish. They can approve it (publish or schedule) or send it back to draft. Mini-Blog posts
gained the `pending` status for this, and they stay hidden publicly like drafts.

## Creating agents and their levels (organizations)

The **AI Agents MCP** pages (`<org>.<root>/agents`, `app/sites/org/[slug]/agents/**`) have the tabs
**Agents · Requests** (admins only) **· Approvals** (people with publish rights) **· Settings ·
Connect**. The main button is **Connect an assistant** (`/agents/setup`); API keys sit under
"Advanced" on the Agents tab.

- **Any member adds agents for themselves, always at Org Viewer.** That is true for the key form,
  the OAuth consent screens on the organization host and on the app host. A member cannot pick a
  level or an owner.
- **Org admins** (`agents.manage`, an admin right in the Settings manifest) see and manage every
  agent, can add one for another person, and pick its starting level (Org Viewer, Editor or
  Admin). The consent screens show the same level picker (organization levels only, default Org
  Viewer) when the person signing in manages agents in that organization; on the app host the pick
  only counts in organizations where they do (`pickedStartingLevel`, `canManageAgentsIn` in
  `features/agents/levels.ts`).
- **On the agent's page** org admins change its level (Org Viewer, Editor, Admin) or open
  **Access** (`/agents/<id>/access`): Custom access, per app No access / View / Edit / Manage,
  with the same per-app levels as Settings → Roles & access (`roleAccessSections`). Saving stores
  `custom_access.apps` and makes the agent Custom. Agents set up before levels show
  **Custom (kept from role {role})** with **Switch to this level** and **Edit custom access**
  (the form starts from what the role gives it today).
- Every level save goes through `setOrgAgentLevel` → `agentLevelColumns` (organization levels
  only; a platform level is refused) and is audited (`agents.level.changed`, target `ai_agent`,
  with from/to).
- **Agent page**: a level badge, then plain **Can / Can't** lists per app or area worked out from
  the tool catalog for its level (`features/agents/can-do.ts`, `orgCanDo`), then Request or Change
  level, connections, recent work and activity.
- **Settings → Users** shows an agent's level badge; its role and app-access editors are replaced by
  **Manage in AI Agents MCP**, and the role and app-access server actions refuse agent users
  ("An AI agent's access is its level"). Exclusions still apply to agents.

## Level requests

- The agent's **owner** asks for the next org level up (**Request Org Editor access**, then Org
  Admin) with an optional note, on the agent's page. It creates an `ai_agent_level_requests` row
  (`status` pending) and the org audit entry `agents.level.requested` (target type
  `ai_agent_level_request`). Only the owner can ask; Custom and platform levels cannot be asked for.
- **One pending request per agent**, checked in code and by the database (partial unique index
  `ai_agent_level_requests_one_pending`).
- **Requests tab** (`/agents/requests`, org admins): each pending request with the agent, who asked,
  the level now → asked, the note, and "Once approved it could" (what the new level adds, from the
  catalog). **Approve** sets the level (`agents.level.request_approved` plus `agents.level.changed`);
  **Deny** keeps it (`agents.level.request_denied`). Setting a level directly on the agent's page
  closes a pending request (approved when it matches, else denied). People without
  `agents.manage` cannot decide, including the owner.
- **Console** (super admins): **Requests** lists every organization's pending requests and decides
  them; the Agents tab changes any organization agent's level (org levels). These are audited on
  the organization's log and the platform log (`via: console`).

## Who sees what

- Agents are labelled only inside PubCommand: the agent list, Settings → Users, the post lists,
  Approvals and Activity. Public pages and the websites JSON API show only a post's byline
  (`authorName` or an editor profile), never who created it.
- **Organizations never see platform agents.** `displayActors(organizationId, userIds)`
  (`features/agents/display-actor.ts`) names the people behind changes for organization screens:
  a platform agent's user shows as **"PubCommand team"**, with no AI badge, agent name or owner; the
  organization's own agents keep their label ("AI · Claude · owner"); everyone else shows their name.
  Approvals uses it, and `agentLabels` (post lists, Mini-Blog, Settings → Users) only ever labels
  the organization's own agents (`scope = organization`). Organization agent lists, pickers and
  level menus only list `ORG_LEVELS` and the organization's own agents. On the Requests tab, a
  decision made from the console shows as "PubCommand team".
- Org members see their own agents; `agents.manage` sees all of the organization's agents and the
  publishing setting. Approving posts needs `websites.publish` or `miniblog.publish` in the post's
  brand.

## Platform agents (super admins only)

A SUPER_ADMIN can add **platform agents** in the admin console under **AI Agents MCP**
(`admin.<root>/agents`). The same page lists every organization's agents with their calls and
errors from the last 24 hours. A platform agent connects to the console host's MCP server,
`admin.<root>/api/mcp`, by OAuth (the consent screen is `/agents/connect` in the console) or
with a `pca_` key.

- **Storage.** It is an `ai_agents` row with `scope = "platform"`, stored under the console
  organization (`pubcommand-console`), so tokens, activity, OAuth codes and rate limits reuse the
  agent tables. It has no membership and takes no seat anywhere.
- **Level.** The add form (API key), the console consent screen and the agent's page have a level
  select: Platform Viewer (the default), Platform Editor, Platform Admin or Custom, each with its
  plain description. Custom shows switches for what it may do (read is always on; creates and
  edits, deletes or merges, admin changes), stored in `custom_access.platform`. Changes are in the
  platform audit log (`agents.platform_agent.updated` with from/to). Platform levels are never
  shown in organizations.
- **Gatekeeping.** Only an active SUPER_ADMIN (with a ready 2FA session when required) can add,
  connect or change one. It stops working as soon as its owner is not an active SUPER_ADMIN. A
  platform token is invalid on organization hosts, and an organization token is invalid on the
  admin host. The admin host middleware lets only `/api/mcp`, `/api/oauth/*` and the OAuth
  discovery documents through without a staff session.
- **Tools** (`features/agents/platform-tools.ts`):
  - Master Brain: `search_master_brain`, `read_master_note`, `list_master_brain`,
    `save_master_note`.
  - Any organization's Brain: `search_brain`, `read_brain_note` and `list_brain_notes` with
    `organization`.
  - Monitoring: `platform_overview`, `list_organizations`, `get_organization`, `list_users`,
    `platform_audit_log`, `organization_audit_log`, `list_job_runs`, `ai_usage`,
    `list_ai_agents`.
  - Usage (see `docs/USAGE.md`): `usage_overview`, `usage_apps`, `usage_people`, `user_usage`,
    `usage_activity` (what people made, with copy snapshots) and `server_health`.
  - Operations Brain: `search_operations_brain`, `list_operations_brain`,
    `read_operations_note`, `save_operations_note`.
  - iSpy: the same `ispy_*` read tools over both feeds, plus `ispy_routing` (routing rules, with hits), the source of each email in `ispy_email` (inbox, provider), `ispy_unsorted` (emails no rule
    placed, and candidate lists' mail) and `ispy_list_candidates` (new lists waiting for
    approval). At Platform Editor level or above: `ispy_send_to_analyzer` (a promo or copy into
    the console workspace's Promo Analyzer, audited). Like every new promo it needs its registry publisher and at
    least one guru: `publisher_id` and `guru_ids` are required (`publication_id` optional, it brings its publisher), and
    without them it refuses before creating anything (`docs/PROMO-MODEL.md`, "Publisher and guru are required"). A new promo is named by `creative_code`, else `promo_name` (never the headline); with neither it refuses and creates nothing.
    Promo reads by organization agents (`promo_search`, `promo_get`, `promo_results`, `promo_best_performers`,
    `promo_model_get`) leave out promos set to **Platform admins only**; platform agents read them. Approving lists, merges and rule edits stay
    with people in Admin → iSpy.
  - Admin changes, only for Platform Admin agents: `suspend_organization` (and resume), `change_organization_plan`,
    `set_organization_app_access`, `add_organization_member` and `run_job`. Each one needs a
    `reason` and is written to the platform audit log under the agent's name. `run_job` takes
    `dryRun: true` for jobs that support it (`list_job_runs` marks them `accepts_dry_run`, e.g.
    `promo-model.copy-import`): the job decides everything and writes nothing. Any other job
    refuses a dry run. `list_job_runs` with a job name includes each run's result summary.
    `promo-model.score-unscored` scores every promo with copy and no prediction, as backtests, in
    batches up to its spend cap (default $150 a run): its dry run reports how many, by organization,
    and the estimated cost; a real `run_job` starts the run and the job's schedule finishes it
    (`docs/PROMO-MODEL.md`, "Scoring every promo that was never scored").
    `promo-model.reteach-notes` rebuilds every analysed promo's Brain notes from its stored analysis
    and current Publications links, with no AI: its dry run reports how many notes would change.
  - Restructuring (`features/agents/platform-org-tools.ts`, also behind **Platform Admin
    level**, each with a reason, in the platform audit log):
    - `rename_organization`: name and/or slug (the old slug keeps redirecting).
    - `create_brand`, `update_brand` (name, niche, audience), `delete_brand`: only for an empty
      brand (no notes, sites, posts, Mini-Blogs, forms, funnels, publications, members or roles).
    - `move_brain_notes`: notes from one brand to another, in the same or another organization
      (up to 1000 per call, with `dry_run`). Their Master Brain copies are re-pointed and re-keyed
      to the new organization and brand, so they keep feeding the Master Brain with no duplicates.
    - `move_master_notes_to_brand`: Master Brain-only notes (imported or authored) become notes of
      a brand (source ref `main:<id>`), and the Master Brain note becomes their learned copy.
    - `delete_notes` (brand Brain or Master Brain, soft delete; pushed Master notes are withdrawn
      from brands), `list_deleted_notes`, `restore_notes`. Staff can restore any agent's delete
      batch from admin console → AI Agents MCP → "Notes deleted by AI agents".
  - Reporting, Agora sales (`features/agents/reporting-tools.ts`, see `docs/REPORTING.md`):
    - Read (every platform agent): `reporting_status` (sheets, mapping, history progress per tab, recent reads, range saved) and `reporting_sales` (the Sales report: group by creative code, pub or affiliate, Pub type, `market` (all, financial or health), the same filters, sort, and `breakdown` to open one row).
    - At Platform Admin level, each with a reason in the platform audit log (`agents.admin.reporting.*`): `reporting_set_sheets` (daily: one link; history: every sheet, in order), `reporting_read_headers`, `reporting_set_mapping`, `reporting_read_daily_now`, and `reporting_history` (`start`, `stop`, or `clear` with `confirm: true`; clearing keeps the days from the daily sheet).
  - Promo Model, at Platform Admin level (never BrainChat): `promo_model_score` starts a
    Score now run of a promo (or one `version_id`) in the background, in any organization or the console
    workspace, and returns at once with `started` and the scoring state. The pipeline's own rules decide
    `pre_mail` vs `backtest` (a promo that already mailed is a backtest), and its guard applies: a promo
    already being scored returns `started: false`, and at most two runs go at once per server (the rest
    wait). Needs a `reason`; written to the platform audit log as `promo_model.score_requested`
    (target the promo, with the organization and reason). Read the result later with `promo_model_get`.
  - Duplicate promos, at Platform Admin level (never BrainChat): `promo_dedupe` with `mode`
    `dry_run` or `apply` and a `reason`. It works only on the console workspace and The Oxford Group. The dry run returns the cleanup plan (counts, up to 300 lines and
    `plan_hash`; see `docs/PROMO-MODEL.md`, "One promo, one row"); `apply` needs that `plan_hash`, plans
    again and applies only when the plan is unchanged, and returns what was done. Audited as
    `promo.dedupe_planned` / `promo.dedupe_applied`, plus one entry per merged, moved or re-owned promo.
  - Publications registry, at Platform Admin level (never BrainChat):
    `registry_merge_publishers` (`features/agents/registry-merge-tool.ts`) folds a duplicate publisher
    into the one to keep, the console's Merge (`features/ispy/merge.ts` `mergePublishers`). Name each side
    by id (`from_publisher_id`, `into_publisher_id`) or by exact name or alias (`from_name`, `into_name`;
    an ambiguous name is refused). Needs a `reason`. Both the dry run and the merge refuse what the console's
    Merge popup refuses (publishers of different organizations, a linked publisher that is not the one kept,
    a group with a publisher, different feeds). `dry_run` (default true) changes nothing and reports
    what would move: brands (and how many fold into a same-named brand), publications, lists, gurus,
    promos (`promos.publisher_ref_id`), mail, inboxes and the aliases the survivor gains. With
    `dry_run: false` it merges: the loser is soft-deleted (never a hard delete or cascade), its name and
    aliases become aliases of the survivor, everything above moves across (promos linked to a merged
    publication follow too), the platform audit log records `ispy.publisher.merged` with the reason, the
    agent and the counts, the registry cache is cleared and Brain notes are refreshed for both records.
  - Publications registry, at Platform Admin level (`features/agents/platform-registry-tools.ts`), each
    with a `reason` (platform audit `agents.admin.registry.*`, plus the record's own audit). Records are named by id
    (find them with `ispy_registry`). They run the console's own save code, so the same rules apply: no duplicate
    names or aliases, a rename keeps the old name as an alias, pub codes unique per publisher, Publication Setup and
    Brain notes follow.
    - Create: `registry_create_publication` (under a publisher and optional registry brand, or from a Publication
      Setup record with `record_id`; aliases, pub code, publication type), `registry_create_brand` (optionally linked
      to a PubCommand brand), `registry_create_guru` (feed FINPUB or HEALTH, optional publisher).
    - Edit: `registry_update_publisher` (name, aliases, type, email domains), `registry_update_brand` (name, aliases,
      `linked_brand_id` to link or unlink a PubCommand brand), `registry_update_publication` (name, aliases, pub code,
      publication `type`: any key from Console → Admin Settings → Publication types, such as free or pro),
      `registry_update_guru` (name, aliases), `registry_save_list` (add or edit a list: name, kind, category,
      synonyms; a list's editorial and dedicated pub codes come from its publication's Publication Setup record).
    - Move: `registry_move_publication` (another publisher and/or registry brand, or link its Publication Setup
      record; its lists, mail, inboxes, rules and promos follow, as in the console's publication form).
    - Gurus on publications: `registry_link_guru` (editor or contributor, or change the role; staff-set, so auto-map
      leaves it) and `registry_unlink_guru`.
    - Retire: `registry_retire_publication` is the console's Remove (soft delete, promo links cleared for the link
      job, inboxes retired) and returns an `undo_batch`; `registry_restore` undoes it within 12 hours.
    - Publication types: `list_publication_types` (every platform agent) and `save_publication_type` (add, rename,
      change how the Promo Model grades it, archive or restore; Front-end and Back-end cannot be archived; a new
      grading re-grades the promos of its publications, as in the console).
    - Merging stays with `registry_merge_publishers` and staff. The shared brand and guru saves live in
      `features/ispy/registry-records.ts` (also used by the console's forms).
  - Deliberately left out: deleting or purging organizations and users, deleting a brand that
    has content, passwords, 2FA, impersonation, staff changes and domains.
  - Read anything (`features/agents/platform-audit-tools.ts`): `describe_data` lists every model and
    its fields, and `query_records` / `count_records` read any model, in any organization or across
    all of them, with a Prisma-style `where` that is checked field by field. Secrets are never
    returned and cannot be filtered on (a filter could probe them): fields named like password,
    secret, cipher, hash, totp, token or *Key, `Bytes` columns, and the `Session` model.
  - Reviews: `security_review` (settings such as staff 2FA and exposed sign-in links, staff
    without 2FA, row-level security on every organization table, disabled accounts with
    sessions, stale agent keys, open forms without a privacy link, recent sensitive staff
    actions) and `performance_review` (database size, largest and most-scanned tables, unused
    indexes, connections and long-running queries, `pg_stat_statements` when enabled, job
    durations and failures, agent tool latency, server memory).
  - Audits: `audit_form` and `audit_funnel` (any organization: settings, fields or days, counts,
    public link, problems found) and `audit_page` (loads a public page on the PubCommand domain,
    its subdomains or an active custom domain, and checks status, speed, title, description,
    headings, alt text, security headers and up to 25 of its own links, four at a time).

## MCP Advisor (super admins)

**Console → AI Models → MCP Advisor** (`admin.<root>/ai-models/mcp-advisor`) shows how agents use the
MCP server, for the last 7 or 30 days. Only super admins see the tab and open the page; other staff
with AI Models access see only the Dashboard tab. Code: `features/agents/advisor.ts`.

- **Numbers:** calls, error rate, calls refused for lack of access, rate-limited calls and active agents,
  plus the busiest tools (calls, errors, refusals, average time).
- **Findings** (worked out in code from `ai_agent_calls`, agents, keys and connectors, never by the AI),
  each with a severity (high, medium, low, info), a suggested fix and the numbers behind it:
  - a tool that fails on 20% or more of at least 5 calls (high from 50%), with its most common
    messages (email addresses hidden); all calls failing at 10% or more (of at least 20);
  - a tool refused for access on 30% or more of its calls (at least 5 refusals);
  - an agent with errors on 25% or more of at least 10 calls; an agent refused for access 3 times or
    more ("needs permission": raise its level or have its owner request one; high from 15);
    an agent that was rate-limited (medium from 10 times);
  - slow tools (average 5 seconds or more over 3 calls; low when one call took 20 seconds);
  - agents that will be refused at sign-in (the owner left, is no longer a super admin, or the agent's
    account is off); agents unused for 30 days (or never used after 14); agents paused for 30 days;
  - API keys unused for 30 days; connector registrations that never finished signing in (after 7 days);
  - live agents by client (Claude, ChatGPT/OpenAI, GrokBot, other) with signed-in connectors and API keys;
  - tools nobody called in the period; agent level requests waiting for a decision.
  Failed sign-ins with a bad or revoked token are not logged (the agent is unknown then), so they are
  not counted.
- **Ask the advisor** saves a report (`mcp_advisor_reports`, platform table) and works in the background:
  the facts are saved first, then the AI (`agents.mcp-advisor` on Console → AI Models) writes a short
  summary, up to six prioritized actions (priority, title, why, how) and up to four risks, from the facts
  only. Without an AI key the report is made from the findings (marked "no AI"). One report runs at a
  time; one stuck for 10 minutes no longer blocks a new one. Each ask is in the platform audit log
  (`agents.mcp_advisor.asked`, target `mcp_advisor_report`). The page lists the last 8 reports.
- **Nightly:** the `agents.mcp-advisor` job writes a 7-day report at 5:23 AM New York time (once a day).
- **Platform agents** read the same facts and the latest report with the read-only tool `mcp_advisor`
  (`days` 7 or 30; `features/agents/advisor-tools.ts`).
- **Retention:** `agents.calls-retention` (nightly, 4:41 AM New York time) removes agent call records older
  than 180 days in batches of 5,000, and advisor reports older than a year.
