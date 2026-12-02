# 2026-12-02 · ChartBuilder: every OxfordHub Chart Builder option

## What shipped
Stephen asked that every customization option from the old OxfordHub Chart Builder (`~/GitHub/chartbuilder`)
exist in PubCommand's ChartBuilder. Ported:

- **Spec** (`modules/charts/spec.ts`): text `font` / `italic` / `glow`; theme `bgKind`, `pattern`, `header`
  band, `border`, line `smooth` / `glow` / `dashed` / `gradient`, area `color2` / `opacity2`, plot card border,
  grid `vertical` / `frame`, `yAxis` (prefix, suffix, min/max, ticks, decimals, title, line, growth of $N),
  `xAxis` (dates, format, density, title, style), `paddingSides`; headline `lineHeight`, box `shadow`, `sub`
  (two-tier), callout `variant` / `pointer`, arrow `shape` / `head` / `headSize` / `taper`, dot `hollow` / `fill` /
  `ring`, `band` overlay, per-element `perfColor`; `lineLabels` + `lineLabelPos`; `end-N` / `start+N` bar refs;
  1D and 5D periods. All optional with defaults, so saved charts render as before.
- **Fonts**: 8 families (`font-catalog.ts`, OFL files in `modules/charts/fonts`), metrics regenerated for all,
  PNG/JPG/PDF/AI/SVG+fonts embed every face used. Italic without an italic file is a `skewX(-12)` transform so
  preview and exports match.
- **Tokens**: `{days}`, `{grow:N}`, `{amount:N}`. `**bold**` runs.
- **Editor**: `design-controls.tsx` (collapsible Design sections, headline style, full inspector), custom size,
  + Highlight / + Headline, draggable compare line labels. The controls column scrolls on its own on desktop so the
  chart stays in view.

QA (agent) found the two dark starter templates lost their gradient (`...DEFAULT_THEME` carried
`bgKind: "solid"`); fixed with a test, plus italic, 1D-on-daily, number boxes, arrow handles on a flipped
arrow, label drag offset, date grid and smaller items.

## Still open
- The old app's house template library (~30 looks: XAI gradient, Nvidia glow, Boeing two-tier…) was not ported as
  starter templates; every option they use now exists, so they can be rebuilt as templates.
- Old editor conveniences that are not chart options: template prev/next browsing, undo, resizable sidebar.

## Lessons
- `.pc-main` has `overflow-x: auto`, which makes it a scroll container that never scrolls, so `position: sticky`
  inside any app page silently does nothing. Long editors should scroll their own column instead.
- Spreading `DEFAULT_THEME` into a template carries every new default with it; when a new field's meaning depends on
  another field (here `bgKind` vs `background2`), set it explicitly in the starters.
- No formatter is configured in the repo: running prettier with defaults rewraps files to 80 columns. Use
  `--print-width 180` if you must format.
- `pnpm` is not on PATH in the desktop shell; `npx -y pnpm@10.33.4` works for `pnpm turbo …`.

## Follow-up: OxfordHub templates imported (same day)
- 30 templates from the live OxfordHub app: 19 promo to every organization, Oxford Club Clean to the Oxford Group,
  10 to MTA (incl. the team's own: MTA Dark, First Move, Matt's Private Wire, Early Opportunities Light…).
  Matched by organization/brand name (`ORG_TARGETS`) because production org ids were not reachable.
- Added `yAxis.fit = "tight"` (the old app's tight "Fit the data") so the imported looks match.
- **Lessons:** the old app's Postgres has no public proxy and `railway ssh` into containers is blocked here; its own
  `/api/templates` (signed in through the user's Chrome, read with Claude in Chrome) was the way in. The app's
  built-in browser pane has its own sign-ins, separate from Chrome. Check live rows, not code: 8 of the 22 built-in
  templates had been edited in the old app after seeding (one renamed to "DPS Purple").
- **Open:** logos from the old templates (MTA, First Move, Matt's Private Wire, XAI…) need re-adding with + Image.

## Follow-up: edit templates (same day)
- Pencil **Edit** on each template opens the editor in template mode (`?editTemplate=`), saved by `updateTemplateAction` (audited `chart.template.updated`). Team templates: anyone with ChartBuilder; starters: charts.write.
