---
title: "Publications: a page for every publisher, brand, publication and guru"
date: 2026-12-01
summary: "Every publisher, brand, publication and guru now has its own page in Publications, with its organization, wiki details, emails and promos, and you can edit it right there. You can link an organization to its publisher, and its publications appear straight away."
apps: [console, ispy, pubsetup]
---

- **Directories and profiles.** Console → Publications has the tabs Publishers · Brands · Publications · Gurus · Unlinked promo fields · Manage. The directories list every feed by default (Health was hidden before) and filter by search (name, alias, code), feed, publisher, type and linked organization, with counts of publications, gurus, emails and promos; phones get cards. Profiles: `/publications/publishers/<id>`, `/publications/brands/<id>`, `/publications/publications/<id>`, `/publications/gurus/<id>`, each with relations, the newest 20 emails (to `/ispy/mail/<id>`) and 20 promos (results tier and prediction band, no money). The old editor moved to `/publications/manage` (guru editing to `/publications/manage/gurus`); `/publications?feed=…` and its save redirects land there.
- **Edits on the profile write to the owner record**: identity to the registry rows (`ispy_*`), Publication Setup details and guru bios through `features/pubsetup/records.ts` (`savePublicationRecord`, `saveEditorRecord`), so the wiki and the registry ↔ Setup sync follow. Audited on the platform and the organization.
- **Link to publisher** on Console → Organizations → an organization: sets `ispy_publishers.linked_organization_id` (one per organization; the previous one is unlinked), provisions every brand and every Publication Setup record into the registry regardless of niche or the iSpy app, moves publications (and their promos' publisher) across, fills missing pub codes. Idempotent; audited as `organization.publisher_linked` / `_unlinked`.
- **Brain notes per record**, keyed `registry:<publisher|brand|publication|guru>:<id>` (folder `Publications/…`), rewritten after every audited registry change to the record or its relations and nightly by the new job `publications.brain-sync`; staff-edited notes are skipped. Profiles link to the note.
- Code: `apps/web/src/features/publications/` (`records.ts`, `edit.ts`, `link.ts`, `brain-notes.ts`).
