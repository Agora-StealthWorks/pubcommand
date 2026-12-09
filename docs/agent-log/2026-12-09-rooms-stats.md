# 2026-12-09: Live Rooms stats for any range, platform-admin stats reset

## What shipped

- Room Stats tab with presets (Live now = last 3 hours, Today, Yesterday, Last 7 / 30 days, All time) and Custom dates in the organization's time zone, all in the URL. Reads Webinar Rooms `report?from=&to=&bucket=` (built to webinar-rooms `src/lib/stats.ts`).
- Stat cards, an SVG timeline (watchers line, joins and clicks bars), offers table with unique clickers, sources list, and the trackedSince note. Older builds show "—".
- Reset stats / Undo reset for PubCommand platform admins only (`canResetRoomStats` in `modules/rooms/stats.ts`), platform-audited.
- New files kept apart from `actions.ts` / `rooms.ts` so the parallel theme-editor work does not conflict: `modules/rooms/stats.ts`, `features/rooms/stats-{actions,admin,chart}.ts(x)`. `client.ts` edits are additive (`stats`, `resetStats`, `undoStatsReset`, `RoomStatsReport`).

## Open

- Not clicked through against a live Webinar Rooms build with the new report (needs its deploy).
- Day buckets are whole UTC days in Webinar Rooms, so "Each day" bars are UTC days, labelled by UTC date.

## Lesson

- None that cost time.
