# PubCommand: rules for Claude Code and every coding agent

Claude Code reads this file through `CLAUDE.md`. Codex, Cursor (GrokBot), Copilot and other agents
read it directly. It is the single source: change the rules here.

## The Goal of PubCommand

The goal of PubCommand is two-fold.

1. Provide publication staff tools and shared knowledge base to improve their work efficiency
2. To teach a master brain about the industry, what's working and how operations work so that smart tools can be developed.

## Hierarchy and Alternative Terms

| --- | Publishing Group (Example: Agora). A group can span several niches (Agora: FinPub and Health)

| --- | --- | Publisher / Affiliate / "Organization"  (Example: The Oxford Group)

| --- | --- | --- | --- | Brand / Franchise  (Example: The Monument Traders Alliance)

| --- | --- | --- | --- | --- | Publications / Newsletters / Products / Services, supplements included (Example: The McCall Innovation Report) (Signified by a pub code... ie: XAI)

| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | Lists (Example: The McCall Innovation Report Editorial or Dedicated lists)

## The agent team

The main session is the **Master Agent**. It talks to Stephen, plans the work, does small jobs
itself and hands specialist work to the subagents in `.claude/agents/`. Subagents cannot start
other subagents, so the Master Agent coordinates all of them: it sends independent jobs out in
parallel and gives each one a short, complete brief (what changed, which files, what to check).

| Agent | Use it for | It must not |
| --- | --- | --- |
| `github` (has the `/ship` skill) | Commit, push, PR, conflicts, merge when CI is green | Force-push, skip CI, merge red |
| `railway` | Deploy status and logs, variables, services, domains/DNS, Postgres backups | Delete services, volumes or domains; print secret values |
| `qa` | The rules below, code quality, tests, "does it actually work" | Fix things itself (it reports; the Master Agent fixes) |
| `database` | Every schema change or migration, data safety, tenant isolation (RLS), production data questions | Run writes or destructive SQL on production |
| `brain` | Master Brain health: duplicates, organization, access, learning from usage and uploads, the brain-learning goals | Hard-delete notes, rewrite notes staff edited |
| `ui` | Keep the interface simple as features are added | Remove a feature without Stephen's OK |
| `support-docs` | Changelog entries and Support tutorials in plain language, from the diff; every app has a tutorial | Write code-speak in summaries or tutorials; edit the generated organization-apps article |

How the Master Agent runs a change:

1. **Plan.** Small change: do it directly. Larger: split it, send research or review to subagents.
2. **Build.** Make the change, with its doc update and audit logging (rules below).
3. **Check, in parallel.** `qa` always. `database` when anything under `packages/db/prisma/` changed.
   `ui` when pages or components changed. `brain` when Brain, knowledge, usage or iSpy learning changed.
   `support-docs` when user-facing functionality was added or changed (changelog entry + tutorial).
4. **Fix** what they report.
5. **Ship.** Hand to `github` (or run `/ship` directly). After the merge, `railway` checks the deploy once.
6. **Log.** Write the session note (below).

Do not ask permission to deploy or commit. Do it in a way that will not overwrite previous work
and resolves any conflicts.

## Where things live

- `apps/web`: the Next.js app for every host (marketing, `app.`, `admin.` console, organization sites, custom domains). Features in `apps/web/src/features/<feature>`, jobs in `apps/web/src/jobs`.
- `apps/worker`: background worker (port 3001, `GET /health`).
- `modules/<app>`: one folder per app (charts, editorial, forms, funnels, intel, ispy, knowledge, miniblog, performance, promo-studio, pubsetup, research, settings, support, testimonials, websites, wiki), each with a `README.md`.
- `packages/db`: Prisma schema and migrations (`prisma/schema/migrations/`), tenancy (`tenant.ts`), RLS. Most database tests are here.
- `packages/auth`, `packages/core` (`can()`, host routing), `packages/ui` (shared components), `packages/ai`, `packages/market`.
- Brain code: `apps/web/src/features/brain`, `main-brain`, `brain-conflicts`, `brain-chat`, `usage` (Operations Brain, `reference.ts`).
- `docs/`: platform docs, synced into the Master Brain. `DEPLOY.md`: the Railway map.
- `docs/agent-log/`: session notes from coding agents (not synced into the Brain).

## One record per real thing (no duplicate fields)

Every real-world thing has **exactly one canonical record** and **one place admins edit it**. Everything else links to it.

- Apps reference the record **by id** and read its name (and code, aliases, front-end/back-end…) from it at read time.
- **No copied identity fields**: never store a second copy of a name, code or alias in another table or in a Brain
  note. A cache of a resolved value is allowed only when the owner's id is stored next to it and it is recomputed
  when the owner changes (e.g. `promos.bucket` with `bucket_source`).
- **Free text is input, not a record.** Text people type or the AI extracts is resolved to the canonical record
  (exact name, alias or code). Unmatched or ambiguous text goes to a review list, **never** a new duplicate record.
- A new feature that needs one of these things **links to the owner** (a foreign key or id column). If the owner is
  missing a field the feature needs, add the field to the owner, not to the feature.
- Full linking rules: `docs/DATA-MODEL.md`.

| Real thing | Owner (the one record) | Where admins edit it |
| --- | --- | --- |
| Publishing group, publisher, brand/franchise, publication (pub code, front-end/back-end), list, guru | Publications registry: `ispy_publishers`, `ispy_brands`, `ispy_publications`, `ispy_lists`, `ispy_gurus` (+ `ispy_guru_publications`) | Console → **Publications** |
| Publication type (Front-end, Back-end, Pro…) | `publication_types` (publications store its key) | Console → Admin Settings → **Publication types** |
| Promo | the universal promo record: `promos` (+ `promo_codes`, `promo_versions`) | the promo record page (Promos) |
| Organization | `organizations`; registry publishers link to it (`linked_organization_id`) | Console → Organizations; organization Settings |
| Brand of an organization | **one record, one id**: its registry row (`ispy_brands`: publisher, aliases, publications) and its organization row (`brands`: tenant data) share the id (`ispy_brands.linked_brand_id = id`, one live registry brand per organization brand). Create, rename, move, fold and remove change both together (`features/publications/one-brand.ts`, `docs/DATA-MODEL.md` "One brand record"); never write one side alone | Console → **Publications** (organization Settings → Brands for its tenant settings) |
| Publication Setup details (descriptions, offers, logos) | `calendar_publications`, linked from `ispy_publications.linked_calendar_publication_id` | Publication Setup |
| Sales | Reporting `sales_records` | Reporting |
| Promo results | `promo_pulls` | computed (Promo Model) |
| Promo project, draft copy, big idea, copy platform | `promo_projects` (one per promo), `promo_drafts`, `copy_ideas`, `copy_platforms` (`docs/DATA-MODEL.md` "Promo projects, drafts and Copy tools") | Calendar → Promo projects; Copy tools |
| ChartBuilder app-wide template | `chart_platform_templates` (organizations hold linked copies in `chart_templates.platform_template_id`, rewritten on every change) | Console → Admin Settings → **ChartBuilder templates** |
| Staff and users | `users` (+ `platform_staff`, memberships) | Console → Users; organization Settings |

## Keep the Brain's knowledge of the app current (required)

The admin console's **Master Brain → Operations → How PubCommand works** is built from this
repository's documentation, and the Brain, BrainChat and the platform AI agents rely on it to
know what the app does today. It is synced on every boot and every night
(`apps/web/src/features/usage/reference.ts`). So **every change that adds, removes or changes
functionality must update the matching doc in the same commit**:

| What changed | Update |
| --- | --- |
| An app (forms, funnels, promo analyzer, mini-blog, websites…) | `modules/<app>/README.md` (create one if the app has none) |
| Platform: tenancy, permissions, hosts, auth, sessions, jobs, storage | `docs/ARCHITECTURE.md` (and `docs/MODULES.md` / `docs/BUILDING-APPS.md` when relevant) |
| AI agents, MCP tools | `docs/AI-AGENTS.md` |
| Usage tracking, the Usage page, the Operations Brain | `docs/USAGE.md` |
| Deploy, environment variables | `DEPLOY.md` |
| The coding-agent team in this file | `docs/CODING-AGENTS.md` |
| A new doc topic | a new `docs/<TOPIC>.md` (it is picked up automatically under Platform) |
| Any user-facing functionality (added, changed, removed) | a `docs/changelog/YYYY-MM-DD-<topic>.md` entry **and** the matching `docs/tutorials/<app-or-feature>.md` |
| Platform Support, the changelog, the chat widget | `docs/SUPPORT-KB.md` |

Write docs as the current state of the product, in plain language: what it does, where it is,
who can use it, and the rules it follows. Not a changelog. The first `# heading` becomes the
note's title. A new `modules/<app>/README.md` appears under **Apps** without any other change.

## Support tutorials and the changelog (required)

Every change that adds or changes user-facing functionality must, **in the same commit**:

1. **Add a changelog entry** `docs/changelog/YYYY-MM-DD-<topic>.md` with front matter `title`, `date`,
   `summary` (one to three very simple sentences anyone can understand: what people can now do) and
   `apps` (module ids or features), and a body that is the technical "Read more".
2. **Create or update the matching tutorial** `docs/tutorials/<app-or-feature>.md`, written super simply
   for non-technical people: what it is, when to use it, numbered steps with the exact button names,
   tips, common questions. Front matter: `title`, `app` (module id or feature key), `audience`
   (`platform-wide` for everyday users, `org-admin` for anything in organization Settings,
   `platform-admin` for console-only topics), `order`, `summary`.

Both sync on boot and nightly into Platform Support (`app.<root>/support`, the support chat) and the
console's Changelog (`docs/SUPPORT-KB.md`). A new app needs a tutorial: `modules/src/support-docs.test.ts`
fails without one, and fails if any tutorial or changelog front matter does not parse.
The `support-docs` agent (`.claude/agents/support-docs.md`) writes both from a diff.

## Log what people do

Every create, change, publish or delete in an app must call `appendOrgAudit()` (organization
actions) or `appendPlatformAudit()` (console actions) with a real `targetType` (the table name in
singular, e.g. `form`, `text_post`) and `targetId`. That is what the Usage page, the activity
feed and the Operations Brain learn from (`docs/USAGE.md`). Never put secrets or people's contact
details in audit metadata.

## Checks and shipping

- Before committing, run the **quick checks** for what changed (the `/ship` skill,
  `.claude/skills/ship/SKILL.md`): `pnpm lint` and `pnpm turbo typecheck test --filter='...[origin/main]'`.
  Database tests need a local Postgres. Cloud sessions on the **PubCommand** environment have one
  installed and migrated by its setup script: run `service postgresql start` once (the tests'
  default `DATABASE_URL` matches it). Elsewhere use the one from `README.md`. If none can start,
  database tests may fail with a connection error: say so in the PR and let CI run them. Do not
  spend time setting one up.
- CI (`.github/workflows/ci.yml`) runs on every pull request and every push to `main` (a branch push alone does not run it; open the PR). A newer push to a PR cancels its older run. Three parallel jobs: lint + typecheck, every test
  against Postgres, and the web build. CI green is the gate for merging to `main`.
- Merging to `main` deploys the `pubcommand` service on Railway. Migrations run on boot.
- Database changes need a migration in `packages/db/prisma/schema/migrations/`.
- Web tests must live under `apps/web/src/features/**` (`*.test.ts`): vitest includes nothing else, so tests elsewhere never run in CI.
- Never pass the local `DATABASE_URL` as Prisma's `--shadow-database-url`: Prisma resets the shadow database, which wipes it.
- Never compose raw SQL with `Prisma.sql` / `Prisma.raw` fragments inside `$queryRaw`: in the production bundle a fragment can arrive as a JSON parameter ("invalid input syntax for type json"), while tests pass. Write the SQL inline and pass values as plain parameters.
- Database tests must not depend on row order from text sorting: CI's Postgres collation differs from local. Sort in the test or compare as sets.
- Database tests must not rely on seed data (plans, the console workspace): CI's database starts empty, so create what the test needs.
- Layout, commands and local setup: `README.md`. Architecture: `docs/ARCHITECTURE.md`. Adding an app: `docs/BUILDING-APPS.md`.
- Emailed one-time links must never be used up by a GET: email security scanners open every link. GET shows a confirm page; a same-origin POST uses the token (see `api/auth/magic-link/verify`).
- Every AI call (`runStructured`, `runText`, `streamText`, `runChat`) passes a `feature` id listed in `AI_FEATURES` (`apps/web/src/features/ai-models/features.ts`), so Console → AI Models can measure it and an admin can change its model. A test fails otherwise.
- Tabs or menus drawn by a `layout.tsx` must highlight themselves in the browser: use `TabLink` (`apps/web/src/components/tab-link.tsx`), never an `active` worked out from `currentRequest()`. Layouts are not re-rendered when someone moves between their pages, so a server-computed highlight stays on the first page.
- A `<Link>` to a GET route that changes state (sets a cookie, switches brand) is fired by Next's prefetch: give it `prefetch={false}` and have the route ignore requests with `Next-Router-Prefetch` or `Sec-Purpose: prefetch`.
- Private text (draft copy, Big Ideas, owner-only work) must stay out of generic logs too: add its audit target to `SNAPSHOT_SKIP_TARGETS` (`packages/core/src/usage.ts`) so usage snapshots skip it, and send AI calls that read it through an `AI_FEATURES` entry with `noCopy` so `ai_calls` keeps no text.
- Database tests are skipped, not failed, when Postgres is down: check `pg_isready` before trusting a local run.
- Module-level state set from `instrumentation.ts` (boot) is not seen by pages or server actions: Next.js bundles them separately. Keep process-wide singletons (registries, caches, AsyncLocalStorage) on `globalThis` under a `Symbol.for(...)` key.
- With middleware on the Node.js runtime (Next 15.5), a route that awaits anything that yields to the event loop (a token or DB check, even a 1 ms timer) before reading its request body gets a cut-off body on slow uploads: Next swaps in the buffered body without awaiting it. Export every `POST`/`PUT`/`PATCH`/`DELETE` route handler wrapped: `export const POST = withBufferedBody(handlePost)` (`apps/web/src/lib/buffered-body.ts`); `features/request-body/buffered-body.test.ts` fails otherwise. Only `/api/extension/*` (outside the middleware matcher) is exempt. Server actions are not affected.
- An `ispyDb`/`platformTx` callback that returns `{ ok: false }` still commits what it already wrote: throw (and catch outside) to roll back a refusal that comes after writes.
- `tenantDb()` supports only find*, count, create, updateMany and deleteMany: `createMany`, `groupBy`, `upsert` and friends throw `TenantIsolationError` at run time though typecheck passes. Use `withOrgContext(rawPrisma(), organizationId, (tx) => …)` for those.
- When a change makes an argument required or changes a function's contract, grep every caller, tests included: test files are not typechecked, so only CI catches them.
- AI agent tools declare an `effect` (read, write, delete, admin) and their `available` checks only app access; every server action that deletes, discards, removes, merges, unlinks, revokes or archives calls `assertAgentMay("delete", "<app id>")` first; org delete/admin tools set `permission` so Custom agents need Manage on that app; `features/agents/catalog.test.ts` must pass (see "Making a feature agent-ready" in `docs/BUILDING-APPS.md`).
- Every promo reader leaves out draft promos (`lifecycle = 'draft'`, a promo project's promo before launch): spread `NOT_DRAFT_PROMO` (`@pubcommand/db`) into Prisma promo reads, write `AND p.lifecycle <> 'draft'` inline in raw SQL, or add a `// draft-promos: <reason>` comment where drafts must be included (registry upkeep, merges, "does a promo already own this code" lookups). Child-table reads that filter on `promo: { … }` follow the same rule. `apps/web/src/features/promos/draft-filter.test.ts` fails otherwise.
- A migration that gives a new app the grants of an existing one must copy `role_permissions` **and** `platform_role_template_grants`, `role_app_overrides` and the group app rows (`user_group_apps`, `platform_user_group_apps`): otherwise the boot role sync takes the grants away again (see `20261205100000_copy_tools_app`).
- A server page or action can't call a function exported from a `"use client"` file, even plain data code: it builds and typechecks, then throws at run time. Put shared helpers in a plain `.ts` file next to it.
- The Brain should always be learning and evaluating.

## Session protocol

Start of a session:

1. Read the newest two or three notes in `docs/agent-log/` (open items and lessons).
2. `git fetch origin main` and merge it into your branch before you change anything.
3. `~/GitHub/pubcommand` is shared by several sessions and may hold someone else's uncommitted work: never switch branches or commit there. Work in your own worktree (`git worktree add ../pubcommand-wt-<topic> -b <branch> origin/main`, then `pnpm install` and `pnpm --filter @pubcommand/db generate`).

End of a session (after shipping):

1. Write `docs/agent-log/YYYY-MM-DD-<topic>.md`: what shipped (PR links), what is still open, and a
   **Lesson** if something cost time (a Railway quirk, a flaky test, a rule that was unclear).
2. If a lesson is a lasting rule, add it to this file or to the agent it belongs to.
