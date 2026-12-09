# 2026-12-09: Live Rooms staff sign-in, chat roles, viewer profiles, room top bar, chat rules, event chats, bots

## Shipped
- #227: an unsaved-changes warning on room Settings and Entry. The blurred pop-up was lost when someone pressed another form's Save. Live only text now says "under the video".
- This PR (PubCommand side of the approved multi-mode room design):
  - chat roles on memberships
  - `GET /api/live-rooms/staff-sign-in` with a signed token that matches Webinar Rooms `src/lib/staff.ts` at 22057f9
  - the Website API member profile and picture calls, plus the account page "Chat profile"
  - Live Rooms screens for top bar, chat rules, event chats, locked channels and bots

## Open
- Staff `photoUrl` is null. `/api/avatar` needs a PubCommand sign-in, so it needs a public or signed staff picture address.
- `saveBrandShared` skips brand rooms whose theme belongs to another brand, and the notice doesn't say so. `brandThemes()` lists every theme on the platform. Rooms' themes list needs an `ownerRef` filter.
- Avatars are stored as uploaded. There is no `sharp`, so nothing is cropped or resized on the server.
- Missing tests: the sign-in route itself (prefetch, 400, 403, CSP), the chat role actions, and the account profile form.

## Lesson
- The first brief described the SSO key as "SHA-256 of …". Webinar Rooms uses the **hex string** of that digest as the HMAC key. Read the verifier in the other repo before signing anything, and keep a test vector that reproduces its exact code.
