---
title: "See the Calendar in Outlook, Google or Apple Calendar"
date: 2026-12-05
summary: "The Calendar can now show up in your Outlook, Google or Apple calendar. Connect a Microsoft 365 or Google calendar once and new dates and changes appear there within a minute, or use a private subscribe link that works in any calendar app."
apps: [editorial]
---

New page **Calendar → Sync** (`/editorial/sync`) and a **⟳ Sync** button on the Calendar view.

- **Direct sync** to Microsoft 365 (Microsoft Graph) or Google Calendar (Calendar API v3): connect with OAuth, pick a
  calendar the account can write to (shared calendars included) and the brands. Saves in the Calendar start a run right
  after the response, and the new `editorial.calendar-sync` job (every minute) catches anything left and re-checks each
  connection every 15 minutes. Edits update the same remote event (`calendar_sync_items` maps item → remote id with a
  content hash); deletes remove it. Tokens encrypted with `AUTH_SECRET`; Disconnect revokes the Google grant and deletes
  the tokens. Needs `MICROSOFT_CALENDAR_CLIENT_ID/SECRET` and `GOOGLE_CALENDAR_CLIENT_ID/SECRET` (DEPLOY.md); until
  then the buttons say "not set up yet".
- **Subscribe link**: a private ICS link per person, for one brand or all the brands they may see
  (`/api/calendar/feed/<token>.ics`, no session). Only a hash of the token is stored; it is shown once, can be replaced
  or turned off, and every request re-checks the person's access.
- What is shown: events on their own days (times in US Eastern), issues on their mail date (title and publication code
  only), promo launch dates (by name only). No issue bodies, promo copy, drafts or notes leave PubCommand.
- Tables: `calendar_feed_tokens`, `calendar_sync_connections`, `calendar_sync_items` (migration
  `20261206130000_calendar_sync`, row-level security). Audit: `calendar.feed.*`, `calendar.sync.*`.
