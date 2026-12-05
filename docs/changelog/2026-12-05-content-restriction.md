---
title: "Content restriction and Promo Launch on Calendar items"
date: 2026-12-05
summary: "Calendar items now have a Content restriction next to Type: tick Unlimited, Pro, or both. Admins edit the list in Settings → Calendar. There is also a new type, Promo Launch, for the send that launches a promo."
apps: [editorial]
---

**Content restrictions.** Each brand has an editable list, `calendar_content_restrictions` (Settings → Calendar →
Content restrictions, `#restrictions`; `canCalendarSettings`, per brand like the Calendar's option lists). Every
existing brand is seeded with "Unlimited" and "Pro" by migration `20261206180000_calendar_content_restrictions`; a
brand made later gets them the first time its list is read (`loadRestrictions`, `features/calendar/restrictions.ts`).
Admins add, rename, move up/down, remove (soft delete, `deleted_at`) and bring back entries; adding a removed name
brings that entry back. Audit: `calendar.restriction.created|renamed|reordered|removed|restored` (target
`calendar_content_restriction`).

**On items.** `calendar_issue_restrictions` (issue, restriction, organization; primary key (issue, restriction);
tenant row-level security; same-organization foreign keys to both tables) stores an item's restrictions by id. The
issue form and quick add have a **Content restriction** multi-select (tick boxes, `restrictionIds` +
`restrictionsField`); a removed entry the item has stays shown and ticked. The issue page and the List show the names
as labels, and the List has a content restriction filter (`restr`, by name). Saves go through
`createIssueRecord`/`updateIssueRecord` and log `restrictionIds` / `restrictionsAdded` / `restrictionsRemoved` in
the `calendar.issue.*` audit metadata.

**Promo Launch.** `calendar_issues.issue_type` also allows `promo_launch` (CHECK widened). It is an item type only
(`ITEM_TYPES` in `modules/editorial/categories.ts`), not a schedule category (`ITEM_CATEGORIES` stays Issue, Update,
Livestream), so schedule editors are unchanged and the Planner leaves Promo Launch items out. The promo project page
has **+ Add its launch send** (New issue with the project, launch date and Promo Launch set), and a new issue linked to
a promo project with no type picked is a Promo Launch.

**Agent tools.** `calendar_create` / `calendar_update` take `restrictions` (names or ids; unknown names are refused,
never created) and `issueType` `promo_launch`; `calendar_get` returns `restrictions` as `{ id, name }`,
`calendar_list` returns names and filters by `restriction`, and `calendar_options` lists the live entries and the four
types.
