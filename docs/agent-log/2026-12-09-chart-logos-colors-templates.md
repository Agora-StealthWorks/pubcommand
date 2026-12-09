# 2026-12-09: ChartBuilder logos, Up/Down colors, app-wide templates, OxfordHub arrows

## Shipped
- PR (this branch `claude/chart-logos-colors-templates`):
  - **Logos:** + Image takes PNG/JPG/SVG/WebP/GIF (non-PNG/JPEG converted to PNG in the browser, retried smaller to fit 5 MB), drop or paste onto the chart, "Your team's images and logos" picker, upload audit `chart.asset.uploaded`.
  - **Up/Down colors** under every "Color by performance" switch (`PerfColorFields`).
  - **App-wide templates:** `chart_platform_templates` + `chart_templates.platform_template_id`, Console → Admin Settings → ChartBuilder templates (`/chart-templates`, platform.modules.manage), org copies rewritten on save (`syncCopies`). Org admins: Make predefined / Make a team template, Hide / Show again. Editor tabs: Promo / Publication (predefined) / Team / Mine.
  - **Arrows:** `curve: "hockey"` reproduces the old OxfordHub geometry exactly (0.00 px on all 20 imported arrows); Swoop select; new arrows and Promo · Midnight use it. Unedited starters pick up the new look automatically.

## Open
- The user's logo PNG uploaded fine locally (valid PNG with a C2PA `caBX` chunk), so the original failure was most likely an SVG/WebP file greyed out by the old PNG/JPEG-only picker. Not confirmed with the user's real file.
- Imported OxfordHub templates still render at the chart's preset size (2000×1000), not their original 2000×860–1040 / 1100×650, which stretches arrow positions slightly. Size handling, not arrow code.
- Console pages not browser-tested (staff sign-in needs 2FA locally); covered by DB tests for linking/sync/hide.
- New/restored console templates reach other web processes within 5 minutes (per-process recheck cache).

## Lesson
- After a Prisma schema change, restart `next dev`: the running server keeps the old client and 500s ("reading 'findMany'").
- DB tests call `pnpm exec prisma migrate deploy`; with pnpm off PATH, put a shim (`exec npx -y pnpm@10.33.4 "$@"`) first on PATH.
- On localhost, org pages need `?org=<slug>`; relative URLs like `/charts/assets/<id>` 404 locally without it (fine on real org hosts).
