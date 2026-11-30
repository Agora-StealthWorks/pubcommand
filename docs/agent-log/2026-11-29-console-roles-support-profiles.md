# 2026-11-29 Console reorganization, roles & groups, PubCommand Support, profiles & top bar

## Shipped
One PR from branch `claude/blissful-cori-gir219`, built by four parallel builders in worktrees and merged here:
- **Console:** grouped sidebar (Master Brain → BrainChat; Platform Settings → Emails, Usage, AI Agents, Changelog, Support knowledge), one Users table (Staff merged, `/staff` redirects), Plans out of the nav (`/plans` → `/apps`), Apps page (turn an app off for everyone = PlatformSetting `disabled_apps`, card settings, Defaults by niche), Organizations table with Edit + Open org, email masthead logo width (80–400 px, default 240).
- **Roles & groups:** platform role templates (`platform_role_templates`) that every org role with the same slug follows unless the org customized that app (`role_app_overrides`); platform and org groups. Built-in templates pick up a new app's defaults once (`known_modules`). An org's own custom role that shares a slug is never linked or renamed.
- **Profiles & top bar:** `app.<root>/account` (picture, position, primary org, socials), user menu top right (Your settings, Downloads, Support, Log out), org + brand pickers in the top bar, brand logo under the PubCommand logo, the logo opens the new app home (`?home=1`), `/downloads`, `/whats-new`. VidRipper is its own app (`vidripper.*`, backfilled from intel); it needs the VidRipper app only.
- **PubCommand Support:** platform KB from `docs/tutorials/*.md` with editable audiences (Platform Wide, Org Admin, Platform Admin), App/feature field, reader at `app.<root>/support`, console editor, generated "Which apps each organization has" article, ElevenLabs push + bundle + read API, chat widget with signed user-context token. Changelog from `docs/changelog/*.md`. New `support-docs` coding agent and the AGENTS.md rule.

## Open
- ElevenLabs: confirm on the first real push that the tool parameter `dynamic_variable` is read; the user token goes as a query parameter (`?token=`), consider moving it to a header.
- BILLING staff have no plan screen now that Plans is hidden; `PlansConsole` and the plan server actions are unused. Decide whether to delete them.
- UI proposals awaiting Stephen: rename console "Support knowledge" to "PubCommand Support"; slimmer Users table with real pictures; Organizations tabs under the heading; "More actions" on the org page; shared member rows.
- `apps/web/e2e/viewport.spec.ts` orgs checks were updated but not run; `/viewport/app` fixture still shows the old picker.
- Email change has no confirm-new-address flow, so it's read-only on the profile.

## Lesson
- Parallel worktree builders share one local Postgres: a migration from one builder is applied for all, and tests from different worktrees race (one deleted an org mid-sync). Run the full suite once after merging with `--concurrency=1` and `DATABASE_URL` exported.
- Built-in role templates were insert-only, so an app added after the template (VidRipper) was missing from User/Editor; fixed with `known_modules`.
- `createdb`/`psql` without `PGPASSWORD=postgres` hang on a password prompt here.
