---
title: "Live Rooms: stats for any date and time"
date: 2026-12-09
summary: A room's Stats now let you pick a time (Live now, Today, Yesterday, Last 7 or 30 days, All time or your own dates) and show watchers, watch time, peak viewers, a chart over time, clicks per offer and where viewers came from. PubCommand platform admins can also reset a room's stats and undo it.
apps: [rooms]
---

- The room Stats tab (`/rooms/<id>/stats`, `rooms.manage`) reads `GET /api/admin/rooms/<id>/report?from=&to=&bucket=` through the new client method `stats()`. The range is in the URL (`range`, `fromDate`, `fromTime`, `toDate`, `toTime`, `bucket`), so the page stays server-rendered and shareable. Custom dates are read in the organization's time zone (`roomsZone`). Range math lives in `modules/rooms/stats.ts` (`statsRange`, `reportQuery`, `fillTimeline`, `bucketLabel`, `beforeTracking`), with tests.
- New on the page: watchers, total watch hours, stayed 60+ minutes, peak viewers and when, unique clickers per call-to-action, the top 10 sources, and an "Over time" chart (watchers line, joins and clicks bars; `features/rooms/stats-chart.tsx`, plain SVG like the Calendar analytics). A note shows when the range starts before minute-by-minute tracking (`range.trackedSince`).
- Older Webinar Rooms builds: missing fields show "—", the page says ranges need its update, and the chart falls back to joins per hour.
- **Reset stats / Undo reset** for PubCommand platform admins only (super admin or admin staff, ready staff session, not impersonating, not an AI agent: `canResetRoomStats`, `features/rooms/stats-admin.ts`). The button needs the **Sure** tick box; the server actions (`features/rooms/stats-actions.ts`) check again. `POST` / `DELETE /api/admin/rooms/<id>/stats-reset`; nothing is deleted. Platform audit `rooms.stats_reset` / `rooms.stats_reset_undone`, target `room`, metadata `organizationId`, `brandId`, `statsResetAt`.
- Range errors from Webinar Rooms (`invalid_from`, `invalid_to`, `from_after_to`, `invalid_bucket`) now read as plain messages.
