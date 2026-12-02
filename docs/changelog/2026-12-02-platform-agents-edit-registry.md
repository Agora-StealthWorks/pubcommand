---
title: "Platform AI agents can fix the Publications registry"
date: 2026-12-02
summary: "Staff AI agents with admin changes can now rename publishers, brands, publications and gurus, fix their other names and pub codes, add or edit mailing lists, and link gurus to publications, with a reason for each change."
apps: [ai-agents, ispy, console]
---

New MCP tools for platform agents with **Can make admin changes** (`features/agents/platform-registry-tools.ts`):
`registry_update_publisher`, `registry_update_brand`, `registry_update_publication`, `registry_update_guru`,
`registry_save_list`, `registry_link_guru` and `registry_unlink_guru`. They call the console's own edit code
(`features/publications/edit.ts` `editPublisher` / `editBrand` / `editPublicationIdentity` / `editGuru` /
`setGuruPublicationRole`, and `features/ispy/registry-save.ts` `saveRegistryList`), so renames keep the old name as an
alias, pub codes stay unique per publisher, Publication Setup follows and Brain notes refresh. Each call needs a
`reason` and writes `agents.admin.registry.*` to the platform audit log besides the record's own audit entry. Records
are named by id, found with `ispy_registry`. Delete and merge are unchanged (staff, `registry_merge_publishers`).
