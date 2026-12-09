# ChartBuilder (`charts`)

Route: `/charts` on the organization host. Simple, good-looking stock charts for promos, social and
publications (not a trading tool). Pick a ticker, period and timeframe, a Promo or Publication template and
a size; add a headline, text, callouts, arrows, dots and images and drag them into place; download PNG,
JPG, SVG (optionally with embedded subset fonts), vector PDF or AI (Illustrator-compatible PDF).

## Rules
1. **One renderer.** `render.ts` turns `(ChartSpec, bars)` into SVG and is pure. The editor preview,
   saved-chart thumbnails and every export call it. Text is measured from `font-metrics.ts` (generated from
   the bundled font files in `fonts/`), so the browser and the server lay out text identically. The
   server rasterizes the same SVG with resvg using only those fonts.
2. **`spec.ts` is the contract.** `normalizeSpec()` is the only way untrusted JSON becomes a `ChartSpec`
   (clamped numbers, safe colors, escaped text). Templates store a `StyleSpec`; sizes are design units
   scaled to the canvas (`scaleFactor`), so one template works at every social size.
3. **Numbers come from data, never from the AI.** `tokens.ts` resolves `{gain}`, `{gainRounded}` (rounded
   DOWN to 2 significant figures), `{start}`, `{end}`, `{cagr}` (a year or more), `{span}`, `{days}`,
   `{grow:1000}` (what $1,000 at the first close is worth at the last; any amount), `{amount:1000}`,
   `{ticker}`, `{name}` from the closes drawn. A person may type a figure over the headline; the editor keeps showing
   "Data says", the save marks `headline_overridden`, and the Brain note records both.
4. **The server re-fetches the data on save** and stores the exact bars drawn (`charts.bars`), so every
   figure is traceable and downloads are reproducible.
5. **Market data** comes from `@pubcommand/market` (Massive → Tiingo → FRED, A/B ratios, CSV; no Yahoo),
   cached in `market_cache`.
6. Starter templates are seeded **create-only** by slug on first visit; the team owns them afterwards.
   Deletes of charts and projects are soft.

## Chart features
- **Chart types:** area, line, candlesticks, OHLC bars (`chartType`). Candles and OHLC sit in equal slots.
- **Compare lines** (`data.compare`, up to 4, `compare.ts`): each line aligned to the main dates (last close carried
  forward), drawn rebased to 100 or as % change from its own first value, with a legend. Each line's gain comes
  from its own closes (`{gain2}`...`{gain5}`, `{name2}`...); compare bars are stored with the chart (`compare_bars`).
- **Crypto:** `BTC-USD`, `X:BTCUSD` (Tiingo crypto first, Massive `X:` pairs as fallback; intraday is 24/7).
- **Data source:** the footer shows "Source: {source}" unless `hideSource` is on (editor: **Show the data source**,
  API: `hideSource: true`). Then the source phrase and any `{source}` are taken out of both footers (`withoutSource`),
  and the rest of the footer (e.g. a disclaimer) stays. Templates carry the setting.
- **Extended hours:** `data.extended` (off by default) on hourly/5-minute charts adds 4:00-20:00 New York and shades it.
  On daily charts that end today it adds the latest pre-market or after-hours price (Massive 5-minute bars,
  `extendedQuote`) as the last point (`withExtendedPoint`), with a note under the chart. Not for CSV, FRED, ratios or crypto.
- **Performance colors:** `perfColors` = `overall` (whole line by the total move) or `segments` (each step), in
  the theme's up/down colors.
- **Periods:** 1D (the latest New York session; the editor switches to 5-minute bars), 5D, 1M … MAX, or dates.
- **Fonts** (`font-catalog.ts`, all SIL OFL in `fonts/`): Inter, Open Sans, Barlow Condensed, Archivo Black,
  Roboto Condensed, Montserrat, Oswald, Permanent Marker. Every text style has `font`, weight (snapped to the
  family's bundled weights), size, color, capitals, `italic` and `glow`. `**two stars**` set a run bolder;
  arrows and symbols a family lacks are set in Inter. PDF/AI and "SVG + fonts" embed each face used.
- **Theme options** (`spec.ts` `Theme`): background `bgKind` (solid, linear fade, radial glow, diagonal) with
  `background2`, a `pattern` texture (dots, fine grid), a canvas `border`; a title `header` band and centered
  header, a `titleAccent` bar; line `smooth`, `glow`, `dashed`, a left-to-right `gradient` (2-5 stops); area fill
  top/bottom colors and opacities; a plot card with fill, border and corners; grid horizontal / vertical / frame;
  `yAxis` (prefix, suffix, decimals, label count, custom min → max (the series is clipped to the plot), axis line,
  title, growth of $N); `xAxis` (spaced / first and last / hidden dates, format auto / short / long / day numbers,
  density, title, own label style); `paddingSides`. Older charts without these fields render as before (a second
  background color means a top-to-bottom fade).
- **Annotations:** headline (font, align, line spacing, box with corners, padding and shadow, a sub-line that can have
  its own box for a two-tier headline), text, callout (box or plain text; points at a bar with a line and dot or an
  arrow), arrow (curve or straight, filled / open / no head, head size, taper), dot (hollow, center color, halo,
  label style), highlight band (a shaded date range with edge lines), image. Bars are picked as first, last, high,
  low, a date, or `end-N` / `start+N` (bars from that end, so the point follows new data). Headline, callout, dot and
  arrow can follow the move (`perfColor`): the Up color on a gain, Down on a loss, and a losing arrow points down.
- **Compare line labels:** `lineLabels` names each line at its right end; labels dragged in the editor keep their
  spot (`lineLabelPos`).
- **OxfordHub templates** (`oxfordhub-templates.ts`, converted by `oxfordhub.ts`): the old OxfordHub Chart Builder's
  templates as they were live on 2026-12-02. Promo ones go to every organization; org-only ones carry `orgs`
  (`templates.ts` `ORG_TARGETS`: `oxford-group` = organization name or slug "Oxford"; `mta` = organization or a brand
  named Monument Traders Alliance / MTA). `startersFor()` picks an organization's starters; seeding stays create-only.
  Old logos are not carried over. `theme.yAxis.fit = "tight"` is the old app's tight "Fit the data". Their arrows
  keep the old look (`curve: "hockey"`): the bend pulls the curve toward the corner under the tip (flat start, steep
  finish), the head is width × head size, and a filled head covers the shaft's end, exactly as the old app drew them.
  An arrow without `curve` is an even sideways bow (`"arc"`). New arrows from the editor, and Promo · Midnight, use
  the hockey stick; the arrow settings have **Swoop** (Hockey stick / Arc).
- **Template bar** (`template-bar.tsx`): Promo / Publication list the predefined templates (app-wide, then the
  organization's own); Team lists everyone's other templates and Mine your own (Team and Mine show only when they have
  any). ◀ ▶ and previews above the chart. Downloads sit above the chart.
- **Up / Down colors** (`theme.candle`): set in Design (Up color / Down color) and, for convenience, right under every
  "Color by performance" switch (headline, callout, arrow, dot). One pair per chart.
- **Images and logos:** **+ Image**, or drop or paste an image onto the chart. PNG and JPEG are stored as they are; SVG,
  WebP, GIF, AVIF and BMP are turned into a PNG in the browser first (`image-upload.ts`, SVG drawn 2000 px wide, transparency
  kept), so the server and every export only ever handle PNG/JPEG. 5 MB limit. Uploads are logged (`chart.asset.uploaded`).
  **Your team's images and logos** lists the organization's uploads (`listImagesAction`) to add one again without uploading.
- **Editor handles:** a selected overlay gets an outline and a corner handle that scales it (images, headline/text/callout
  sizes, dots); arrows have end handles; the selected item's settings show under the preview.
- **Sizes:** the presets or a custom width × height (200-4000 px).
- **Ticker search:** provider symbol search (Massive + Tiingo) plus built-in index and coin names, cached a day.

## Bot API (`/api/v1/charts` on the org host)
Keys are made and revoked at `/charts/api` (charts.write), one brand each, shown once and stored as SHA-256
(`api-keys.ts`). Scopes: `charts.render`, `charts.bulk`, `charts.templates`, `charts.search`. Every call is
logged in `chart_api_calls` (audit + rolling per-minute rate limit). `bot.ts` turns a short request into a spec.
Files are served at `/api/v1/charts/files/<token>.<png|jpg|svg|pdf|ai>` by a 144-bit token, without a key.
The in-app page `/charts/api` is the reference.

## AI agents
Agents connected in AI Agents MCP make and change charts with their own tools (`apps/web/src/features/agents/chart-tools.ts`),
because the editor saves through a JSON server action the page tools cannot use: `chart_options` (every allowed value,
the templates and projects), `list_charts`, `get_chart` (settings, figures, warnings, editor and file links; `include_spec`
for the full spec), `create_chart` and `update_chart`. They take the bot API's short request (`bot.ts`: `botSpec` for a
new chart, `patchSpec` to change only the fields sent) or a full spec, and save through `saveChart`, so the data is
fetched again, every figure is computed, and the audit log (`chart.created` / `chart.updated`) and Brain note are the same
as a person's. Charts they make have `created_via = "agent"`. Organization agents need `charts.read` or `charts.write`
in the brand (like a person); platform agents name the organization and save only with "Can make admin changes".

## Permissions
`charts.read` (seeded for editors) makes, saves, exports and organizes charts. `charts.write` also deletes
locked starter templates and anyone's projects.

## Templates: app-wide, organization, team
- **App-wide** (`chart_platform_templates`, `platform-templates.ts`): owned by the platform, edited in Console → Admin
  Settings → **ChartBuilder templates** (`/chart-templates`, staff with platform.modules.manage): the same editor (no
  downloads or images: images belong to one organization), New template, reorder (↑ ↓), Remove / Restore. Seeded once,
  create-only by slug, from the shared code starters (the ones without `orgs`). Every organization holds a linked copy in
  `chart_templates` (`platform_template_id`); a console save rewrites every copy in the same transaction (`syncCopies`), so
  the copy is a cache of the owner and is never edited in the organization (Edit and Reset are refused; "Save as new
  template" makes the organization's own version). An organization's admins can **Hide** a copy for themselves (soft delete;
  **Show again** restores it). A removed app-wide template is hidden everywhere; Restore shows it again except where the
  organization had hidden it first. Console actions log `chart.platform_template.*` with `appendPlatformAudit`.
- **Organization predefined** (`locked = true`, no platform link): ChartBuilder admins (charts.write) use **Make predefined**
  / **Make a team template** on the Templates page (`setTemplatePredefinedForm`, audit `chart.template.predefined` /
  `.unpredefined`). Only admins edit or delete them. Code starters aimed at one organization (`orgs`) are of this kind; one
  nobody in the organization edited (no `chart.template.updated`) follows the code's current design.
- **Team** (`locked = false`): saved by anyone with "Save as template".
- `ensureStarterTemplates()` (every template list, at most every 5 minutes per organization per process) makes the copies.
  A starter row seeded before app-wide templates existed becomes the copy, unless the organization edited it: then it is
  kept as the organization's predefined "<name> (team version)" and a fresh copy is made.

Template deletes are soft. The Templates page lists **Deleted templates** with **Restore**
(`restoreTemplateForm`, audit `chart.template.restored`): the same people who may delete a template may restore it.
Starter seeding never recreates a deleted starter, so Restore is how a starter such as Promo · Midnight comes back.
Starters that were edited can be put back with **Reset** on the Templates page (`resetStarterTemplateForm`, admins,
audit `chart.template.reset`): it rewrites the row's name, description, type and look from `STARTER_TEMPLATES`.
Promo · Midnight is built on OxfordHub's Midnight Navy look (radial navy, cyan line, Open Sans, endpoint dates) with
its own yellow gain box, arrow and end dot.

## Pages
- `/charts` editor (`?chart=<id>` reopens, `?template=<id>` starts from a template)
- `/charts/projects`, `/charts/projects/<id>` (ZIP of all charts)
- `/charts/bulk`, `/charts/bulk/<batchId>` (up to 100 rows, 4 at a time, ZIP, save to project)
- `/charts/templates` (Edit, the pencil, opens `/charts?editTemplate=<id>`: the editor in template mode, saving the
  look back with `updateTemplateAction`. Team templates: anyone with ChartBuilder; starters: charts.write.)
- `/charts/c/<id>/export?format=png|jpg|svg|pdf|ai` (`&scale=1-4`, SVG `&fonts=embed`)
- `/charts/api` bot API keys, call log and reference

## Env
`MASSIVE_API_KEY` (optional `MASSIVE_BASE_URL`), `TIINGO_API_KEY`. FRED needs no key. Without keys the
editor says so and works with FRED series and pasted CSV.
