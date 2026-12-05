---
title: "Every publishing schedule is on the Calendar, and Calendar setup moved to Settings"
date: 2026-12-05
summary: "Every publishing schedule now puts its issues, updates and livestreams on the Calendar, with no switch to turn on, and daily letters show every day. The List's week strip shows live events only, issues are planned in the Editorial Calendar (the new name for the Planner) and listed in the new Upcoming editorial tab, and the Calendar's Setup tab moved to Settings → Calendar."
apps: [editorial, pubsetup]
---

**Every schedule is on the Calendar.** The **Add to Calendar** switch is gone from both schedule editors (Settings →
Calendar → Publishing schedules and Publication Setup): every schedule with slots puts them on the Calendar through
the schedule feed (`features/calendar/schedule-feed.ts`). A stored `addToCalendar` in the schedule JSON is ignored and
dropped on the next save; no migration. The `set_publishing_schedule` agent tool still accepts `add_to_calendar` and
ignores it. Saving a schedule always runs the feed; removing a schedule removes its untouched items. The feed also
runs once on boot for every organization (`syncScheduleFeedForAll` from `instrumentation.ts`, fire-and-forget and
logged; idempotent, serialized per publication), besides the daily 04:23 job. The
`pubsetup.publication.schedule_calendar_on/off` audit rows are no longer written.

**Indefinite is a rolling window.** "Plan this far ahead: Indefinite" no longer means "only the next one". It keeps
every slot from today through a window that never ends (`ROLLING_WINDOW`, `horizonEnd` in
`modules/editorial/schedule.ts`): 2 weeks for every day and weekdays, 6 weeks for weekly and every other week,
3 months for monthly, 6 months for custom dates. The daily job tops it up, so one more comes in as each date passes.
The Editorial Calendar shows the same slots (the "one open slot" behaviour and its look-ahead query are gone). The
label reads "Indefinite (keeps going, always 2 weeks ahead)". A weekdays letter such as Trade of the Day now has an
item on every weekday.

**Week strip shows live events.** The List's "Upcoming / Active Events" strip shows events (sales events, promo project
launch events), **Livestream** items and **Promo Launch** items on their mail date, with the publication code chip in
its color, the type label and the **Scheduled** badge, each linking to its page. Issues and updates are left out
(editorial). A day shows up to six, then "+N more" linking to the List for that day; the header counts "N items".

**Issues are planned in the Editorial Calendar.** The **+ Issue** button is gone from the Calendar header and quick
add offers only **Event** and **Promo Launch** (the action refuses the others). `/editorial/issues/new` still works
for deep links (a promo project's **+ Add its launch send**, agents). The **Planner** tab is renamed **Editorial
Calendar** (route `/editorial/planner` unchanged).

**New tab: Upcoming editorial** (`/editorial/upcoming`, `modules/editorial/upcoming.ts`): issues, updates and
livestreams (scheduled or not) from today on, grouped by day, with publication code, type, title, writer and the
Scheduled badge; filters: All brands, brand and Type. The List itself still shows events and every item type with
its filters. Tab order: List · Calendar · Timeline · Upcoming editorial · Editorial Calendar · Promo projects ·
Analytics · What's Working · Tickers.

**Setup moved to Settings → Calendar.** The Calendar's **Setup** tab is gone. Its sections are sub-tabs of
organization Settings → Calendar (`?section=publications|links|options|emails|trash`, next to **Schedules and
stages**), open to the people who can open Settings → Calendar (`canCalendarSettings`) and the Calendar; changes still
need Calendar write access. They work on the brand the person is in. `/editorial/setup?tab=…` redirects to the
matching section (`features/calendar/setup-sections.ts`); the publication logo route stays at
`/editorial/setup/logo/<id>`. Links, messages and docs that pointed to Setup now point there. No audit change.
