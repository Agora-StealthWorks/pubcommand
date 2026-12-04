---
title: "Calendar events and issues pick your publications, gurus and lists"
date: 2026-12-05
summary: "On the Calendar, you now pick an event's hosts and publication, and an issue's guru and list, from your own publications and gurus instead of typing names. Older typed names that match a guru were linked for you; the rest wait on a new Setup → Needs linking list."
apps: [editorial]
---

Calendar events and issues link the Publications registry by id (one record per real thing), limited to the
organization's own records (`docs/DATA-MODEL.md` "Calendar events and issues").

- New columns and table (migration `20261206110000_calendar_registry_links`): `calendar_events.publication_id`,
  `calendar_event_gurus` (event host gurus, tenant table tied to its event's organization),
  `calendar_issues.guru_id`, `calendar_issues.list_id`, and `links_reviewed_at` on both. `calendar_events.hosts` and
  `calendar_issues.writer` now hold only people who are not registry gurus.
- Backfill (`calendar_registry_link_records()`): each event host name and issue writer equal to exactly one of the
  organization's gurus (name or alias, case and punctuation ignored) became a link and left the text. Unmatched or
  ambiguous names stayed as typed.
- Forms: event **Hosts** (tick gurus), **Guest hosts** (typed), **Publication**; issue **Guru**, **Writer (if not a
  guru)**, **List** (a list of the issue's publication). Saves accept only the organization's records (or links the
  record already has); a typed name that is a guru is linked on save. Host gurus follow the series scope; new
  occurrences of a repeating event take the latest occurrence's hosts.
- **Setup → Needs linking** (`/editorial/setup?tab=links`): leftover host and writer text, and issues whose
  publication code is none of the brand's publications. Link to a guru or publication, or **Keep as typed**. Audited
  `calendar.event.links_changed`, `calendar.issue.links_changed`, `calendar.<kind>.links_kept`.
- AI calendar tools: events take `publication` and `gurus`, issues `guru` and `list` (ids or names of the
  organization's own records; unknown names refused); `calendar_options` lists them under `registry`.
- Registry merges (guru, publication with twin lists, list) repoint the links, series profiles included; removing a
  publication or guru clears them and Undo restores them; removing a list clears issues' list.
- Names (hosts, writer, publication, list) are read from the records in pages, list rows, Brain notes and analytics.
