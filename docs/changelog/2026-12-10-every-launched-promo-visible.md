---
title: "Promos: every launched promo is visible to every organization"
date: 2026-12-10
summary: Every promo that has launched is now visible to every organization, read-only, with its copy and analysis. Only promos not launched yet stay hidden, and money (orders, revenue) is still shown only to the promo's own organization. The promo sharing settings and the Visibility control are gone.
apps: [promo-studio, settings, reporting]
---

- `features/promo-model/visibility.ts`: `OWNER_VISIBLE`, `MARKET_VISIBLE` and `ownerWhere` now hide nothing; the only promos kept from other organizations are drafts (a promo project's promo before it goes live).
- `features/promo-model/collection.ts` treats every launched promo as visible to all organizations; `shared.ts` always shares the copy, analysis/review and grades. Orders and revenue are still shown only to the owning organization and the console.
- Removed: `sharing.ts`, `sharing-actions.ts`, `visibility-actions.ts`, `ui/visibility-select.tsx`, `ui/visibility-setting.tsx`, the console page `/promo-model/sharing` (Promo Model → Sharing), the organization Settings → General → Promo sharing section, the per-promo Visibility dropdown and the "Visibility: … · Change in settings" line, and the lock icon in the Promo Directory (the eye icon for another organization's promo stays).
- Database: `promo_default_visibility()` and `promos.visibility` (and the stored sharing choices) are kept but no longer applied. No migration.
- Registry publishers marked "hide from other organizations" no longer hide their promos; the publisher name is still hidden from other organizations.
- The Promo Directory description now says it lists every promo of your organization and every launched promo of other organizations.
- Reporting → Sales, Mailings and Joe's Live Boards: the green ◆ shows for every launched promo; your own opens the promo record, another organization's its read-only page (`/promo-studio/shared/<id>`), a staff capture the Market page.
