# 2026-12-09: Live Rooms at <org>.pubcommand.com/live

## What shipped

- Branch `claude/rooms-live-path` (PR opened for the Master Agent to merge), built to Webinar Rooms e96d0c0 (everything under `/live`, the signed `x-rooms-host`).
- Middleware forwards `/live` and `/live/*` on organization hosts to `ROOMS_API_URL` (`features/rooms/proxy.ts`): signed `x-rooms-host` / `x-rooms-proxy`, `x-forwarded-proto: https`, only the `wr_*` cookies. `experimental.proxyTimeout` 120 s for the SSE stream.
- All Rooms paths under `/live` (`roomsAt` / `roomUrl` in `modules/rooms/rooms.ts`), admin client `/live/api/admin`, bot API `/live/api/bot`, staff SSO `/live/api/staff/sso`.
- Organization address per brand (`features/rooms/org-address.ts`): only by button, on a brand's first room, or on a slug change for brands already on it. No bulk job (FMS stays on watch.freemarketsociety.org until someone chooses).
- Room address page: Your rooms, Keep / Move for brands that have not chosen, Use your own domain, Go back to the PubCommand address, Cancel this domain.
- Staff sign-in accepts existing organizations' PubCommand addresses. Reserved room link names refused.

## Still open

- Webinar Rooms stores each host for one brand (`BrandHost.host @unique`), so only one brand per organization can use the organization address. Needs a Rooms change (allow the same host for brands of one organization) for multi-brand organizations.
- Webinar Rooms' `DEFAULT_PUBLIC_URL` must be unset in production, or brands with no stored host are redirected there by Rooms.
- Free Market Society: someone should press **Keep rooms on watch.freemarketsociety.org** so Rooms also redirects FMS rooms opened on other hosts.
- Not clicked through end to end against a deployed Rooms (SSE, avatar upload, staff SSO through the proxy); checked by reading Next 15.5's proxy code and unit tests.

## Lesson

- Next 15.5 external rewrites from middleware go through `http-proxy` with a 30 s idle `proxyTimeout` (`experimental.proxyTimeout`), stream both ways, take the request body from the middleware's buffered clone (so `middlewareClientMaxBodySize` caps it) and pass `Set-Cookie` unchanged. Request headers are replaced exactly by the middleware's override list, so deleting `cookie` there really removes it.
