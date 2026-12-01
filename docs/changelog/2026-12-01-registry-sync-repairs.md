---
title: Publications and Publication Setup stay in step
date: 2026-12-01
summary: Publications and Publication Setup now stay in step in more cases. Renaming or removing a guru updates its editors, unlinking or archiving an editor updates the guru's links, and restoring a publication brings back its current name and code.
apps: [pubsetup, ispy, console]
---

Fixes from the registry ↔ tenancy audit (`docs/DATA-MODEL.md`):

- **Provisioning** (`features/ispy/provision.ts`): an organization linked to a live registry publisher gets its new and
  imported Publication Setup records into the registry whatever its niche (before: only finance / health brands or the
  Intel app). Applies to `provisionMissedPublications` too.
- **Merges** (`features/ispy/merge.ts`): Manage's `mergePublications` / `mergePublishers` and the agent tool
  `registry_merge_publishers` (dry run and merge) now refuse what the merge popup refuses (different Publication Setup
  records, organizations, PubCommand brands; a linked publisher must be kept), via `mergeRefusal` (exported from
  `features/publications/merge-records.ts` with `loadRows` and `check`). A keeper linked to the same organization as
  the duplicate may now be kept.
- **Brand folds**: after a brand merge or a publisher merge's twin-brand fold, the keeper's publications take its
  PubCommand brand and organization (`linkBrandPublications`).
- **Brand moved to another publisher** (`ensureIspyBrand`): publications left under the old publisher lose the brand.
- **Restore** (`pubsetup/actions.ts setPublicationArchived`): a restored record takes the registry's name and code.
- **Editors → gurus** (`releaseEditorGuruLinks` in `features/ispy/setup-sync.ts`): unlinking an editor, changing its
  role or archiving / restoring it updates the guru's `auto` links (removed, stepped down to contributor, or back up);
  `staff` links are never touched. Audited `ispy.guru.publications_released` and `pubsetup.editor.guru_links_updated`.
- **Guru rename / removal** (`features/publications/edit.ts editGuru`, `bulk.ts`): linked editors take the guru's new
  name (`pubsetup.editor.renamed`); a removed guru's editors are unlinked (`pubsetup.editor.guru_unlinked`), and Undo
  relinks them.
- **Organization purge** (`packages/db/src/lifecycle.ts`): registry `linked_*` columns pointing at the purged
  organization, its brands and its Publication Setup records are cleared in the purge transaction. Bulk publisher
  removal treats a link to a purged organization as no link.

Tests: `apps/web/src/features/ispy/registry-sync-repairs.test.ts`, `packages/db/src/lifecycle.test.ts`.
