---
title: "Live Rooms: Entry page, room links, sign-ups and settings by mode"
date: 2026-12-09
summary: Each live room has a new Entry tab to choose who gets in (including "Watch first") and design its sign-up page, and a Links tab with ready-to-copy room, one-click join and short links. Admins can see who signed up. Room Settings now show only what the room's mode uses.
apps: [rooms]
---

- **Entry tab** (`/rooms/<id>/entry`), replacing the entry fields on Settings. **Who gets in** cards: Open, **Watch first** (new `gate` `WATCH`: anyone watches, a "Join the conversation" box in the chat asks for name and email), Free sign-up and Members only. Open and Watch first fold away everything but the fine print.
- **Layout** cards: Event page, Pop-up over the room, Quick entry (`gateStyle` PAGE/OVERLAY plus `entry.style` page/quick), and **Landing page elsewhere** (`entry.landingUrl`).
- The room's `entry` settings: eyebrow, hero (off-air picture, uploaded picture or MP4, or none), up to 5 "What you'll learn" lines, show date/host/count switches, host title and photo upload, card color (typed hex), fields (first name, last name, phone, question: required/optional/off; email always), question wording, SMS consent, fine print, member tab, and what happens after sign-up (thanks / room / url, straight-in minutes, calendar buttons, headline). The page title and subtitle stay the room's own.
- **Links tab** (`/rooms/<id>/links`): room link `/r/<slug>`, one-click join `/j/<slug>` with merge tags for Other, Mailchimp, Klaviyo and Iterable, a Source box (`utm_source`), session choice for Evergreen rooms (`next`, `now`, `pick`, a set time), and the editable short link `/s/<shortCode>` (`shortCode`, 2–24 characters, unique).
- **Sign-ups** (`/rooms/<id>/signups`, Manage only): the room's registrations from `GET /api/admin/rooms/<id>/registrations`, 50 a page, with name, phone, session, joined, minutes watched, source, answer and personal join link. Contact details stay on this screen; audit entries (`rooms.entry.updated`, `rooms.shortlink.updated`) hold settings only.
- The client also has `register()` for `POST /api/admin/rooms/<id>/registrations` (landing pages elsewhere; returns the personal `joinLink`).
- Needs Webinar Rooms commit d0f219b deployed; until then the new settings may be refused and Sign-ups asks for the update.
- **Settings by mode:** the room's Settings show the current mode, a Change mode link and what the mode plays (`MODE_PLAYS`), then only the sections that mode uses: General, Live video (stream, link, size, Before the show) for Live modes, Recording and schedule for Evergreen, Beside the video for Live + chat and Evergreen, and a Chat pointer for Community and Live + chat. Hidden sections are sent back unchanged, so nothing saved is lost. Live controls warns before switching to a mode whose video isn't set up (`modeVideoGap`).
