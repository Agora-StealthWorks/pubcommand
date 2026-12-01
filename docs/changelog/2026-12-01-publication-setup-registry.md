---
title: Publication Setup and Publications share one name and code
date: 2026-12-01
summary: A publication's name and code are now the same in Publication Setup and in the console's Publications list. Change them in either place and the other updates. Editors are matched to their expert in Publications automatically.
apps: [pubsetup, ispy, console]
---

- The registry publication (`ispy_publications`) owns name, pub code and funnel; the linked Publication Setup record
  (`calendar_publications`) keeps `name` and `code` as a cache (the calendar joins on the code), kept identical both
  ways. Code: `apps/web/src/features/ispy/setup-sync.ts`.
- Console → Publications save: the record takes the name and code; its calendar issues are re-pointed when the code
  changes. A code another record of the brand uses is left as it was, with a warning in the save message. A renamed
  registry publication keeps its old name as an alias.
- Publication Setup save (form, agents, import): the registry publication takes the name and code (`normalizePubCode`);
  a code already used under the same registry publisher is left as it was there, with a warning. On create, the
  registry publication takes the record's code if it has none, after provisioning.
- Merges only fill what is missing; they never rename either side.
- The registry funnel fills the record's Tier ("Front-end" / "Back-end") only when the tier is empty. `pub_type` is
  never written (it holds a kind of publication, not a funnel position).
- New column `pubsetup_editors.ispy_guru_id` (migration `20261201150000_pubsetup_editor_guru`, FK to `ispy_gurus`,
  `ON DELETE SET NULL`). Editors are matched by name or alias among the gurus the organization may see, narrowed to its
  publications and publishers; namesakes tied only to other publishers, and ambiguous names, stay unlinked. A linked
  guru gets `ispy_guru_publications` rows for the editor's linked publications. The editor page shows "Registry guru".
- New nightly job `ispy.sync-publication-setup` (03:53 UTC, also Usage → Jobs): fills missing values only, lists name
  differences in its log (never overwrites names), counts code differences and clashes, links editors to gurus.
  Idempotent; platform audit `ispy.publication_setup.reconciled` with the counts.
- Publication and editor Brain notes carry the linked registry id ("Publications registry: publication <id>" /
  "guru <id>", and `registry` in the facts JSON). Same `sourceRef` keys, no new notes.
- Audits: `pubsetup.publication.registry_synced` (organization, `calendar_publication`),
  `ispy.publication.setup_synced` (platform, `ispy_publication`), `pubsetup.editor.guru_linked` (organization,
  `pubsetup_editor`).
- Publication Setup only writes to a registry publication whose publisher is linked to the record's organization
  (warning `not_owner` otherwise). Names are compared on the first 120 characters (a longer registry name is cut for
  Publication Setup and never pushed back). Clearing a registry code keeps it cleared. Archived records are skipped.
- A failed update says so in the save notice and writes `ispy.publication.setup_push_failed` (platform audit); the
  nightly job pushes only those records (failure newer than their last successful sync) to the registry. Warnings are typed (`calendar_code_clash`, `calendar_code_invalid`,
  `registry_code_clash`, `code_mismatch`, `not_owner`, `failed`); those from create, import and the job go to the
  platform audit (`ispy.publication_setup.sync_warning`), merge warnings to the merge notice.
- Records changed by a registry save, a merge or the job get their Brain note and the brand's websites refreshed.
- Editors link only to a guru on the organization's linked registry publications or publishers (never one with no
  publisher by name alone); new guru ↔ publication rows are audited on the platform (`ispy.guru.publications_linked`).
