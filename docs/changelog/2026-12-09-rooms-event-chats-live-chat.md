---
title: "Live Rooms: event chats are for Live + chat rooms"
date: 2026-12-09
summary: The "A new chat for each event" settings now show only in Live + chat rooms. Evergreen recordings have no single live event to give a chat to.
apps: [rooms]
---

- `MODE_HAS_EVENT_CHATS` is true only for LIVE_CHAT. The Chat tab hides the Event chats card in other modes, and the save action refuses them.
- The brand's themes are now requested with `GET /api/admin/themes?ownerRef=<brand>` (Webinar Rooms 5abc270). Older Webinar Rooms builds ignore the filter, so PubCommand still filters the list itself.
