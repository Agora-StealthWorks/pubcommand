---
title: "Live Rooms: warning before unsaved changes are lost"
date: 2026-12-09
summary: A room's Settings and Entry pages now warn you if you press one Save button while another section still has changes that aren't saved, and before you leave the page with unsaved changes.
apps: [rooms]
---

- The room Settings and Entry pages hold several forms, each with its own Save (room, schedule, resources, upload). Only the pressed form is sent, so a change in another form was dropped while the page said "saved". That is how a blurred pop-up sign-up chosen in the old Settings "Entry screen" could look saved and not reach Webinar Rooms.
- `features/rooms/unsaved-guard.tsx` (`UnsavedGuard`) tracks forms with changes (inputs tied by the `form` attribute count for their form) and asks before a different form is saved, and before leaving the page.
- Live only: the mode text now says questions go in a box under the video (Webinar Rooms 44092d3 has no side column in Live only).
- The blurred pop-up is now the **Pop-up over the room** layout on the room's **Entry** tab, saved with **Save entry**.
