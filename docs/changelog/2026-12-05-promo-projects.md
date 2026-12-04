---
title: "Calendar: Promo projects, stages per brand and an All brands view"
date: 2026-12-05
summary: "Every promo now has a promo project on the Calendar: a board grouped by publication type with an Idea backlog, and a page for each promo with its stage, people, dates, copy platforms and history. Admins set the stages and the copy platform email in Settings → Calendar, for the whole organization or one brand. If you work in several brands, you can see them all at once."
apps: [editorial, copy-tools, settings]
---

Step 3 of the Calendar redo. Full description: `modules/editorial/README.md` ("Promo projects").

- **Promo projects board** `/editorial/promos` (replaces the Promos tab): sections by the registry publication's
  type, Other, Planned re-leads, then the Idea backlog; search, publication filter, "Upcoming only", sortable
  columns. Pure rules in `modules/editorial/projects.ts` (unit tested).
- **Project page** `/editorial/promos/<projectId>`: stage moves (`promo_project.stage_changed`, history row), people
  (owner, copywriters, shared), dates, sent copy platform versions, research, calendar items, history; Drafts is a
  placeholder. **New promo project** creates a draft promo and its project (`promo.created`,
  `promo_project.created`). Old `/editorial/promos/<calendar promo id>` links open the project it became.
- **Settings → Calendar** (`/settings/calendar`, new permission `editorial.settings`, admin access; also Settings
  managers): brand picker (Organization default or a brand), promo project stages (add, rename, reorder, color,
  launch / opens copy / closed / auto-analyze, remove with a target stage, "Use its own list", "Use the
  organization's stage list again" with mapping), the copy platform email (moved from `/copy-tools/settings`, which
  now redirects), and a Publishing schedules link to Publication Setup.
- **All brands switch** on the list, calendar, timeline and Promo projects views (cookie `pc_cal_all`); items show
  their brand and open through `/editorial/open`, which switches brand first.
- **Calendar writes go to projects only.** Event and issue forms link a **Promo project** (`promo_project_id`); the
  calendar promo create/edit/delete code is removed. Projects show on the calendar through one Sales launch event
  each.
- **AI agents**: kind `promo` in the calendar tools is now a promo project (`features/agents/calendar-tools.ts`);
  draft copy is never exposed.
- **Console → Promos → Promo projects** (Super Admin and Admin): every organization's projects, read-only, with a
  page per project. **Big Ideas** (Super Admin only) lists every organization's big ideas; each view is audited
  `copy_ideas.viewed` with counts only.
- **Migration** `20261206100000_calendar_settings_projects`: `promo_project_stages.brand_id` (partial unique indexes
  per list, stage deletes blocked while in use), `calendar_email_templates.brand_id` nullable (organization
  default), `calendar_cub_rounds.promo_project_id`, and `promo_projects_from_calendar(org)`, run for every
  organization (idempotent; `packages/db/src/calendar-projects-switch.test.ts`). It also gives `editorial.settings` to
  admin roles.
