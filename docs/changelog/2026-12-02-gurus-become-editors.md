---
title: "Your publisher's editors now show up in Publication Setup and the Wiki"
date: 2026-12-02
summary: "Every editor of your publisher in Publications now appears as an editor in Publication Setup and the Wiki, on the publications they write. Contributors are not added and are not shown in the Wiki."
apps: [pubsetup, wiki, console]
---

- **Registry → Publication Setup editors** (`apps/web/src/features/ispy/setup-editors.ts`). A registry guru is an editor
  of a publisher when it has an `editor` link (`ispy_guru_publications`) to one of the publisher's live publications, or
  it is the publisher's own guru with no publication links. Contributor-only and ignored gurus are never brought in.
  - `ensureSetupEditorsForRecord(calendarPublicationId, actorId, reason)`: the editor gurus of the record's registry
    publication get an editor in the record's organization and brand, linked to the record (`lead` when it is the only
    editor, else `co-editor`). Only when the publication's publisher is linked to the record's organization.
  - `ensureSetupEditorsForOrganization(organizationId, actorId, reason)`: every editor guru of the organization's linked
    publisher. Gurus that edit no recorded publication get an unlinked editor in the first of: the linked brand of a
    publication they edit, the brand named like the publisher, the organization's first brand. Counts editor gurus,
    gurus without a record and contributor-only gurus skipped.
  - The editor is reused when the brand has one linked to the guru, or exactly one unlinked editor with the guru's name,
    alias or slug (then linked to the guru); otherwise one is made (name, unique slug, active). Archived editors,
    ambiguous namesakes and editors staff unlinked from a record (`pubsetup.editor.unlinked`) are left alone. Nothing is
    removed or re-roled.
  - Writes run in the organization's tenant transaction; audited `pubsetup.editor.created`, `pubsetup.editor.guru_linked`,
    `pubsetup.editor.linked` (organization) and `ispy.publication.setup_editors_added` (platform); Brain notes and brand
    websites refreshed.
- **Where it runs:** Link to publisher (`features/publications/link.ts`; the notice counts editor gurus, editors added,
  links made, gurus with no recorded publication and contributor-only gurus skipped), `ensureSetupRecord` when a record
  is made or linked, console guru edits (Make editor, Manage gurus link and save, Quick add guru / publication editor),
  and nightly in `ispy.sync-publication-setup` (counts `setupEditorGurus`, `setupEditorsCreated`, `setupEditorsMatched`,
  `setupEditorLinks`, `setupEditorGurusSkipped`, `setupContributorGurusSkipped` in its log and audit).
- **Wiki** (`features/wiki/data.ts`): editors linked to a contributor-only registry guru are hidden from the editor list,
  publication teams and editor pages (`contributorEditorIds`).
- The rule that a guru is never created from an editor's name is unchanged (`docs/DATA-MODEL.md`).
