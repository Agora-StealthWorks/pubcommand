# 2026-12-05: Calendar sync (step 8 of the Calendar redo)

**Shipped:** https://github.com/Agora-StealthWorks/pubcommand/pull/173 (not merged by the builder). Calendar → Sync (`/editorial/sync`) and the **⟳ Sync** button on the
Calendar view.

- Private subscribe (ICS) links per person, one brand or all brands (`calendar_feed_tokens`, SHA-256 hash only,
  shown once, Make a new link / Turn off, audited). `GET /api/calendar/feed/<token>.ics` on the org host, no session,
  access re-checked per request, 5-minute cache and 20 requests/minute per link.
- Direct sync to Microsoft 365 (Graph) and Google Calendar (v3) with plain fetch: OAuth connect, pick a calendar and
  brands, `calendar_sync_items` maps item → remote event (content hash) so edits update and deletes remove. Saves in
  `records.ts` call `syncCalendarsSoon()` (run after the response); job `editorial.calendar-sync` every minute for the
  rest and a 15-minute re-check. Tokens sealed with `encryptSecret` (purpose `calendar-sync-token`).
- Launch dates come through one adapter: `apps/web/src/features/calendar/sync/launches.ts` (today `calendar_promos`).
- Migration `20261206130000_calendar_sync`.

## Review fixes (same PR)

- Only the owner of a connection lists its calendars, changes the target or presses Sync now; admins only pause or
  disconnect others' (`mayActOn`). The page never calls a provider with someone else's token.
- Runs: each item write is guarded by the claim (`sync_started_at`, same `calendar_id`, still active); the end update
  is `where syncStartedAt = startedAt AND calendarId = run's`, and status is written only for needs_reconnect. Stable
  create keys (Google event id, Graph `transactionId`). Backoff in `retry_after` / `failure_count`.
- OAuth: PKCE S256, nonce + verifier + redirect address in a sealed httpOnly cookie on the callback path, single use;
  the signed-in user check always runs.
- Leaving members: `removeOrganizationMember` / `deleteUserAccount` drop connections and links and return the grants
  to revoke. Owners without membership get paused with a reason.
- Feed: malformed `%` is a 404; per-address limit for unknown links; brands re-checked on cache hits. One link per
  person per scope. Launches leave out Idea and closed stages.
- UI: the ⟳ Sync panel makes the link on the spot; unset providers are hidden from staff (admins get a note).

## Open

- Stephen must register the Azure app and the Google OAuth client and set the env vars (DEPLOY.md, "Calendar sync").
  Until then the connect buttons are hidden (admins see a note); the subscribe link works.
- When promo projects replace `calendar_promos`, switch `loadLaunchDates` in `launches.ts` (keep `launchEventId` so a
  launch event is not shown twice). Item keys stay `launch:<id>`: if the id changes from the calendar promo to the
  project, connected calendars get one delete + create per launch (harmless).
- Event links open `/editorial/events/<id>` in the person's current brand; an item of another brand opens "not found"
  until they switch brand (same as other cross-brand links).

## Lesson

- `tenantDb()` refuses `findFirstOrThrow` at run time (typecheck passes): use `findFirst` in tests too.
- A server action's `redirect()` inside `try` is caught like an error: keep redirects outside try blocks (the sync
  actions return results and redirect after).
- Locally, without a shared cookie domain, an OAuth callback on the app host cannot see the org-host session: send the
  provider back to the host that started instead of skipping the signed-in check.
