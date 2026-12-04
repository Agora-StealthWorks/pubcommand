---
title: "Publishing schedules in Settings → Calendar"
date: 2026-12-05
summary: "You can now see and change how often every publication of a brand sends in one place: Settings → Calendar → Publishing schedules. Click Edit on a publication, pick its days, and save."
apps: [editorial, pubsetup]
---

New section **Publishing schedules** on **Settings → Calendar** (`/settings/calendar?brand=<id>#schedules`).

- For the brand picked in **Settings for**, a list of the brand's live publications: code, name, the schedule in
  plain words (`scheduleWords` in `modules/editorial/schedule.ts`: "Weekdays", "Tue & Thu", "Monthly on the 2nd
  Wednesday", "No schedule"), send time, market holiday rule, plan-ahead weeks and usual writer.
- **Edit** / **Set a schedule** opens the existing schedule editor under the row (`?edit=<publication id>`). It saves
  through `savePublicationSchedule`, the same save as Publication Setup (audit
  `pubsetup.publication.schedule_updated`), so the schedule stays on the publication's Publication Setup record.
  No new tables.
- With **Organization default** picked the section asks for a brand: schedules belong to publications.
- Access: the same rule as the rest of the page (Settings management or `editorial.settings`, org-wide), shared as
  `canCalendarSettings` in `features/promo-projects/calendar-access.ts`. A publication of another brand is refused.
- Save messages show on the publication's row (or the section), not at the top of the page.
- **Editorial planner**: for people with that access, a publication's name opens its schedule in this section, and
  the "no schedule yet" note and the note under the table link here. Publication Setup managers without Calendar
  settings (including people limited to one brand) keep links to the publication's schedule in Publication Setup.
- **AI agents**: `set_publishing_schedule` follows the same rule: `pubsetup.manage` in the brand or Calendar settings.
- Small jump links at the top of Settings → Calendar: Promo project stages, Copy platform email, Publishing schedules.
