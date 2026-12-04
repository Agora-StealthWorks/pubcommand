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

## Open

- Stephen must register the Azure app and the Google OAuth client and set the env vars (DEPLOY.md, "Calendar sync").
  Until then the connect buttons say "not set up yet"; the subscribe link works.
- When promo projects replace `calendar_promos`, switch `loadLaunchDates` in `launches.ts` (keep `launchEventId` so a
  launch event is not shown twice). Item keys stay `launch:<id>`: if the id changes from the calendar promo to the
  project, connected calendars get one delete + create per launch (harmless).
- Event links open `/editorial/events/<id>` in the person's current brand; an item of another brand opens "not found"
  until they switch brand (same as other cross-brand links).

## Lesson

- `tenantDb()` refuses `findFirstOrThrow` at run time (typecheck passes): use `findFirst` in tests too.
