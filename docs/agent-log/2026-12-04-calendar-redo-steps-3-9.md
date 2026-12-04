# 2026-12-04: Calendar redo, steps 3–9 (wrap-up)

Plan: `docs/agent-log/2026-12-04-calendar-copy-tools-plan.md`. Steps 1–2: `2026-12-04-copy-tools-and-draft-guards.md`.
Per-step notes: `2026-12-04-calendar-step3.md`, `2026-12-04-calendar-step4-drafts.md`, `2026-12-04-editorial-planner.md`,
`2026-12-05-calendar-sync.md`.

## Shipped (all live on pubcommand.com)

- #172 Step 7: send stats come from Reporting's email sends (`mailing_sends`); Airtable removed.
- #173 Step 8: calendar sync (Microsoft / Google) with PKCE.
- #174 Step 6: Calendar linked to the Publications registry (gurus, lists, "Needs linking" tab).
- #175 Step 9: editorial planner and publishing schedules.
- #176 Step 3: promo projects replace calendar promos; Settings → Calendar (stages, email, schedules).
- #177 Send stats folded into Analytics (Reporting sends only).
- #178 Publishing schedules section in Settings → Calendar.
- #180 Step 4: drafts on promo projects, per-draft analysis (Proof and Close), Go Live.
- #179 Step 5: research links (promo project and Big Idea), owner-only research, Master Brain copy restored when the
  promo goes live.
- #181 Step 4 follow-ups: Go Live refuses a draft removed mid-launch; Copy tools never starts a project on the launch
  stage; the last score stays visible while a draft is analyzed again.

## Open

- **Needs Stephen:** calendar sync OAuth apps. Railway lacks `MICROSOFT_CALENDAR_CLIENT_ID` / `_SECRET` and
  `GOOGLE_CALENDAR_CLIENT_ID` / `_SECRET` (the existing Google sign-in client can be reused once its redirect URI and
  calendar scopes are added). Mini-Blog chip decision.
- Decisions taken that Stephen may overrule: research on a promo project is readable by anyone who can open the
  project at once; a super admin sees owner-only research (each view audited); a non-reader can move a project
  between non-launch stages; a project's Brain note is written only once its promo is live.
- Not built: CUB pages (flag off), a purge job for old draft files, agent upload of drafts, the console project page
  loads every draft's full text. Each draft analysis costs 6 AI calls.
- DB review suggested a composite key so `promo_projects.live_draft_id` must be one of the project's own drafts; only
  Go Live sets it today, from the project's drafts.

## Lessons

- A `<Link>` to a GET route that sets a cookie (brand switch) is fired by Next's prefetch: use `prefetch={false}` and
  have the route ignore `Next-Router-Prefetch` / `Sec-Purpose: prefetch`. Now a rule in AGENTS.md.
- Private text (drafts, Big Ideas) leaks through generic plumbing, not the feature: usage snapshots
  (`SNAPSHOT_SKIP_TARGETS`) and the AI call log (`noCopy` AI feature). Now a rule in AGENTS.md.
- Squash-merging one branch makes every branch built on it conflict; have each builder merge main right after
  every merge, keeping both sides of shared lists (tabs, skip targets, docs).
- Migration timestamps that land before an already-applied one still apply on boot (Prisma applies any missing).
- Local DB tests are silently "skipped" when Postgres is not running: check `pg_isready` before trusting a run.
