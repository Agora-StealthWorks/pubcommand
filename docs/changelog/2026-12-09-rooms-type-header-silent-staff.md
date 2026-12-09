---
title: "Live Rooms: room type at the top, staff signed in automatically"
date: 2026-12-09
summary: A room's Settings and Live controls now show its type (Community, Live + chat, Live only or Evergreen) next to the title, including any switch that's coming up. Staff who open a room from PubCommand are signed in to its chat automatically. There's no separate staff link anymore.
apps: [rooms]
---

- `RoomTypeBadge` (`features/rooms/ui.tsx`) shows the mode icon and name, plus a pending switch with its time in the organization's time zone. It appears on room Settings and Live controls.
- **Silent sign-in:** `staff-sign-in?silent=1` answers 303 back to `return` with `staff=none` for anyone signed out, anyone without a chat role, and AI agents. It never shows the login page or the no-role page. A bad `return` is still a 400. Webinar Rooms 8f33fe7 sends people arriving from PubCommand there.
- PubCommand's room links (Rooms list, Settings, Live controls → **Open room**) go through `staff-sign-in?silent=1` (`staffRoomHref`).
