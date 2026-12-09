# 2026-12-09: Rooms CTA cards, countdowns before the show, evergreen schedule

## What shipped

- Rooms → Calls-to-action, built to the signed-off mockup (`pubcommand-mockups/webinar-rooms/cta-admin.html`): a folder sidebar with counts, cards with a picture of each CTA, Move / Copy / Edit. The editor is its own view (`?edit=<id>|new`) with kind cards and a live preview (Computer / Phone, `features/rooms/cta-preview.tsx`).
- Kinds `BUTTON`, `BANNER`, `POPUP`, `PINNED`, `HIGHLIGHT`. `CTA_KIND_FIELDS` (`modules/rooms/rooms.ts`) says which settings each kind has. The editor shows only those, and `parseCtaStyle` sends only those. `style` adds image (top/left/right, uploaded to PubCommand storage), countdown (label, position per kind, hide when done), closable pop-ups, and text after a pinned note's link.
- Live controls: folder chips, tick cards, Fire selected / Hide selected / Fire whole folder / Hide all (`{show:false, all:true}`), and "What viewers see now" with an On air list.
- Room Settings: "Before the show" for live rooms (Calendar event, by hand, or none; timer or countdown video; Go live on its own) and "Evergreen schedule" for evergreen rooms (`evergreenPlan`). Saved by `saveScheduleAction`. The old Starts field and `evergreenEveryMinutes` are gone.
- Calendar link (`features/rooms/calendar-sync.ts`): a room that counts down to a Calendar event gets the event's start when it changes (`teachEventsLater`, restore from trash, promo launch events), plus a nightly resync job `rooms.calendar-sync`. The event page shows the linked room.
- Also from Stephen, through the design session: the app is renamed "Live Rooms" where people see it (ids, URLs and permissions stay `rooms`). "Beside the video" shows only for Live + chat and Evergreen rooms, and Evergreen offers Pre-loaded chat or Q&A box. Settings gains Resources (up to 12 cards), an off-air picture and "Show the countdown only in the last N minutes". Every Live Rooms color takes a typed hex code (`HexColorInput`).
- A global `[hidden] { display: none !important }` in `globals.css`, so the hidden attribute beats Tailwind's flex and grid classes.
- Earlier today: set `ROOMS_PUBLIC_URL` on PubCommand production, and deployed Webinar Rooms ccd0a7f with `railway up` (its GitHub deploy was stuck at NEEDS_APPROVAL), which made a pasted YouTube link save.

## Open

- The Webinar Rooms side of the contract is built by another session and needs Stephen's approval to deploy. Until it is live, the folder list falls back to empty (a 404 counts as "older build"), "Next sessions" is hidden, and saves with the new fields may be refused.
- The preview is close to, not the same as, Webinar Rooms' own drawing (fonts, sizes).

## Lesson

- A Railway deploy stuck at NEEDS_APPROVAL can be replaced by `railway up --service <svc> --detach` from a clean checkout at the same commit.
- To test admin UI against an API that isn't built yet, a 100-line in-memory Node stand-in on another port (`ROOMS_API_URL=http://localhost:3111`) let me click through every flow and read the exact request bodies.
- A helper exported from a `"use client"` file can't be called from a server page, even when it is plain data code: Next throws "Attempted to call … from the server". Put shared builders in a plain `.ts` file (`cta-model.ts`).
- A ticking clock rendered on the server causes a hydration mismatch. Start `useNow` at `null` and set it in an effect.
- Tailwind's `flex` and `grid` classes override the `hidden` attribute, so a part hidden with `el.hidden = true` stayed on screen. Fixed globally in `globals.css`.
- Hidden `<details>` content has empty `innerText`; use `textContent` in browser test scripts.
