---
title: "Console: every control on every promo"
date: 2026-12-01
summary: In the admin console you can now open any promo, from any organization, and change anything on it, just like the organization can. Score it, add drafts, fix its details and links, or change who sees it.
apps: [promo-studio, console]
---

- The console Promo Directory links every row (any organization, any visibility, market promos included) straight to
  the full promo record `/promo-studio/<id>`. The read-only `/promo-studio/shared/<id>` and `/promo-studio/market/<id>`
  pages redirect the console there; organizations keep them unchanged.
- New `apps/web/src/features/promos/record-scope.ts`: `promoScope` resolves a promo by id with the platform client and
  returns its owning organization and brand; the record page, its actions (`promo-model/actions.ts`,
  `promos/actions.ts`, `packager/actions.ts`), the export, file and live routes and the Copy lab prefill read and write
  in that organization. Permission: platform staff with `platform.brain.manage` (`CONSOLE_PROMO_PERMISSION`), checked
  again in each action; others get "You do not have permission".
- `auditPromoWrite` logs every console write on the owning organization and the platform with the organization
  action's `action`, `targetType` and `targetId` plus `via: "console"`. Document uploads and removals are now audited
  too (`promo_file.created`, `promo_file.removed`).
- Score now still runs the normal pipeline (one run per promo, the concurrency limit, the main AI key rules) and keeps
  predictions frozen. The console still sees all Reporting money.
- AI usage from console runs on another organization's promo (scoring, analysis, the auto-score after review, packager
  research and writing) is logged on the console workspace with `{ ownerOrganizationId, promoId, via: "console" }` in
  the new `ai_usage_logs.metadata` column (migration `20261201250000_ai_usage_metadata`).
- Deleting another organization's promo, or a market promo, from the console needs a confirmation box that names the owner.
- Tests: `apps/web/src/features/promo-model/console-promo-actions.test.ts`.
