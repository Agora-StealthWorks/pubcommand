# 2026-12-09: Live Rooms addresses at boot, own domains through Settings → Domains

## What shipped

- Branch `claude/rooms-live-domains` (follow-up to PR #239, which is merged).
- Boot step `features/rooms/boot-defaults.ts`: every brand without a stored host gets one. Free Market Society is found by name (`brands.name` or `ispy_brands.name` via `linked_brand_id`, "Free Market Society", any case; exactly one match or the whole step is skipped with a warning), and its `ROOMS_PUBLIC_URL` host is saved first. Never overwrites. Rooms down/404: skipped, retried next boot.
- Settings → Domains "Live Rooms" target (one choice per brand, target `/live`, the row's `brand_id`). Middleware forwards `/live*` on any custom host (synchronously, before the lookup) and every path of a Live Rooms domain. `features/rooms/domain-hosts.ts`, called from `features/domains/service.ts` (connect, check, remove, change target), PUTs an Active domain as the brand's host and puts the organization address back when it stops. Never moves a brand on `ROOMS_PUBLIC_URL`'s host.
- Removed the Rooms-Railway own-domain flow (`room-address.ts`, its actions, `ROOMS_RAILWAY_*`). Room address keeps Keep/Use only as a fallback; "Use your own domain" links to Settings → Domains with the brand preselected.
- Reserved room link names: checked only when new or changed; the PATCH leaves `slug` out when unchanged (a production room is called `live`); Rooms' `reserved_slug` maps to its message.

## Still open

- `rooms_brand_domains` (migration 20261214100000, in production) is unused: check production has no rows (or that their hosts are already stored in Webinar Rooms), then drop it in a new migration and remove the `RoomsBrandDomain` model.
- `ROOMS_RAILWAY_*` variables can be removed from the Railway service.
- After deploy: check the boot log for `default room addresses` (saved/failed, or "skipped" if FMS was not found exactly once) and that FMS is stored on watch.freemarketsociety.org.
- `/live*` on every custom domain now goes to Live Rooms, including domains pointed at a website; a website page with the path `/live` is no longer reachable on its custom domain.

## Lesson

- Coordinator plans can change mid-task (here: the original PR was merged as-is and the rework moved to a new branch). Commit early so a branch switch is cheap.
