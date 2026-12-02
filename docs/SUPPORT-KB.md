# Platform Support and the changelog

PubCommand has its own support knowledge base, **Platform Support**: short, simple tutorials for
every app and main feature, for everyone who uses PubCommand. It is built on the same tool as each
organization's **Support Knowledge** app (the PubCommand port of OxfordHub's Merlin: rendering,
search words, the ElevenLabs client, push by content hash, the bundle export and gaps), but its data
is platform-level and kept apart from every organization's data. Alongside it runs the
**changelog**: what changed in PubCommand, newest first.

## Where the words come from

- **Tutorials:** `docs/tutorials/<app-or-feature>.md` in the repository. Front matter:
  - `title`, `summary` (one plain sentence), `order` (inside its section),
  - `app`: the **App / feature** it is about, a module id (`forms`, `promo-studio`…) or a feature key
    (`account`, `dashboard`, `getting-help`, `ai-agents`, `extension`, `console`),
  - `audience`: `platform-wide` (everyday users), `org-admin` (organization Settings: users, roles and
    groups, apps, domains, Publication Setup), `platform-admin` (console-only topics),
  - optional `category`: Getting started, Apps, AI & tools, Settings, Platform staff (default: Apps
    for an app, Getting started otherwise).
- **Changelog:** `docs/changelog/YYYY-MM-DD-<topic>.md`. Front matter `title`, `date`, `summary`
  (one to three very simple sentences anyone understands), `apps` (list); the body is the technical
  "Read more".
- The rule for every coding agent (`AGENTS.md`): a user-facing change adds a changelog entry and
  updates its tutorial in the same commit. The `support-docs` agent writes them.
  `modules/src/support-docs.test.ts` fails when an app with a manifest has no tutorial, or when any
  tutorial or changelog front matter does not parse.

## Sync (repository → database)

`features/platform-support/sync.ts` runs on every boot (`instrumentation.ts`), every night (inside
`usage.insights`) and from the console's **Re-sync from repo**:

- New files create articles; changed files update them; removed files archive them.
- An article a super admin **edited in the console is kept**. If its repository file changes after
  that, the new version is held and the article shows **Repo updated, review**: the super admin takes
  the repository version or keeps theirs. "Drop my edit" follows the repository again.
- **Take this guide down** (console, or a platform agent's `support_tutorial_retire`) hides a guide
  everywhere (reader, agents, ElevenLabs) and sets `retired_at`, so the repository sync leaves it down
  even though its file exists; **Restore this guide** brings it back.
- **New tutorial** (console, super admins, `/support/articles/new`, or a platform agent's
  `support_tutorial_create`) publishes a guide written in PubCommand, live at once for its audience,
  with the same checks as an edit and a new slug. It has no repository file (`source_path`
  `(console)`), so the sync keeps it; if a file with the same slug is added later, that file waits
  for review like any edited guide. Audited as `platform_support.article.created`.
- Platform AI agents with "Can make admin changes" (for example GrokBot connected to the console)
  edit guides with `support_tutorial_update`, the same as a console edit
  (`features/platform-support/editing.ts`). Their edits live in the database: the repository file is
  not changed, so a later repository change to that file is flagged for review as with any edit.
- **Committing an edit back.** When a guide's repository file is updated to say exactly what the edited
  guide says (title, summary, text, audience, app, section, order: `fileMatchesRow()`), the sync
  follows the file again: the edit mark and any waiting "Repo updated, review" are cleared, with no
  review needed. A coding agent copies the live guides into `docs/tutorials/` with
  `support_tutorial_get` (it returns every field, `order` included).
- Changelog entries follow the files exactly.
- The generated article **Which apps each organization has** (`organization-apps`, audience
  Platform Admin, marked generated and read-only in the editor) is rebuilt on every sync and before
  every ElevenLabs push from each organization's plan, the console's per-organization app access and
  the organization's own app switches (and right after staff or an organization change app access).
  Each organization is listed with its own address. Its content hash keeps an unchanged list from
  being rewritten or pushed again.
- The generated article **How PubCommand links work** (`pubcommand-links`, audience Agents only,
  generated and read-only) explains the link structure: the home page and personal pages on
  `app.<root>` (`/account`, `/downloads`, `/support`, `/whats-new`), each organization at
  `https://<organization>.<root>` (or its own domain), and the link to every app page, taken from
  each app manifest's menu (`nav`). It is rebuilt with the organization apps article, so a new app
  or page appears on the next sync. `get_user_context` returns each organization's `address`, and the
  agent guide tells the agent to give the direct link for an action (built from that address and
  this list, never invented) and to ask which organization when the person has more than one.
- The Master Brain's "How PubCommand works" reference (`features/usage/reference.ts`) reads only
  top-level `docs/*.md`, so tutorials are not copied there; the changelog is, as one note,
  **What's new in PubCommand** in the folder "What's new".

Tables (migration `20261129200000_platform_support_kb_changelog`, `packages/db/prisma/schema/platform-support.prisma`),
all platform tables (no organization id; RLS lets only `platformTx` code read or write them):
`platform_support_articles`, `platform_support_audiences`, `platform_support_profiles`,
`platform_support_sync_docs`, `platform_support_gaps`, `platform_changelog_entries`. Settings in
`platform_settings`: `support_elevenlabs` (the platform's ElevenLabs API key, AES-GCM encrypted with
`AUTH_SECRET`) and `support_chat_widget` (`{ enabled, html }`).

## Agent context

Each access profile has an **Agent context** box (`platform_support_profiles.agent_context`, up to
8,000 characters) where a super admin writes extra instructions and background for that agent:
tone, who it serves, facts it should know, when to hand over to a person. It goes into the agent's
system prompt under "Context from PubCommand" on every push (and into the bundle's `guide.md`),
before the rules it never breaks, which always win.

## Audiences

Each tutorial has exactly one audience. Audiences are rows that super admins add, rename, reorder
and archive in the console (Support → Audiences); an audience that still has tutorials cannot be
archived. Seeded: **Platform Wide** (`platform-wide`, all PubCommand users), **Org Admin**
(`org-admin`, admins of an organization), **Platform Admin** (`platform-admin`, PubCommand staff), **Agents only** (`agents-only`: material for the support agents themselves, never shown to anyone on the Support pages, not even staff; the console editor still lists it).

Who qualifies (`visibleAudiences()` in `modules/support/platform-kb.ts`, worked out on the server
by `features/platform-support/user-context.ts`): everyone gets Platform Wide; a person with
`settings.manage` in any organization also gets Org Admin; PubCommand staff get every audience
except Agents only, including ones added later. An agent answering one person reads the profile's
audiences that person qualifies for plus Agents only when the profile allows it
(`agentReadAudiences()`); new profiles allow it by default and the migration added it to existing ones. Organization Support Knowledge keeps its own fixed audiences (Public
and Members only, `modules/support/taxonomy.ts`).

## Reading it

- **Reader:** `app.<root>/support` for any signed-in person (signed-out visitors go to the login
  page and come back): a search box, a filter by App / feature, sections, and one page per tutorial
  (`/support/<slug>`) with related guides. Every guide shows its **Last updated** date (under each guide in the lists and under the title; the console list shows it too): when its content last changed, by a repository sync or a staff edit. It shows only the audiences the person qualifies for,
  but every app's guide (so people can read about apps their organization could turn on); the chat
  agent, the API and the MCP tools also leave out apps the person's organizations do not have.
  The chat widget never loads on pages that hand out keys or codes (`/extension`, `/agents/connect`,
  `/2fa`, `/account`, `/agent-api`).
  A search that finds nothing is kept as an unanswered question.
- **Console editor:** `admin.<root>/support` (any staff reads; only super admins change): tutorials
  (search, state: from repo, edited here, repo updated, generated, archived), an editor per tutorial
  (title, summary, App / feature, section, audience, order, Markdown), Audiences, Unanswered
  questions (paste more, mark answered with the tutorial that answers it, dismiss), Agents,
  ElevenLabs & API, and Chat widget. Every change is in the platform audit log
  (`platform_support.*`, target types `platform_support_article`, `platform_support_audience`,
  `platform_support_profile`, `platform_support_gap`, `platform_setting`). Keys and tokens are never
  in audit metadata.
- **Changelog:** `admin.<root>/changelog`: newest first, the simple summary, apps as filters, and
  "Read more" with the technical detail. `latestChangelog(limit)` in
  `features/changelog/load.ts` gives `{ slug, title, date, summary, apps }` for "What's new" on the
  app home.
- **AI agents (MCP):** `support_tutorials_search`, `support_tutorial_get`, `changelog_list`
  (`docs/AI-AGENTS.md`).

## Access profiles, ElevenLabs and the read API

As in Merlin's access profiles, a **profile** (`platform_support_profiles`) is one support agent or
AI chat tool: a name, the **audiences it may read** (allow-list), a key (`pcs_…`, shown once, only
its SHA-256 stored) and optionally an ElevenLabs agent id and assistant name.

- **ElevenLabs:** a super admin connects the platform's ElevenLabs API key once. **Push to
  ElevenLabs** on a profile (`features/platform-support/platform.ts`) sends one knowledge document
  per tutorial in the profile's audiences (created, updated or removed by content hash, using
  `modules/support/elevenlabs.ts` and `sync.ts`), creates three webhook tools (below) whose
  Authorization header comes from an ElevenLabs workspace secret holding a fresh profile key (the key
  is never stored or shown here; making a new key by hand clears that secret, so the next push
  stores a new one), and sets the agent's prompt to the Platform Support guide
  (`platformSupportGuide()`), keeping tools PubCommand did not create.
- **Bundle:** "Download this profile's bundle" (or the Platform Wide bundle): README, `guide.md`,
  `tools-elevenlabs.json` and one Markdown file per tutorial, for a manual import.
- **Read API** on `app.<root>`, `Authorization: Bearer pcs_…` (never on custom domains; 120 calls a
  minute per profile):
  - `GET /api/v1/platform-support/articles`, `/articles/<slug>`, `/article?slug=`, `/search?q=&limit=`
  - `GET /api/v1/platform-support/user-context?token=`
  - Without a token the results are the profile's audiences. With `token=` (or header
    `x-user-context`) they are narrowed on the server to that person: the profile's audiences that
    the person qualifies for, and only tutorials about apps their organizations have (feature
    tutorials always). A bad or expired token is refused (401), never ignored.

## The chat widget and the person's context

A super admin pastes the chat widget's embed code in Support → Chat widget (e.g.
`<elevenlabs-convai agent-id="…"></elevenlabs-convai><script src="https://unpkg.com/@elevenlabs/convai-widget-embed" async></script>`).
Only https scripts and no `javascript:` links are accepted. `components/support-chat-widget.tsx`
renders it bottom-right on signed-in pages (the organization shell, the app host and the console):
scripts are re-created as real script elements so the embed runs. The app sets no
Content-Security-Policy on its pages, so external widget scripts load.

When a signed-in person's page renders the widget, every `<elevenlabs-convai>` element gets their
context as ElevenLabs **conversation dynamic variables** (its `dynamic-variables` attribute, merged
over any the snippet sets):

| Variable | What |
| --- | --- |
| `user_id` | The person's PubCommand user id |
| `user_name` | Their name (no email or other contact details) |
| `user_organizations` | Plain text: each organization, their role, organization admin or not, the apps they can open there (entitlements and `can()`, as the sidebar) |
| `user_audiences` | The tutorial audiences they qualify for |
| `user_context_token` | The signed user context token |

The **user context token** (`modules/support/user-token.ts`) is `pcu.<payload>.<signature>`: the
user id and an expiry (2 hours), HMAC-SHA256 under a key derived from `AUTH_SECRET`. It carries no
other fact: every call that presents it looks the person up again on the server (name,
organizations, roles, apps, audiences), so nothing a client sends about itself is trusted. The
pushed tools take the token from the dynamic variable (`dynamic_variable: user_context_token` in
the tool's query parameters), never from the model:

- `get_user_context` → `/user-context`: who the person is, their organizations, roles, apps and
  audiences. The guide tells the agent to call it first.
- `search_tutorials` → `/search?q=` and `get_tutorial` → `/article?slug=`, both narrowed to the person.

The guide tells the agent to answer only from tutorials those tools return for the person's token,
and to say "That app isn't enabled for your organization." when someone asks about an app their
organization lacks.

## Gaps

Questions with no answer collect in `platform_support_gaps`, one row per distinct question with a
count (`normalizeQuestion()` from Support Knowledge): reader searches, API searches and MCP searches
that found nothing, plus questions a super admin pastes. A resolved question that comes back is
reopened.
