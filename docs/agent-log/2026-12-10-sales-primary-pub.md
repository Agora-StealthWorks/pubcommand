# 2026-12-10: Sales primary pub and ◆ for every analyzed promo

**Shipped:** https://github.com/Agora-StealthWorks/pubcommand/pull/244
- Sales grouped by creative code shows the primary pub (most revenue), not the alphabetically first item code.
- The ◆ Promo Analyzer mark shows for every launched promo the viewer can open (own → record, other orgs → shared page, staff captures → market page). Drafts never show.

**Open:** Stephen asked that only unlaunched promos be hidden from the Promo Directory and analysis. Today the
directory also hides promos a platform admin set to "Organization only" / "Platform admins only", and promos of an
organization that turned sharing off (Settings → General) or with the platform switch off. Those controls were left in
place pending Stephen's decision on removing them.

**Lesson:** `pnpm` is not on PATH in the desktop app's shell; use `npx -y pnpm@10.33.4` (the repo's packageManager).
