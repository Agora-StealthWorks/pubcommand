# 2026-12-04: Calendar redo step 9, the Editorial planner

**Shipped (branch `calendar-editorial-planner`, one PR):** publishing schedules on Publication Setup records, the
Calendar's Planner tab, skipped dates, and a rule-based NYSE holiday calendar in `packages/market`. Plan:
`docs/agent-log/2026-12-04-calendar-copy-tools-plan.md` step 9 and feedback round 2.

- Schedule editor on the Publication Setup record (Settings → Publication Setup → publication → Publishing schedule),
  not in Settings → Calendar: another builder is redoing that page. The settings-publishing-schedule mockup shows a
  table of every publication's schedule under Settings → Calendar; that overview can link to these record pages.
- `frequency` is no longer edited anywhere; it is the schedule's plain word (rewritten on save), so websites and the
  Brain conflict checker keep working. Unambiguous old text was migrated; "Daily", "Weekly", "Monthly" were left as
  text (they do not say which days).
- Planner shows the current brand only (no brand/all-brands switch existed on the Calendar when this was built).

**Open**
- When the Calendar gets its brand / all-brands switch, the Planner should honour it (`loadPlanner` takes one brand).
- Issues still link a publication by code (`publication_code`); the registry-pickers step may move them to an id, and
  then `buildPlanner` should match on it.
- Extra sends on a schedule (the mockup's "+ Tue recap 3:30 p.m.") are not modelled: plan them with "+ Another issue",
  or add an `extras` list to the schedule later.

**Lesson:** exporting a constant from a `"use client"` file and using it in a server page gives a client reference,
not the value (`.find` fails at run time, typecheck passes). Keep shared constants in a plain module.
