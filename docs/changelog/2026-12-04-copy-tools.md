---
title: "New app: Copy tools (Big Ideas and copy platforms)"
date: 2026-12-04
summary: "You can now keep your promo ideas in a private list and turn one into a copy platform, the brief that starts a promo. Sending it emails the team with a Word document and starts the promo project. Research Extractor now sits under Copy tools in the menu."
apps: [copy-tools, research]
---

New module `copy-tools` (`modules/copy-tools`, pages under `apps/web/src/app/sites/org/[slug]/copy-tools/`,
code in `apps/web/src/features/copy-tools/`). Permissions `copy-tools.read`, `copy-tools.write`,
`copy-tools.settings` (Owner and Admin); plan entitlement `copy-tools`. Full description: `modules/copy-tools/README.md`.

- **Sidebar:** Copy & Promos → **Copy tools** with sub-items Big Ideas, Copy platforms and Research Extractor.
  While a person can open Copy tools, Research Extractor has no sidebar entry or dashboard card of its own and its
  pages show the Copy tools tabs (`lib/apps.ts` card field `under`, `research/layout.tsx`). The `research` module,
  its permissions, plan and `/research` routes are unchanged. Migration `20261205100000_copy_tools_app` gives
  Copy tools to everyone who could use Research Extractor (plans, organization switches, app access, role
  grants). No new tables: Copy tools uses `copy_ideas`, `copy_platforms` and `copy_platform_gurus` from
  `20261204150000_promo_projects_copy_tools`.
- **Big Ideas** (`copy_ideas`): title, publication (registry id), body (max 2,000 characters), status New /
  Exploring / Parked; "Platform created" is derived, never stored. Every read filters on the owner: admins, the
  Brain and AI agents never see others' ideas. **Create research project** makes a Research Extractor project
  linked by `research_projects.idea_id`.
- **Copy platforms** (`copy_platforms`): the MTARIX form (Basics, The Big Idea, Fulfillment reports, The Offer,
  Important notes). The copywriter, publication and gurus are stored as ids and checked against the brand.
  Unsent platforms are the author's only; sent ones are visible to the brand.
- **Send** (`features/copy-tools/send.ts`, one transaction, no approval): the first send creates the draft promo
  (`promos.lifecycle = 'draft'`, `source = 'copy_platform'`, `visibility_source = 'draft'`, gurus in `promo_gurus`)
  and its `promo_projects` row (first open stage, copywriter in `promo_project_people`), numbers the platform v1 and
  links the idea's research projects. **New version** copies the sections onto the same project (v2, v3…). The
  "COPY PLATFORM" Word document (`features/copy-tools/docx.ts`) is attached and sent through the organization's
  Resend set-up (`sendOrgEmail` in `features/email/org-email.ts`, which now takes several recipients and attachments), logged as kind
  `copy_platform`; without a Resend key the email is logged, not sent. Draft promos stay out of the Brain and results
  (`docs/DATA-MODEL.md`). The Calendar's Promo projects pages are not built yet.
- **Email settings** (`/copy-tools/settings`): per-brand usual recipients, subject and body with merge fields,
  stored as a `calendar_email_templates` row of kind `copy-platform`, with a built-in default.
- **Roles:** new built-in role template **Copywriter** (`packages/core/src/member-access.ts`): Editor plus
  `copy-tools.write` and `research.write`.
- **Audit:** `copy_idea`, `copy_platform`, `promo_project`, `calendar_email_template`. Tests:
  `modules/copy-tools/copy-tools.test.ts`, registry and access-classification tests, `role-templates.test.ts`,
  `lifecycle.test.ts`.
