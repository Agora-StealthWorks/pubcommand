# AI Agents

Claude, Grok, OpenAI and other agents can work inside an organization as members: they read
and write posts through PubCommand's MCP server. The sidebar's **AI Agents** section manages them.

## The model

- **An agent is a member of one organization.** It has its own `users` row (email
  `agent-…@agents.pubcommand.invalid`, no password), an ACTIVE membership with a role, and an
  `ai_agents` row naming its **owner** (a person in the organization) and its **platform**.
- **Same permission system as people.** It starts with its owner's role. Narrow it or add
  access in Settings → Users like for anyone (role, per-app access, exclusions).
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

## Connecting

**One address for every organization: `https://app.<root>/api/mcp`.** A key or a login says
which organization: on the app host the token is looked up across organizations (its own
organization then applies, exactly as on that organization's host), and the OAuth login screen
(`app.<root>/agents/connect`) asks which of the person's organizations to connect. Each
organization's own host (`<org>.<root>/api/mcp`) keeps working.

**GrokBot.** In PubCommand, Cursor (the AI code editor) is called GrokBot (platform id
`cursor`). The AI Agents page has an **Add to GrokBot** button: a Cursor install link
(`cursor://anysphere.cursor-deeplink/mcp/install?name=…&config=<base64 {"url": …}>`, see
`features/agents/cursor.ts`) that adds the one address; GrokBot then opens the login. GrokBot
signs in with `cursor://anysphere.cursor-mcp/oauth/callback` or `http://localhost:8787/callback`,
so editor app links (`cursor:`, `vscode:`, `vscode-insiders:`, `windsurf:`) are accepted as
OAuth redirect addresses. The help page also shows the `mcp.json` entry, with or without a key.

The MCP server is `POST /api/mcp`: Streamable HTTP, stateless, JSON responses. Code:
`apps/web/src/features/agents/mcp.ts` and `tools.ts`.

- **OAuth (Claude and ChatGPT connectors).** The connector gets a 401 with
  `resource_metadata`, reads `/.well-known/oauth-protected-resource` and
  `/.well-known/oauth-authorization-server` (the middleware rewrites these to `/api/oauth/*` on
  organization hosts), and registers itself (`/api/oauth/register`). It then sends the person to
  `/agents/connect`, where they sign in with their PubCommand account and approve. The code is
  traded at `/api/oauth/token` with PKCE S256 for a 1-hour access token (`pcat_`) and a 60-day
  refresh token (`pcar_`), rotated on every use. A replayed code or a reused refresh token
  revokes that connection.
- **API key (Grok, the OpenAI/Claude APIs, scripts).** A `pca_` key is made in AI Agents and
  sent as `Authorization: Bearer pca_…`. It is shown once and stored as SHA-256.

## Tools

`whoami`, `list_brands`, Websites (`list_websites`, `list_editors`, `list_website_posts`,
`get_website_post`, `create_website_post`, `update_website_post`), Mini-Blog
(`list_miniblogs`, `list_miniblog_posts`, `get_miniblog_post`, `create_miniblog_post`,
`update_miniblog_post`), Publication Setup (`publication_fields`, `list_publications`,
`get_publication`, `create_publication`, `update_publication`, `archive_publication`, `list_gurus`,
`get_guru`, `create_guru`, `update_guru`, `link_guru`, `unlink_guru`; organization agents need
`pubsetup.manage`, platform agents work in any organization and change things only with
"Can make admin changes"; a guru's photo can be given as `photo_url`; see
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
    `promo_model_get` carry the same mail-date fields.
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
  (Reporting → Sales grouped by creative code, pub or affiliate for New York dates, with totals; same
  filters as the Reporting page) and `sales_breakdown` (one row broken down).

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

### Platform Support and the changelog (every agent reads; platform agents with admin changes edit)

`support_tutorials_search` (search PubCommand's own how-to tutorials; with no query it lists them),
`support_tutorial_get` (one tutorial in full, by slug) and `changelog_list` (what changed in
PubCommand, newest first: date, title, plain summary, apps, and with `details=true` the technical
"Read more"; filter by `app`). Code: `features/agents/support-tools.ts`. Platform agents read every
audience; an organization's agent reads the audiences its own agent user qualifies for
(Platform Wide, plus Org Admin when its role has `settings.manage`) and only tutorials for apps its
organizations have. A search that finds nothing is kept as an unanswered question in the console's
Support page. Platform agents with **Can make admin changes** also get `support_tutorial_update`
(rewrite a tutorial: slug plus only the fields to change: title, summary, `text` in Markdown,
audience, app, section, order) and `support_tutorial_retire` (take a tutorial down, or `restore=true`).
They work exactly like a super admin's console edit (`features/platform-support/editing.ts`): live at
once, kept when the repository syncs, audited as `platform_support.article.*` with the agent's id;
generated articles cannot be changed. See `docs/SUPPORT-KB.md`.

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
  `organization` and work there with full access; submitting needs "Can make admin changes".
  Platform agents can add `as_role` to `open_page` to see a page as a member with that role
  (read-only; see "Browsing, screenshots and QA" below).
- With **Allow publishing by AI agents** off, the agent loses every `*.publish` permission on
  these pages too, so a publish becomes "Submitted for review" and waits in Approvals.
- Off limits: AI Agents, the account, billing, domains, sign-in and password pages, `/api` and
  public site pages.

Each tool call is logged in `ai_agent_calls` (the agent's Activity list, plus a limit of
120 calls a minute). One agent's `submit_form` calls run one after another, so several saves sent at once no longer race; a field name that is not on the form comes back as a `warning` (nothing was saved for it). Writes also go to the organization's audit log as the agent user.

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
agent sees the organization with full access. The signed agent pass carries the role (`r`) and a
read-only flag (`v`); `getOrgContext` (`lib/org.ts`) loads the role with `loadRoleSubject`
(`packages/db/src/access.ts`) and narrows it to the agent's full access (`narrowSubject`,
`features/agents/view-as.ts`), so it can only ever take access away. A pass with a role is never
a full-access pass, only platform agents' passes may carry either flag, and a read-only pass is
refused on any server action request (the `next-action` header).

**Read-only.** These tools never send forms. In the browser, every request that is not GET or
HEAD is cancelled (no server actions, form posts or view beacons). Pages blocked only for using
them can be viewed (AI Agents, billing, domains). Never opened: sign-in, sign-out, password and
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

## Publishing and approvals

**Allow publishing by AI agents** (AI Agents → Settings, `ai_agent_settings`, default on):

- **On:** an agent with publish rights publishes and schedules directly.
- **Off, or no publish right:** its publish becomes `pending`, and it cannot change live posts.

**Approvals** lists every pending Website and Mini-Blog post in the brands where the viewer can
publish. They can approve it (publish or schedule) or send it back to draft. Mini-Blog posts
gained the `pending` status for this, and they stay hidden publicly like drafts.

## Visibility

Agents are labelled only inside PubCommand: the agent list, Settings → Users, the post lists,
Approvals and Activity. Public pages and the websites JSON API show only a post's byline
(`authorName` or an editor profile), never who created it.

## Permissions

`agents.manage` (in the Settings manifest, admin) lets someone see and manage every agent and
change the publishing setting. Without it, a member manages only their own agents. Approving
needs `websites.publish` or `miniblog.publish` in the post's brand.

## Platform agents (super admins only)

A SUPER_ADMIN can add **platform agents** in the admin console under **AI Agents**
(`admin.<root>/agents`). The same page lists every organization's agents with their calls and
errors from the last 24 hours. A platform agent connects to the console host's MCP server,
`admin.<root>/api/mcp`, by OAuth (the consent screen is `/agents/connect` in the console) or
with a `pca_` key.

- **Storage.** It is an `ai_agents` row with `scope = "platform"`, stored under the console
  organization (`pubcommand-console`), so tokens, activity, OAuth codes and rate limits reuse the
  agent tables. It has no membership and takes no seat anywhere.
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
    approval). Behind **Can make admin changes**: `ispy_send_to_analyzer` (a promo or copy into
    the console workspace's Promo Analyzer, audited). Like every new promo it needs its registry publisher and at
    least one guru: `publisher_id` and `guru_ids` are required (`publication_id` optional, it brings its publisher), and
    without them it refuses before creating anything (`docs/PROMO-MODEL.md`, "Publisher and guru are required").
    Promo reads by organization agents (`promo_search`, `promo_get`, `promo_results`, `promo_best_performers`,
    `promo_model_get`) leave out promos set to **Platform admins only**; platform agents read them. Approving lists, merges and rule edits stay
    with people in Admin → iSpy.
  - Admin changes, only when the agent's **Can make admin changes** is on (default on, can be
    switched off per agent): `suspend_organization` (and resume), `change_organization_plan`,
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
  - Restructuring (`features/agents/platform-org-tools.ts`, also behind **Can make admin
    changes**, each with a reason, in the platform audit log):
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
      batch from admin console → AI Agents → "Notes deleted by AI agents".
  - Reporting, Agora sales (`features/agents/reporting-tools.ts`, see `docs/REPORTING.md`):
    - Read (every platform agent): `reporting_status` (sheets, mapping, history progress per tab, recent reads, range saved) and `reporting_sales` (the Sales report: group by creative code, pub or affiliate, Pub type, the same filters, sort, and `breakdown` to open one row).
    - Behind **Can make admin changes**, each with a reason in the platform audit log (`agents.admin.reporting.*`): `reporting_set_sheets` (daily: one link; history: every sheet, in order), `reporting_read_headers`, `reporting_set_mapping`, `reporting_read_daily_now`, and `reporting_history` (`start`, `stop`, or `clear` with `confirm: true`; clearing keeps the days from the daily sheet).
  - Promo Model, behind **Can make admin changes** (never BrainChat): `promo_model_score` starts a
    Score now run of a promo (or one `version_id`) in the background, in any organization or the console
    workspace, and returns at once with `started` and the scoring state. The pipeline's own rules decide
    `pre_mail` vs `backtest` (a promo that already mailed is a backtest), and its guard applies: a promo
    already being scored returns `started: false`, and at most two runs go at once per server (the rest
    wait). Needs a `reason`; written to the platform audit log as `promo_model.score_requested`
    (target the promo, with the organization and reason). Read the result later with `promo_model_get`.
  - Duplicate promos, behind **Can make admin changes** (never BrainChat): `promo_dedupe` with `mode`
    `dry_run` or `apply` and a `reason`. It works only on the console workspace and The Oxford Group. The dry run returns the cleanup plan (counts, up to 300 lines and
    `plan_hash`; see `docs/PROMO-MODEL.md`, "One promo, one row"); `apply` needs that `plan_hash`, plans
    again and applies only when the plan is unchanged, and returns what was done. Audited as
    `promo.dedupe_planned` / `promo.dedupe_applied`, plus one entry per merged, moved or re-owned promo.
  - Publications registry, behind **Can make admin changes** (never BrainChat):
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
