# 2026-12-09: Live Rooms Entry, Links and Sign-ups

## What shipped

- Merged #224 (CTA cards, Before the show, Evergreen schedule, resources); Railway deploy of bc8bf325 succeeded, health ok.
- This PR, for Webinar Rooms commit d0f219b (entry page mockup Stephen approved):
  - **Entry** tab: Who gets in (Open, Watch first `WATCH`, Free sign-up, Members only), Layout (Event page / Pop-up over the room / Quick entry → `gateStyle` + `entry.style`), Landing page elsewhere, event page parts, sign-up card (wording, typed-hex card color, fields, question, SMS consent, member tab), after sign-up, fine print. Moved off Settings.
  - **Links** tab: room link, one-click join with merge tags (Other, Mailchimp, Klaviyo, Iterable), Source → `utm_source`, Evergreen session choice, editable short link `/s/<shortCode>`.
  - **Sign-ups** tab (Manage only): registrations with phone, answer and a Copy button for each personal link (opening a reader's link would sign staff in as them).
  - Client `registrations()` and `register()` for the admin registrations API.

- **Settings by mode** (Stephen found freedom-room, Evergreen, showing a YouTube link that never plays there): a mode header with Change mode and what the mode plays; the current mode's sections first and the other modes' sections in a collapsed "Settings for other modes" group (Stephen: staff set a room up before switching), still editable. Live controls warns before switching to a mode with no video set up. freedom-room's mode was left alone.

## Still open

- Webinar Rooms d0f219b needs Stephen's Railway approval (963418df); until then Entry saves may be refused and Sign-ups asks for the update.
- Not built: filling the host photo from a linked guru (rooms don't link a guru yet), a Funnels hook that calls `register()` when a funnel points at a room, and the `{{room.join_link}}` merge field (PubCommand sends no room emails yet).
- The same invalid `pattern="[a-z0-9-]…"` (browsers now compile patterns with the `v` flag, so the dash must be escaped and the pattern is otherwise ignored) is still in Mini-blog and Funnels slug inputs; fixed only in Live Rooms.
- UI proposals not done (need Stephen): 9 room tabs is a lot (fold Sign-ups into Stats?), merge the two short-link blocks on Links, deleting replaced hero/host photo files from storage.

## Lesson

- Webinar Rooms' `entry` schema is optional-but-not-nullable inside, and PATCH replaces `entry` whole: send it with empty parts left out (`entryApiBody`), never `null`. A contract test on the payload (no nulls, the API's length caps) catches this; the local stand-in accepts anything.
