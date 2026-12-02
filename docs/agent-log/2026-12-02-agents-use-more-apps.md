# 2026-12-02: AI agents use more apps (registry, Pub Size, calendar, charts, forms, research, browsing, console)

## What shipped (branch `claude/beautiful-ride-uujnd0`)
- Organization agents: their own organization's Publications registry records and lists (no delete, merge or
  move; `pubsetup.manage`), Pub Size for their own publications (`performance.read`), the editorial calendar
  (`calendar_*`, logic moved to `features/calendar/records.ts`), ChartBuilder (`chart_options`, `*_chart`), the
  Forms builder and responses (`get_form_builder`, `save_form_builder`, `get_form_responses`) and the Research
  tool (`get_research_project`, `add_research_source`, `edit_research_outline`) through `/agent-api/forms|research`.
- Platform agents: read-only browsing of every user-facing page, `as_role` (view as a member with that role;
  only narrows), `screenshot_page` (headless Chromium, `CHROMIUM_PATH`, installed in the Dockerfile) and
  `qa_page`; menus, app card images, sidebar icons, organization and brand logos (`console-tools.ts`, shared save
  code in `features/app-cards/menu-admin.ts` and `features/org-branding/staff.ts`); `support_tutorial_create`
  (plus the console's Platform Support → New tutorial).
- Console → AI Agents → **Permissions** tab, built from the live tool list (`features/agents/catalog.ts`).
- Write tools hide themselves from read-only platform agents, so the tab is accurate.
- Review fixes before shipping: Pub Size matched by registry publication id (not just code) and agents cannot
  take another organization's pub code; the screenshot browser sends the pass only with the top-level page and
  its static files and checks every off-site redirect hop; read-only passes refused on any request with a body;
  `get_chart` no longer writes; suspended organizations skipped.

## Open
- **Not merged from this session.** The repository was renamed to Agora-StealthWorks; this session is attached
  under the old name, so the GitHub API (PRs, merge, CI status) is refused here. `git push` to the branch works.
  Open and merge the PR from the branch, or continue in a session started with agora-stealthworks/pubcommand.
- The Docker image (chromium + fonts on node:22-alpine) was not built here (no Docker daemon). If the Railway
  build fails on an apk package, drop that font package; the previous deploy keeps running.
- Forms app (unchanged): a show/hide rule that depends on a question on the same page drops that answer silently,
  and the publish check does not warn. Raised with Stephen.
- `pub_sizes` is not in BrainChat's tool allowlist.

## Lessons
- Five builders in parallel worktrees all appended to `allTools()` and `docs/AI-AGENTS.md`: every merge
  conflicted on the same line. A small resolver script (keep both imports, union the spread list, keep both doc
  sections) made each merge a minute; give builders separate files and expect this.
- Playwright's `route` handler is not called again for a redirect's next address: follow redirects yourself with
  `route.fetch({ maxRedirects: 0 })` and check each hop, or a public host can redirect the browser to a private one.
- Worktree subagents may start from `origin/main` rather than the current branch; tell them to fast-forward to
  the branch tip first when their work depends on it.
