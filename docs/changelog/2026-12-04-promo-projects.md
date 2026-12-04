---
title: "Calendar: Promo projects, stages per brand and an All brands view"
date: 2026-12-04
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
  their brand and open through `/editorial/open`, which switches brand first. Only brands the person may read are
  included (`editorial.read` for that brand: brand-scoped roles, brand memberships and exclusions count,
  `features/calendar/brand-scope.ts`); the switch shows only when more than one remains.
- **Calendar writes go to projects only.** Event and issue forms link a **Promo project** (`promo_project_id`); the
  calendar promo create/edit/delete code (and `features/calendar/promos.ts`) is removed. Projects show on the
  calendar through one Sales launch event each, audited (`calendar.event.created` / `.updated`), whose host gurus
  (registry links in `calendar_event_gurus`) are the promo's gurus, else the gurus linked to its publication in the
  registry, and whose publication is the promo's; both kept in step on every save.
- **Editing keeps links**: the edit form and the agents' `calendar_update` always offer the promo's current
  publication and gurus, so changing only a date never drops one the pickers no longer list (`projectLinkOptions`).
- **Calendar sync and subscribe links** read promo launch dates from promo projects
  (`features/calendar/sync/launches.ts`): the promo's title, the registry publication's code, the launch date or the
  targeted date marked "est."; Idea, Complete, Tabled and Cancelled projects and removed projects are left out.
  Switched-over projects keep their old calendar promo's UID, so synced calendars do not get a second copy. Project
  saves, stage moves and removals ask synced calendars to update.
- **Simpler screens**: on phones the board shows one card per project; the **All brands** switch sits in each view's
  filter bar; the project page keeps its **Move to** list and **Move** button; Drafts sits last on the project page until draft copy
  ships, and Settings → Calendar hides "Analyze the newest draft automatically" until then (`PROMO_DRAFTS_ENABLED`).
- **CUB Collector**: new rounds link a promo project (`promo_project_id`); the picker lists the brand's open projects.
- **Brain**: each project whose promo is live has one Brain note (planning facts, never draft copy), refreshed after
  each change: `calendar-promo:<id>` for a switched-over project (the old note, kept), else `promo-project:<id>`.
  While the promo is a draft the note is retired (soft delete); old notes of draft promos are retired once at boot.
- **All brands**: links to another brand's items never prefetch, and `/editorial/open` never switches the brand on a
  prefetch request (`Next-Router-Prefetch`, `Purpose` / `Sec-Purpose: prefetch`).
- **Switch-over** (also run at boot for calendar promos made during the deploy window): the title match is limited to
  the calendar promo's brand; a match in another brand links nothing and is noted; an ambiguous match at the launch
  stage says "Already launched: pick the matching promo".
- **Stage settings** lock the list while saving and answer with plain messages when two saves race. Projects taken
  off the Calendar never block a change: they follow the chosen stage, or go to the first stage.
- **AI agents**: kind `promo` in the calendar tools is now a promo project (`features/agents/calendar-tools.ts`);
  draft copy is never exposed.
- **Console → Promos → Promo projects** (Super Admin and Admin): every organization's projects, read-only, with a
  page per project. **Big Ideas** (Super Admin only) lists every organization's big ideas; each view is audited
  `copy_ideas.viewed` (one row per organization shown, target the organization, counts only).
- **Migration** `20261206100000_calendar_settings_projects`: `promo_project_stages.brand_id` (partial unique indexes
  per list, stage deletes blocked while in use), `calendar_email_templates.brand_id` nullable (organization
  default), `calendar_cub_rounds.promo_project_id`, and `promo_projects_from_calendar(org)`, run for every
  organization (idempotent; `packages/db/src/calendar-projects-switch.test.ts`). The switch-over reuses an existing
  promo (the Promo Analyzer promo it came from, else the one promo with the same title and publication, or brand)
  rather than making a duplicate; with several matches it links none and says so in the project's history. It makes a
  promo live only when it launched (launched, live or complete, the launch stage, or a past launch date in an open
  stage past Idea): cancelled, tabled and idea promos stay drafts. It also gives `editorial.settings` to
  admin roles.
