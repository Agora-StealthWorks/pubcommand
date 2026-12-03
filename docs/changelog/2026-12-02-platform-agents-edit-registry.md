---
title: "Platform AI agents can manage the Publications registry"
date: 2026-12-02
summary: "Staff AI agents with admin changes can now add, rename, move and remove publications, add brands and gurus, link brands, set any publication type, add or edit mailing lists and manage publication types, with a reason for each change."
apps: [ai-agents, ispy, console]
---

New MCP tools for platform agents with **Can make admin changes** (`features/agents/platform-registry-tools.ts`):
create (`registry_create_publication`, `registry_create_brand`, `registry_create_guru`), edit
(`registry_update_publisher`, `registry_update_brand` with `linked_brand_id`, `registry_update_publication` with any
publication `type`, `registry_update_guru`, `registry_save_list`), move (`registry_move_publication`), gurus on
publications (`registry_link_guru`, `registry_unlink_guru`), retire and undo (`registry_retire_publication`,
`registry_restore`), and publication types (`list_publication_types`, `save_publication_type`).

They call the console's own save code: `saveRegistryPublication` / `saveRegistryList` (`features/ispy/registry-save.ts`),
the new shared `saveRegistryBrand` / `saveRegistryGuru` (`features/ispy/registry-records.ts`, now also behind the
console's brand and guru forms), the profile edits in `features/publications/edit.ts`, `bulkRemove` / `undoBulkRemove`
(`features/publications/bulk.ts`) and the publication-type store and re-grading (`features/publication-types/`).
Each call needs a `reason` and writes `agents.admin.registry.*` to the platform audit log besides the record's own
audit entry. Merging is unchanged (staff, `registry_merge_publishers`).
