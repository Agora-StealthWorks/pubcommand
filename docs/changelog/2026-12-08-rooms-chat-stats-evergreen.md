---
title: "Rooms: every mode, chat moderation, stats, uploads and more room settings"
date: 2026-12-08
summary: "All four room modes now work, including Evergreen replays and Community chat rooms. You can moderate chat and post as the host, see each room's stats, upload logos and recordings, give offers their own colors, and choose the room's video, size and entry screen."
apps: [rooms]
---

## What is new

- **Room settings** (Rooms → a room → Settings):
  - **Video:** our IVS stream or a YouTube, Vimeo or Wistia link (`videoSource`, `embedUrl`), and the video width (`videoWidth`, 480–1920 px, default 960).
  - **Evergreen:** a recording link (MP4 or HLS) or **Upload a recording** (MP4 up to 55 MB), its length (`recordingSeconds`), and one showing or a repeat every 5–1440 minutes (`evergreenEveryMinutes`, counted from `startsAt`).
  - **Entry screen:** a sign-up page, or the room blurred with the sign-up as a pop-up (`gateStyle`), with the room's own headline, text and button wording (`gateHeadline`, `gateText`, `gateButton`). In open rooms guests can chat with just a name.
- **All four modes work** (Live only, Live + chat, Evergreen, Community): the "being built" labels are gone, and the mode picker says what each one shows.
- **Calls-to-action** can have their own background, text, button and button-text colors (`colorBg`, `colorText`, `colorButton`, `colorButtonText`; unticked = the room theme).
- **Chat tab** (new): chat channels (add, rename, reorder, staff-only, delete; a room keeps at least one) and the **Evergreen chat script** (one line per message, `time, name, message`, or pasted from a spreadsheet; saving replaces the script).
- **Live controls → Chat:** the latest messages, hidden ones included, with **Hide** / **Restore**, and **Post as host** into any channel.
- **Stats tab** (new, admins with Manage Rooms): watching now, viewers, paid and free, average minutes, stayed 10+/30+ minutes, offer clicks, click rate and clicks per offer, questions, chat activity, joins per hour for 48 hours.
- **Branding:** logos and the icon are uploads, not links (PNG, JPG, WebP, GIF, SVG up to 5 MB).

## How it works

- Everything goes through the Webinar Rooms admin API (commit ccd0a7f): `PATCH /api/admin/rooms/:id`, CTA create/update, `GET/POST /rooms/:id/channels`, `PATCH/DELETE /channels/:id`, `GET/POST /rooms/:id/messages`, `PATCH /messages/:id`, `GET/PUT /rooms/:id/script`, `GET /rooms/:id/report`.
- Webinar Rooms' channel and message routes take only the id, so PubCommand first checks the channel is in the room's channel list, or the message is in the room's latest 200 messages, and that the room belongs to the current brand.
- Uploads go to PubCommand's file storage (`S3_*`) at `org/<org>/brand/<brand>/rooms/<uuid>.<ext>`, typed by their first bytes, and are served at `<org host>/p/rooms-file/<brandId>/<file>` while the organization has Rooms (Range requests for seeking; SVGs sandboxed). Webinar Rooms gets the https link.
- Pure parsing in `modules/rooms/rooms.ts` (`parseRoomForm`, `parseCtaForm`, `parseChannelForm`, `parseHostPost`, `parseScript` / `formatScript`, `sniffRoomFile`, `fillJoinHours`) with tests; client methods and tests in `apps/web/src/features/rooms/client.ts`.
- New audit actions: `rooms.recording.uploaded`, `rooms.channel.created|updated|deleted`, `rooms.message.hidden|restored|posted`, `rooms.script.replaced`; theme saves list the uploaded files. Chat text and viewer names never go into audit rows. Hiding a message and deleting a channel call `assertAgentMay("delete", "rooms")`.
