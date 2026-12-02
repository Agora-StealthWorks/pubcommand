---
title: iSpy captures use the same publishers, gurus and lists as everything else
date: 2026-12-01
summary: Intel now uses the same publishers, gurus and lists as everything else. Your captured emails and videos link to the gurus and lists in Publications, and nothing is added to a separate Intel list any more.
apps: [intel, vidripper]
---

Enforces AGENTS.md "One record per real thing" for iSpy captures (Intel, `features/intel`, `modules/intel`).

- **Competitors retired.** `intel_competitors` is no longer read or written: the create / edit / delete / assign
  competitor actions, `competitor-fields.tsx`, the competitor sender matching (`matchCompetitor`,
  `matchVideoCompetitor`, `normalizeCompetitorInput`, `rematchEmails`) and the competitor fallbacks in the radar,
  digest, exports and AI prompts are removed. Publishers are only `ispy_publishers`, read by `ispy_publisher_id`.
- **Experts and lists are registry records.** New additive columns `intel_emails.ispy_guru_ids`, `ispy_list_id`,
  `registry_linked_at` and `intel_videos.ispy_guru_ids`, `registry_linked_at` (migration
  `20261201283000_intel_registry_links`). `features/intel/registry-resolve.ts` matches an extracted expert to a
  registry guru (exact name or alias, editors only, narrowed by publisher; `registry-core#resolveGurus`) and the sender's
  name to a registry list (name or synonym, within the publisher; unique otherwise), over the organization's view of
  the registry (`orgRegistry`). Unmatched names are left as extraction text; `linkEntities` no longer creates
  `intel_entities` of kind expert or list (topics still are). Old expert / list entries are not read; their pages
  redirect.
- **Pages.** Registry → Gurus and Lists are read-only lists of the registry records in use with counts; Topics keep
  edit, ignore and merge. Inbox filters (`expert`, `list`) use the ids; the email and video pages show the linked
  gurus and list plus "Not in Publications" for unmatched names. Rebuild links re-links everything.
- **Counts.** The Promo Radar groups by registry publisher and lists each promo's registry gurus, so the weekly digest
  does too. iSpy Trends count only registry gurus (`registryGuruNamesOf`).
- **Names through ids.** `features/intel/names.ts` reads publisher, brand and publication names (and pub code) from
  their records at render time for the inbox, video list, filters, detail pages, CSV exports, transcript download,
  digest, radar and AI prompts; the copied text columns are used only when the id is empty.
- Tests: `features/intel/registry-resolve.test.ts` (pure), `features/intel/registry-links.test.ts` (database).

**Follow-up (brain review).** Competitor experts that are not in Publications are no longer dropped. The Promo Radar
(and so the weekly digest and radar note) lists each promo's registry gurus, then the extracted names that match no
registry guru marked " (not in Publications)" (`registry-resolve.ts#captureExpertNames`). iSpy Trends count those names
too, by normalized text with one spelling per name, marked the same way (`registryGuruNamesOf` with a shared spelling
map). No registry record is created. Tests: `intel/registry-resolve.test.ts`, `intel/registry-links.test.ts`.
