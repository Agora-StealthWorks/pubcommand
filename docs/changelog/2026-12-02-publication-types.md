---
title: "Publication types: one list for every organization, with a new Pro type"
date: 2026-12-02
summary: "PubCommand staff can now add, rename, order and archive publication types in one place, and there is a new Pro type. Pro publications get their own section in the Wiki, and Pro promos are kept apart from front-end and back-end promos."
apps: [console, wiki, promo-studio, pubsetup]
---

- **One list** (`publication_types`, migration `20261202150000_publication_types`): key (fixed), label, "Graded by the
  Promo Model as" (`model_group`: `front_end` | `back_end` | `own` | `none`), position, `archived_at`. Seeded Front-end,
  Back-end and **Pro** (its own group). Platform table with `platform_only` RLS. `ispy_publications.funnel` now has a
  foreign key to `publication_types.key`, replacing the fixed front_end / back_end check; stored values are unchanged.
- **Console → Admin Settings → Publication types** (`/publication-types`, `platform.ispy.manage`, linked from
  Publications): add, rename, set the grading, move up / down, archive (allowed while in use: publications keep their
  type and their forms still offer it), restore. Front-end and Back-end cannot be archived and their grading is fixed.
  Audited as `publication_type.created` / `.updated` / `.reordered` / `.archived` / `.restored` (targetType
  `publication_type`). A new grading re-resolves the promos of the type's publications; a rename re-teaches their
  Brain notes.
- **Pickers and validation**: quick add, the publication profile, Manage and Reporting's missing publications offer the
  live types in order; `saveRegistryPublication` and the profile edit check the value against the list
  (`publication-types/core.ts#parseTypeInput`; a label is accepted and stored as its key). Labels on the Publications
  pages, Pub Size, Brain notes, the promo record, the Promo Directory and agent tools are read from the list.
- **Promo Model**: Pro is its own thing. `resolvePromoType` gives promos of a publication whose type is its own group
  or not graded no bucket (`bucket_source = publication`, ahead of staff overrides and Jev), `bucketOf` never falls
  back to their Analyzer type, scoring stops with "Not graded yet: the Promo Model grades only Front-end and Back-end promos.", and the nightly pull leaves
  their codes out (`run-pull.ts#ungradedCodeKeys`). Front-end and back-end behave exactly as before. The record and the
  Promo Directory show "Pro"; the Directory's Type filter lists every type. See `docs/PROMO-MODEL.md`.
- **Wiki and Publication Setup**: publications are grouped by their registry type too; Pro (and any other type) gets its
  own section, right after the Front-end or Back-end type before it in the list. Publication Setup's Edit page shows the
  type read-only.
- **Review fixes**: the grading choices read "Front-end", "Back-end", "Separate (not graded yet)" and "Never graded";
  each type on the page is one line with its fields under **Edit**, and the page no longer shows the key. Results and
  predictions recorded before a publication became Pro no longer count anywhere (head-to-head groups, product
  averages, the playground, tracking, backtest data, the nightly fill of pull ranks; `promo-model/ungraded.ts`).
  Scoring details refuses a front-end / back-end choice on a Pro promo (`setStaffBucket`) and re-resolves after every
  save. Organization agents set a publication's type from the list (`pro`, "Pro"…) instead of a fixed front_end /
  back_end. A rename re-teaches the Brain notes of the type's publications and their publishers and brands; a save
  without a change re-teaches nothing; deleted publications are skipped. The Promo Directory shows "Not graded" in the
  Tier cell for Pro promos. Type names are shown as written (no lower-casing), pickers say "Not set", and Reporting's
  missing-publications page pre-selects the type whose name matches the sheet's. `publication_types` is covered by
  the platform-only RLS test (`packages/db/src/module-isolation.test.ts`).
