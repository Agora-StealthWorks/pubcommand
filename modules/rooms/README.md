# Rooms

Rooms is the admin for **Webinar Rooms**, the standalone live-room app viewers open at `watch.freemarketsociety.org/r/<link name>`. Webinar Rooms runs the viewer side (video, chat or Q&A box, calls-to-action, sign-in); PubCommand's Rooms app is where staff set rooms up and run the show. It is its own app in every organization (sidebar **Rooms** 🎥 under Media & Audience, dashboard card), at `/rooms`.

## What it does

- **Rooms, per brand.** The list shows the current brand's rooms with status (Live / Offline), mode, who may enter and stream. A brand can have any number of rooms. **New room** takes a title, a link name, a mode and a stream, and creates the room with its own theme in the brand's look and a free sign-up gate.
- **Modes:** Live only, Live + chat, Evergreen and Community. Live only and Live + chat work today in Webinar Rooms; Evergreen and Community show a "being built" panel to viewers.
- **Streams, per brand** (`/rooms/streams`). A stream is one Amazon IVS channel plus its chat rooms (playback URL, ingest server, channel and chat ARNs; the stream key is never stored). A brand can have many; several rooms can share one; a room can only use its own brand's streams. A stream can be tagged with one of the brand's publications. A stream a room still uses cannot be deleted.
- **Room settings** (`/rooms/<id>`): title, link name, subtitle, host, start time (organization time zone), stream, Chat or Q&A box beside the stream, whether viewers can send questions, the offline message, the Evergreen recording, and **who may enter**: Open, Free sign-up (name and email; ticks the brand's free publications the sign-up subscribes them to) or Paid members only (ticks the brand's paid publications that unlock the room; none = any paying member). Members sign in with their website account (Websites → Members); Webinar Rooms stores only their member id. The page also shows attendance: viewers, members, sign-ups, average watch time and offer clicks.
- **Branding** (`/rooms/<id>/theme`): every part of the room's look: logos for dark and light backgrounds, the logo size (height in the room header, 24–160 px, default 56; theme field `logoHeight`), the square icon, ten colors, three Google fonts (display, editorial, body) and the footer disclosure, with a preview. **Reset to the brand's branding** rebuilds it from Settings → Brands → Brand defaults (colors, fonts, logos, footer text), else the organization's main color, else the Webinar Rooms defaults; the logo size goes back to 56 px (brands have no logo-size setting). Rooms open in browsers repaint as soon as it is saved.
- **Calls-to-action** (`/rooms/<id>/ctas`): banners, pinned notes, pop-ups and highlights with a headline, text, button and link, an optional countdown, shown **by hand** or by trigger (minutes into the show, a clock time, or after a viewer watched N minutes).
- **Live controls** (`/rooms/<id>/live`, refreshes every 5 seconds): Go live / Go offline; change mode while people watch (viewers see "Transforming room in 3-2-1" and stay in the room); switch between Chat and the Q&A box (either one, never both); fire or hide each call-to-action (timed ones can be switched off and on); and the **private question queue** (New / Answered, mark answered, archive, back to new). Questions are seen only by staff; a viewer sees only their own.

## Who can use it

- The organization needs the **Rooms** app (plan entitlement `rooms`). When it was added, everyone who had Websites got Rooms at the same level (migration `20261210120000_rooms_app`: plans, switches, per-member access, groups, default apps, and role grants `websites.read` → `rooms.read`, `websites.write` → `rooms.write`, `websites.publish` → `rooms.live`, `websites.settings` → `rooms.manage`).
- `rooms.read`: see rooms, settings, branding, calls-to-action, streams and attendance.
- `rooms.write`: create and edit rooms, their branding, gates and calls-to-action.
- `rooms.live`: run a show (live/offline, mode, chat or Q&A, fire calls-to-action, read and handle private questions).
- `rooms.manage` (admin): add, edit and delete streams.

## Rules

- **One record per real thing.** Rooms and streams live in Webinar Rooms and carry `brandRef` (the PubCommand brand id); streams may carry `publicationRef`; room gates carry publication ids (`accessPublicationIds`, `signupPublicationIds`) from Publication Setup, the same ids Websites entitlements and sign-ups use. No brand or publication names are copied into Webinar Rooms. A theme carries `ownerRef` = the brand id. Logos are PubCommand's public link `<org host>/p/rooms-logo/<brandId>/<dark|light>` (only over https, only while the organization has Rooms), so a new brand logo shows in rooms without re-saving.
- **Brand isolation.** Every page and action loads the record from Webinar Rooms and checks it belongs to the current brand before showing or changing it; streams and publications offered in forms are the current brand's only.
- **Audit.** Every change writes an organization audit row (`rooms.room.created|updated|went_live|went_offline|mode_changed|sidebar_changed`, `rooms.theme.updated|reset_to_brand`, `rooms.stream.created|updated|deleted`, `rooms.cta.created|updated|deleted|fired|hidden`, `rooms.question.answered|archived|new`; target types `room`, `room_theme`, `room_stream`, `room_cta`, `room_question`, with the brand id). Question text and viewer details never go into audit rows. Webinar Rooms keeps its own audit trail with the actor `pubcommand:<user id>`.
- **Themes.** Each room PubCommand creates gets its own theme owned by the brand. A theme with no owner (made in Webinar Rooms' test admin) can be viewed; saving it gives the room its own brand-owned copy, so other brands' rooms never change.
- **Not yet handled.** Folding or merging a brand (Console → Publications) does not move its rooms and streams in Webinar Rooms: their `brandRef` keeps the old id and they disappear from the Rooms app until it is remapped there. Question actions check the question is in the room by listing the room's questions of that status (Webinar Rooms returns up to 500).
- **AI agents.** Deleting a stream or call-to-action and archiving a question call `assertAgentMay("delete", "rooms")`.
- **Not connected.** Without `ROOMS_API_URL` and `ROOMS_API_TOKEN` (`DEPLOY.md`), every Rooms page says so and nothing changes. Webinar Rooms errors (down, wrong key, a taken link name, a stream in use) show as a message on the page.

## Code

- `modules/rooms/manifest.ts`, `access.ts`; pure logic and form parsing in `modules/rooms/rooms.ts` (+ tests).
- `apps/web/src/features/rooms/`: `client.ts` (admin API client: bearer token, `x-actor`, 10 s timeout, error messages), `guard.ts`, `server.ts` (brand checks, theme from branding, publications, time zone), `actions.ts`, `ui.tsx`.
- Pages: `apps/web/src/app/sites/org/[slug]/rooms/*`. Public logo: `apps/web/src/app/sites/public/[slug]/rooms-logo/[brandId]/[slot]/route.ts`.
- The Webinar Rooms app: repo `webinar-rooms` (`README.md`, `docs/PLAN.md`, API shapes in `src/lib/schemas.ts`).
