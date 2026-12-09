---
title: "Live Rooms: duplicate a room"
date: 2026-12-09
summary: Copy a room in one step. Click Duplicate on its row in Live Rooms, check the name and address, and press Duplicate room. The copy keeps all its settings and offers but not its sign-ups or chat.
apps: [rooms]
---

- The Rooms list has **Duplicate** on each row (`rooms.write`). It is a small form with Name and Address, prefilled as "… (copy)" and "…-copy". It calls Webinar Rooms `POST /api/admin/rooms/<id>/duplicate` (webinar-rooms 2b84910).
- Webinar Rooms copies the settings, CTAs and folders, pre-loaded chat and channels. It does not copy sign-ups, questions, messages, event chats, bans, the short link or the PubCommand link. The copy starts OFFLINE.
- PubCommand then gives the copy its own theme (a copy of the original's look, top bar and chat rules), so the two rooms' looks stay separate. The copy's Settings page opens next.
- A 409 shows "The address … is already used". Older Webinar Rooms builds get "needs the latest Webinar Rooms update".
- Audit: `rooms.room.duplicated`, target `room`.
