---
title: Sales shows each creative code's main pub, and ◆ for every analyzed promo
date: 2026-12-10
summary: In Reporting → Sales, the Pub next to a creative code is now the pub that sold the most, not the first one alphabetically. "+N more" still tells you it sold other pubs too. The green ◆ now shows next to every promo analyzed in PubCommand, not only your own organization's; only promos not launched yet are left out.
apps: [reporting, promo-studio]
---

`salesReport` (`apps/web/src/features/reporting/queries.ts`) now sums each row's sales per item code first, then picks the item code with the most revenue (ties: most orders, then code) as the row's Pub. Before, it took the alphabetically first item code, so a creative code that mostly sold XAI could show a smaller pub like TPU. "+N more" still counts the other pubs, and sorting by the Pub column uses the primary pub. Applies in the console and on organization Reporting.

**◆ for every analyzed promo.** `promosForCreativeCodes` (`features/reporting/promo-links.ts`) no longer limits an organization to its own promos. It returns every launched (non-draft, not deleted or merged) promo with the code and an `href` from `promoHref`: the viewer's own promo → `/promo-studio/<id>`; another organization's promo shared with all organizations → `/promo-studio/shared/<id>`; a staff capture → `/promo-studio/market/<id>`; "Platform admins only", "Organization only" for others, or an owner or platform with sharing off → no mark. The viewer's own promo wins when several share a code. Used by Sales, Mailings and Joe's Live Boards.
