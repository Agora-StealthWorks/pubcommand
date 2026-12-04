---
title: "See the Calendar in Outlook, Google or Apple Calendar"
date: 2026-12-05
summary: "The Calendar can now show up in your Outlook, Google or Apple calendar. Press Sync on the Calendar to make a private link that works in any calendar app, or connect a Microsoft 365 or Google calendar so changes appear there within a minute."
apps: [editorial]
---

New page **Calendar → Sync** (`/editorial/sync`) and a **⟳ Sync** button on the Calendar view.

- **Direct sync** to Microsoft 365 (Microsoft Graph) or Google Calendar (Calendar API v3): connect with OAuth (PKCE
  S256, single-use state tied to a short-lived httpOnly cookie, the signed-in person always checked), pick a calendar
  the account can write to (shared calendars included) and the brands. Only the person who connected an account can
  list its calendars, change the target or press Sync now; organization admins can only pause or disconnect other
  people's connections. Saves in the Calendar mark connections as wanting a run and run at most two right after the
  response (the saver's own first); the new `editorial.calendar-sync` job (every minute) picks due connections in SQL
  and re-checks each every 15 minutes. Edits update the same remote event (`calendar_sync_items` maps item → remote id
  with a content hash); deletes remove it; creates carry a stable key so a repeat never duplicates an event. A pause or
  calendar change during a run is never undone. Errors back off (`retry_after`, honouring Retry-After). Tokens are
  encrypted with `AUTH_SECRET`; Disconnect revokes the Google grant and deletes the tokens. Removing a member or
  deleting an account drops their connections and links. Needs `MICROSOFT_CALENDAR_CLIENT_ID/SECRET` and
  `GOOGLE_CALENDAR_CLIENT_ID/SECRET` (DEPLOY.md); until then the buttons are hidden (admins see a note).
- **Subscribe link**: made on the spot from the ⟳ Sync panel for the current brand (or all brands), with Copy, "Open in
  Apple Calendar or Outlook" and "Add to Google Calendar". One link per person per choice; a new one replaces the old
  (`/api/calendar/feed/<token>.ics`, no session). Only a hash of the token is stored; it is shown once, can be replaced
  or turned off, and every request re-checks the person's access and brands. Feeds are cached up to five minutes;
  unknown links are rate-limited per address.
- What is shown: events on their own days (times in US Eastern), issues on their mail date (title and publication code
  only), promo launch dates (by name only; not ideas or cancelled, tabled or completed promos). No issue bodies, promo
  copy, drafts or notes leave PubCommand.
- Tables: `calendar_feed_tokens`, `calendar_sync_connections`, `calendar_sync_items` (migration
  `20261206130000_calendar_sync`, row-level security). Audit: `calendar.feed.*`, `calendar.sync.*`.
