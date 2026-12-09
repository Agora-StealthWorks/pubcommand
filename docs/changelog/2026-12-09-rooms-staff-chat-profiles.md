---
title: "Live Rooms: staff chat roles, viewer profiles, top bar, chat rules, event chats and bots"
date: 2026-12-09
summary: Give staff a chat role (moderator, host, admin or guest expert) and they sign in to rooms with their PubCommand account. Viewers can pick a display name and picture. Rooms get a top bar, brand-wide chat rules, a chat for each event, locked channels and bots.
apps: [rooms, websites, settings]
---

- **Chat roles:** `memberships.chatroom_role` (none, moderator, host, admin, guest_expert), edited in organization Settings → Users → a person and in console Users, audited as `member.chatroom_role.changed`.
- **Staff sign-in:** `GET app.<root>/api/live-rooms/staff-sign-in?return=<room URL>` checks the return origin, signs a 2-minute single-use token (HMAC-SHA256 with the hex SHA-256 of `"staff-sso:" + ROOMS_API_TOKEN`) and auto-posts it to Webinar Rooms `/api/staff/sso`. Audited as `rooms.staff_sign_in`; the token is never logged. See `docs/ARCHITECTURE.md`.
- **Viewer profiles (Website API):** `web_members` gains `display_name`, `avatar_asset_id`, `avatar_color`, `display_name_changed_at`. New site-key calls `GET`/`PATCH members/<id>/profile`, `POST`/`DELETE members/<id>/avatar`; `GET me` returns the profile fields and `GET site` returns `accountUrl`. Display names: 2–30 characters, once a day, staff words and the site or brand name refused. Members edit them on My account → Chat profile.
- **Live Rooms screens:** Branding → Top bar and room Settings → Top bar (`topBar`, `topBarMode`); Live Rooms → Chat rules and the room's Chat rules for this room only (`chatRules`); Chat → Event chats and the event chat list (`eventChats`, `eventAction`); Locked channels with bot ticks (`staffOnly`, `botIds`); Live Rooms → Bots (key shown once).
- Migration `20261212100000_chatroom_roles_member_profiles`.
