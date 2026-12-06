# Promos: Promo Directory, Promo Analyzer and Promo Model (`promo-studio`)

Route: `/promo-studio`. Permissions: `promo.read`, `promo.write`. Plan entitlement: `promo-studio`.

## Menu

The app is called **Promos** (manifest `name`, dashboard card). In the organization sidebar it opens to three
sub-items, all `promo.read` (manifest `nav`):

- **Promo Directory** → `/promo-studio`. It shares the app's own href, so it replaces the sidebar's usual "Overview"
  (`sidebarItems`, `features/navigation/org-nav-items.ts`). Promo profiles (`/promo-studio/<id>`,
  `/promo-studio/market/<id>`) highlight it.
- **Promo Analyzer** → `/promo-studio/new` (upload & score). Its tool tabs (`InsightsNav`: **Upload & score**, Copy lab,
  Performance, Lessons, Publishers & gurus, Bulk re-analyze, Training library) highlight it through the nav item's
  `match` prefixes (`ModuleNavItem.match`, longest prefix wins in `activeSubHref`).
- **Promo Model** → `/promo-studio/model` (below).

The console sidebar has the same **Promos** group (`features/navigation/admin-nav.ts`): Promo Directory `/promo-studio`
and Promo Analyzer `/promo-studio/new` (manageBrain), Promo Model `/promo-model` (viewReporting; `/promo-model/*` and
`/promo-studio/model` highlight it).

### Promo Model page (`/promo-studio/model`)

Read-only, `promo.read`, org sites plus the console mirror. A plain-language model card (what it predicts, blind
scoring, +0.62 rank correlation on 158 unseen promos with the caveat, only pre-mail predictions count), the rules
whose status is `held` (`rules.ts`, titles only), and this organization's tracking from
`features/promo-model/org-model.ts` (`loadOrgModel(orgId)`: `loadTrackedPredictions(tx, { orgId })` through
`platformTx`, since `promo_predictions` is platform-only under RLS, always filtered to the organization):
predictions pre-mail vs backtest (first prediction per code), promos with 30-day results, and the average pull rank per
predicted band for judged pre-mail predictions, shown only from 30 (`MIN_MEASURED`), "Not enough yet" below. Never
revenue or orders.

One promo in, one streamed written review out (watched live), then a blind **Promo Model** prediction (version v1.2 for new scoring) of how it will pull (Low / Middle / High), computed in code. Multi-brand: the reader, niche and compliance rules come from the brand profile, and the directory is the brand's Publication Setup.

## The analysis pipeline

1. **Upload** (`features/promos/actions.ts#createPromo`): a .docx, .pdf, .txt or pasted copy, the promo's **publisher and at least one guru** from the Publications registry (required: the form's cascading pickers, `features/promo-model/ui/new-promo-registry.tsx`; a publication fills its publisher and its only editor; the server action refuses without them before saving anything and saves them as set by staff), plus optional: the creative code (asked next to the publication, with Reporting's creative codes for the publication's pub code suggested, `reporting-results.ts#suggestCreativeCodes` via `actions.ts#suggestReportingCodes`; saved as the promo's one `creative` row in `promo_codes`; its first three characters are the product; results and the Mail date come from Reporting by it), front-end or back-end (`promos.bucket`), planned mail month (`promos.mail_month`) and the details (price, promo type, status). The form has no Publisher, Guru(s) or Product text fields: the publisher, publication and gurus are registry links only, and the legacy text columns (`promos.publisher`, `product`, `gurus`) are never written by the upload form, the Details tab (`updatePromoDetails`) or the analysis. The text is extracted (`extractSource`); the original file is kept in `promo_files`. The promo goes to `QUEUED` and the run starts with `after()`, so the request returns at once.
2. **Context** (`features/promos/server.ts#gatherContext`), all sent as a second system block after the cached instructions:
   - the brand and its reader (`brandPromptContext`), never a hardcoded avatar;
   - the brand's publications and editors from Publication Setup;
   - **attribution directive**: `matchDirectory` (prompt.ts) finds editors and publications named in the copy (whole-word names, codes only in brackets) before the call, and the model is told the publisher is the brand. Afterwards `detectedFrom` (stored.ts) uses the code match over the model's guess. The detected publisher, product and gurus are not stored as text: they go to `afterReview` as registry hints (`reviewLinkHints`, ahead of the OFFER publisher and the breakdown's product and expert) and only fill empty registry links (exact name, alias or pub code; the rest goes to Publications → Unlinked promo fields);
   - the matched publication's prompt block and the matched editors' profiles (bio, credentials, track record);
   - up to three related notes from the brand's Brain (never promo reviews, promo notes or the `Promo model` folder);
   - **no real-world results**: since Promo Model v1 the review gets no calibration examples, best performers or results-derived lessons (the firewall, plan §7.2). Its text never feeds the prediction;
   - the **input modality**: PDFs are sent as documents and read visually; Word and pasted copy are words only, and the model is told not to credit or penalise design it cannot see.
3. **One streamed answer** (`streamText` in `@pubcommand/ai`: `claude-opus-5-5`, effort high, server-side fallbacks, cached system prompt, never throws). No JSON schema. The answer is six labelled sections (`SECTION_KEYS`), in order, each between `<<KEY>>` and `<</KEY>>` (`sections.ts`):
   `HEADLINE` (eyebrow, headline, subhead; the 4 U's judged on the headline block only as present / weak / absent; verdict) ·
   `OUTLINE` (sections in order, the first is "The Lead", one-line purpose each) ·
   `SIXTEEN_WORD` (Q1-Q10 and close steps C1-C8 as Strong / Present but weak / Missing with why; testimonials count least; verdict) ·
   `OFFER` (big idea, publisher with the attribution rule, product, what it is, prices, payment options, premiums, guarantee, urgency) ·
   `TEASE` (what the promo teases without naming: a stock, an ingredient, a protocol...; clues, guesses, confidence; or NONE) ·
   `INTEL` (raw JSON of facts the promo states about its expert, product, publication, strategies, topics, beliefs, proof; knowledge, not judgement).
   Rules in every section: ignore placeholders and production marks, tiered pricing is not an unclear offer, judge conversion for this reader, not textbook compliance.
   Analyses saved before Promo Model v1 also have `CUB` (flagged lines) and `SCORECARD` (8 dimensions 1-10). `LEGACY_SECTION_KEYS`; they still split, parse, show and export.
4. **Live view**: while it streams, the server writes the answer so far to `promos.analysis_live` about once a second. The promo page shows `LiveAnalysis` (client), which polls `/promo-studio/<id>/live`, cuts the text into sections with the same `splitSections`, and shows the progress bar, the section being written as it appears, and each finished section formatted in its tab. The run belongs to the server: closing the tab or losing the connection changes nothing, and the page picks it up again on reload.
5. **Save** (`buildStored`, stored.ts): a new `promo_analyses` version with `result = { format: "sections", version: 2, raw, sections, incomplete, truncated, visual, matches, scorecard }`. Sections are parsed on read (`parse.ts`), so parser fixes reach old rows.
   - Refusal → `FAILED` with "The AI declined…", the previous analysis stays.
   - `max_tokens` → the run is saved as an **incomplete** version (finished sections kept, the rest listed). It never replaces a complete review: `currentAnalysis` (stored.ts) picks the newest complete version, so the promo keeps its previous review and score, the page says the latest run stopped early and offers Re-analyze, and History shows the incomplete version with what it finished. With no earlier review, the partial one is shown with no score.
   - No sections at all → `FAILED`.
6. **No review score.** New reviews have no 1-10 score (`promo_analyses.score` and `promos.effectiveness_score` stay empty; old values are kept and shown on old reviews). Reading ease and grade are still computed locally (`readability`). The prediction is the Promo Model's (below).
7. **Brain** (`teachAnalysis`): three notes in the brand's Brain through `teachBrain()` with stable `sourceRef`s: the review (`promo:<id>`, folder "Promo reviews"), the promo's facts from `INTEL` (`promo-intel:<id>`, "Promo facts"), and the promo's own copy (`promo-copy:<id>`, "Promo copy"). They are written after step 8 has filled the registry links, and their Publisher, Editor and Product lines come from those links (`registry-links.ts#loadPromoBrainMeta`: registry names, the publication as "Name (CODE)"), with a **Publications registry** line holding the linked ids in the registry notes' own keys (`registry:publisher:<id>`, `registry:publication:<id>`, `registry:guru:<id>`, as `publications.brain-sync` keys them). The detected (or old typed) text appears only for a kind with no link. The notes are built in `features/promos/analysis-notes.ts`; the same builder re-teaches them without the AI (`features/promos/reteach.ts`) after the promo's links change (Save links, Publications → Unlinked promo fields, Intel's Set publisher, the link job) and weekly (job `promo-model.reteach-notes`, with a dry run): same keys updated in place, unchanged notes not written, notes a person edited or deleted in the Brain kept (`docs/PROMO-MODEL.md`).

8. **Breakdown and prediction** (`features/promo-model/pipeline.ts#afterReview`): the promo breakdown (about, big idea, mechanism, expert, product, price, payment, premiums, guarantee, urgency, the tease and best guess) is parsed from the OFFER, TEASE and INTEL sections (`review-parse.ts`) into `promos.breakdown`, unless staff edited it; then the blind prediction starts in the background (skipped when this copy already has one).

Bulk re-analyze (`bulk-queue.ts` + `insights.ts#runBulkJob`) calls the same `runPromoAnalysis`.

## Real-world results come from Reporting

A promo's real results come from Reporting's sales (`sales_records`) whenever its creative codes have rows there
(`features/promo-model/reporting-results.ts`; codes matched like Reporting: upper case, letters and digits only). The
Results tab shows **Real-world results · From Reporting** (`ui/reporting-results.tsx`): the same-list pull grade and
percentile, first-30-day orders and revenue (the owner organization only), lists, Mail date and re-mailings, first and
last sale. The tier, real-world score, similar-promo pairs, calibration, best performers and lessons
(`features/promos/insights.ts`) use the same source. The **Performance** page's import (an uploaded sheet or the
Google Sheets sync, `promo_performance`) is only the fallback for promos with no Reporting rows; for an organization
whose publications report through Reporting (`orgReportsThroughReporting`) the page says "Not needed: results come from
Reporting". Another organization (the shared profile) sees the Reporting card without orders or revenue.

**Mail date** everywhere (promo header, directory, shared profile, agents, the review prompt): Reporting's earliest
`mail_date` across the promo's codes plus "Mailed again" months; else "Planned mail date" (`promos.mail_month`); else
"Approx. mail date (no Reporting data)" (the testbed month or the old `run_start_date`, edited on the Details tab).

## Training (retired)

**Lessons** (`promo_lessons`, the Lessons page) no longer shape reviews or scores: they are kept as history and reference (and the `promo_lessons` agent tool still reads them). What the model learns from results lives in the Master Brain's "Promo model" folder (the rule notes, `docs/PROMO-MODEL.md`).

The promo page's Training section (under More) no longer asks for your score or a real-world score, and Re-evaluate is gone: results now come from sales automatically (same-list pull from Reporting, `promo_pulls`). Values entered before are shown read-only as history. The Packager's Training library (`PromoTrainingExample`) keeps its examples; an example links its publication to the Publications registry by id (`promo_training_examples.publication_ref_id`), and its name is read from the registry. Approved components and best performers take the promo's linked publication; a publication typed on the Training library page, an OxfordHub import's promo link and a brain-vault order form's pub code are resolved to the registry (exact name, alias or pub code). The old `publication` text is kept only for an example with no link, as the fallback. The Packager ranks examples of the same publication first by id, and by text only when the promo or the example has no link (`modules/promo-studio/training.ts#rankExamples`). A publication merge moves the links to the kept publication.

## Old analyses

Analyses saved before November 2026 are one JSON object (`PromoAnalysisResult` in analysis.ts). They still render with their own tabs and export. Everything downstream reads `analysisDigest(result)` (stored.ts), which gives one shape for both versions: headline, big idea, offer, the 8 scores under the `SUB_SCORES` names (similar-promo matching), strengths and fixes (lesson clustering), cub count, detected publisher, editor, product and price.

## One promo, one row

Each real promo is one row, owned by one organization (`promos.organization_id`, with `ownership` internal / external / affiliate). Promos are no longer copied into the admin console: the console reads the originals, and the Past data job copies only videos and Packager training examples. Duplicates are folded into the surviving promo (`merged_into_id` set, the row soft-deleted, so lists skip it); opening a merged promo's old link `/promo-studio/<id>` redirects to the surviving promo when you can open its organization, else it says "This promo was merged into another promo". The cleanup that folds the old console copies, moves the console's Oxford Club and Monument Traders Alliance promos into The Oxford Group and flags possible duplicates for review is `features/promo-model/dedupe.ts`, run by the platform agent tool `promo_dedupe` (details in `docs/PROMO-MODEL.md`, "One promo, one row").

## Files

| File | What |
| --- | --- |
| `analysis.ts` | Promo types and statuses, the 16-Word questions and close steps, `readability`, `readingEaseLabel`, `promoTypeFromPrice`, `locateCub`, the v1 type. |
| `sections.ts` | Section keys, labels, `splitSections` (full or half-written answers), progress. |
| `prompt.ts` | `ANALYSIS_SYSTEM` (six sections), `analysisContext` (no results), `matchDirectory`, `directiveBlock`. |
| `parse.ts` | Forgiving parsers for every section; broken CUB or INTEL JSON gives null (complete CUB items are salvaged), never an exception. |
| `score.ts` | The old 1-10 scorecard: dimensions, weights, `parseScorecard`, `finalScore` (old analyses only). |
| `stored.ts` | Saved shape, `analysisDigest`, Markdown, Brain notes. |
| `fixtures.ts` | A realistic sample answer, used by tests and the local fake AI. |

Exports: `/promo-studio/<id>/export` (Word; old reviews annotate the copy by CUB flag) and `?format=md` (Markdown).

## Promo Model (prediction)

The official prediction: how well a promo will sell against other promos sent to the same lists (its "same-list pull"), shown as a **Low / Middle / High band** and a percentile within front-end or back-end. It was tested fairly on promos it had never seen: about +0.62 rank correlation with real results, against +0.48 for the product's past average alone. It never sees sales when it predicts.

How a promo is scored (`apps/web/src/features/promo-model/pipeline.ts#scorePromoVersion`):
1. **The copy is a version** (`promo_versions`). The first time, a primary version is made from the upload's text. Scanned PDFs and page images (PNG, JPG, WebP drafts) are transcribed by the AI (`transcribe` reading) into a `vision_transcript` version; the original file stays in `promo_files` (page images are not split out of PDFs yet).
2. **Cleaning** (`model/clean.ts`): front matter, headers, file paths, HTML, URLs, and the promo's codes, file name and title words are removed (also from the product's earlier promos sent to the head-to-head judge, with each one's own codes). The cleaned text's hash (`copy_hash`) keys every reading.
3. **Blind readings**, two runs each, stored once in `promo_readings` (immutable) and reused for the same copy hash, part, rubric version and reader model: the full reading (`RUBRIC.md`, ~50 questions), the second reading (`RUBRIC2.md`, with the launch month and offer type; its stored key also carries the month and offer type) and the opening reading (first ~170 words). Only a **pre-mail** run gets web search on the second reading (timeliness). With no mail month the timeliness answers are left neutral.
4. **Head-to-head**: the AI judge ranks the promo against up to 14 of its product's earlier promos (the 158 training excerpts and this organization's own scored promos of the product, launched before it), twice in shuffled orders. Fewer than 2 earlier promos: no head-to-head.
5. **Code computes the score** (`model/score.ts`, with the production version's artifact): the counted traits (`model/traits.ts` counts 74; v1.2 reads 58 of them, v1 read all), the four copy parts as percentiles against the training promos of the bucket, plus 2 × product average and 2 × product-and-head-to-head. A product with fewer than 3 earlier measured promos gets the copy score only.
6. **Frozen** in `promo_predictions` (a trigger refuses changes, except filling the result later): band, percentile, parts, reading ids, model and rubric versions, and `late` (scored after the creative code's first sale in Reporting: kept out of tracking). Re-scoring adds a row. `promos.current_prediction_id` points at the newest. Audited as `promo_prediction.created`.
7. **Result**: the nightly `promo-model.pull` job measures same-list pull 30 days after the first sale and fills `pull_rank` on predictions that were not late.

**Pre-mail or backtest** (`scoringContext`, stored as `parts.context` on the prediction, with `parts.trigger`): `pre_mail` only when the version or promo has a planned mail month that is this month or later, the code (if any) has no sales and no past Reporting mail month, the run start date is not past, and the promo did not come from iSpy, Intel or an import. Everything else is a `backtest`: it gets no web search, the record shows "backtest, not pre-mail", and tracking leaves it out. Older predictions without a context count as backtests.

When it runs: **Score now** (`trigger: score_now`, the only run that may re-score the same copy), **+ Add new draft** with "Score it" (`draft`), and automatically after a review (`review`) only for a promo with no prediction yet that was created through the upload form (`promos.source = "upload"`) with a planned mail month, on its first review (`shouldAutoScore`). Re-analysis (one or bulk) and iSpy/Intel promos are never scored automatically. At most 2 runs score at once on a server (others wait in memory, `scoringSlots`). Before a prediction is written, a transaction-level advisory lock on promo + copy hash stops a second prediction for the same copy from any model version (unless Score now), so a v1 prediction is never joined by a v1.2 one except by Score now. A scanned promo whose transcription failed is not transcribed again by automatic runs for an hour.

Inputs it needs: **front-end or back-end** (`promos.bucket`, else the promo type), the **creative code** (product = its first three characters), and the **mail month** (Reporting's earliest mail date for the code, else the planned month entered on upload or on a draft).

On the promo record (`features/promo-model/view.ts#loadPromoModelView`, contract in `view-types.ts`): the headline from the review, the breakdown (staff can correct it: `updateBreakdown`, and then reviews no longer overwrite it), the prediction card with its three parts, **copy factors** (every reader answer and counted trait for the version, labelled in `factor-labels.ts`; what testing found about each factor comes from `rules.ts` through `factorRule`; "gaps vs top third" compares with the product's top-third training promos, `model/artifacts/top-third.json`), versions and drafts, and codes.

Actions (`features/promo-model/actions.ts`, need `promo.write`, all audited): **Add new draft** (`addDraft`: upload or paste a draft as a new version with status draft, never a new promo; score now, open it in Copy lab, or just save), **Score now** (`scoreNow`), `updateBreakdown`, `setPromoModelFields` (front-end/back-end, creative code, planned mail month). Scoring runs in the background; a promo is never scored twice at once. Progress is kept in memory on the server that runs it (`scoringState`).

Firewall (plan §7.2): reader and judge requests are built only by `buildBlindRequest` (cleaned copy, launch month, offer type, excerpts). Results files (`model/artifacts/training-corpus.json`, `top-third.json`, `promo_pulls`, sales) are read only by code; `trainingGroupRows()` hands out excerpts without `pullRank`, and tests check no request carries it.

Where it lives:
- `model/clean.ts`: copy cleaning before any reader sees it (front matter, catalog headers, file paths, HTML, image tags, URLs) and `leakTokens()` to catch a promo code, file name or title word left in the text.
- `model/traits.ts`: the counted traits. `model/score.ts`: `scorePromo(input, artifact)`, a pure function.
- `model/artifacts/v1.2.json`: the fitted model production scores new promos with (`PRODUCTION_MODEL_VERSION` in `features/promo-model/artifacts.ts`; no per-promo results). It is v1 refitted the same way without the 16 counted traits that measure how a transcript was typed (`droppedTraits`), and it carries its five-period test in `validation` (final +0.614 against v1's +0.618, within forest-seed noise). `model/artifacts/v1.json` is the first model: predictions made with it keep `v1` and stay frozen. `model/artifacts/v1.1.json` is v1 refitted on the production reader's own answers (the exact API requests `buildBlindRequest` makes, answered by Claude Opus 5.5, two runs averaged), tested and never shipped (`tools/promo-model/reader-compare/RESULTS.md` Part 3). Each loads with `loadModelArtifact(version)`. `scorePromo` reads each part's features by name, so every version is scored by the same code (docs/PROMO-MODEL.md, "Versions"). `model/artifacts/training-corpus.json` holds the 158 training promos' results and excerpts. It is a **results file**: never give it, or any `pullRank`, to a reader or judge; judges may only see the excerpt text.
- `apps/web/src/features/promo-model/`: `readers/` (rubrics, firewall, runs), `pipeline.ts`, `h2h-group.ts`, `review-parse.ts`, `factor-labels.ts`, `view.ts`, `actions.ts`, `pull.ts` / `run-pull.ts` (results), `rules.ts` (what testing found about each factor).
- `tools/promo-model/` (repository root): the offline Python that reproduces the test and fits the artifacts (`reproduce.py`, `export_v1.py`, `export_top_third.py`).

### The Promo Directory (landing page)

`/promo-studio` (org sites; the console mirror re-exports it) is the **Promo Directory**: a table with one row per
promo ("profile"), 50 a page, server-rendered from query params. Data: `features/promo-model/directory.ts`
(`listDirectory`), reading through `collection.ts` (one platform SQL read with explicit filters: organization, brands,
market, the sharing rules; the creative code, registry ids, prediction band, sharing and "has copy" joined in Postgres;
then one pull read and one grouped Reporting mail-date read over the expression index; registry names from the cached
index; counts are the filtered length, no per-row queries), with the pure parts in `directory-core.ts`; view:
`features/promo-model/ui/directory-view.tsx`.
- **Scopes** in the filter bar (`?scope=`): **Promos** (default) = every brand of the organization (a member limited
  to one brand sees only that brand; `membershipBrandId`) AND every promo other organizations share with all
  organizations (visibility "all", while the platform switch is on and the owner has not opted out; `sharing.ts`), in
  one list. Other organizations' rows carry a small eye icon right after the title (where the "only your
  organization" lock goes; tooltip "Another organization's promo: you can view it, not change it") and open
  `/promo-studio/shared/<id>`. **Organization** filter (`org`): all, `ours`, each organization with shared promos, or
  `others`; the **Ours only** button toggles `org=ours`; **Brand** (`brand`) follows the chosen organization. There
  is no separate shared tab any more: `?scope=shared` opens the list with `org=others`. **Market** (`market`) =
  external promos.
- **The console** (`pubcommand-console` workspace; the console mirror re-exports the page) shows the complete
  collection: **All promos** (`all`, also for `ours`) = every live, unmerged promo of every organization and brand,
  the market library included, with **Organization** (`org`) and **Brand** filters and an Organization · Brand column;
  plus **Market**. Every console row (any organization's, any visibility, market promos included) opens the full
  promo record `/promo-studio/<id>` with every control (below, "The console has every control").
- **Copy** filter (`copy=has|missing`): has copy = a promo version or source text. Rows without copy show
  "Copy needed".
- Columns: Promo (title, then **Brand: <brand name>**, then gurus), Publisher, Pub, Creative code, Publication type,
  Mail date, Tier, Predicted. The line under the title is the brand only (no publisher, no organization); in the
  console table, where the Organization · Brand column has it, the brand line is left out. Publisher, Pub (the
  publication's pub code) and gurus come from the **Publications registry** links (`promos.publisher_ref_id`,
  `publication_ref_id`, `promo_gurus`); a promo not linked yet shows its legacy text greyed in italics (product, else
  the creative code's first three letters). **Publication type** is the linked publication's type (Console → Admin
  Settings → Publication types, e.g. "Back-end", "Pro"), else the resolved bucket (staff override → publication
  funnel → promo type → Jev; its source in the tooltip), else "—" (`directory-core.ts#promoTypeLabel`). It is never the
  analyzer's offer format ("Mega-Bundle VSL", `promos.promo_type`): the promo record shows that as a small
  **Format: …** detail next to the type badge (and the shared profile as a Format row). A promo whose publication's
  type is its own group or not graded (**Pro**) shows the type's name, read from the linked publication at display
  time (never stored on the promo). The
  Type filter lists every publication type (Console → Admin Settings → Publication types): Front-end / Back-end
  filter by the bucket, other types (Pro) by the publication's type.
- **Pro and other own-group types**: their promos have no bucket, are not scored ("Not graded yet: the Promo
  Model grades only Front-end and Back-end promos."), get no pull rank, and are never counted as front-end or back-end
  (results and predictions recorded before their publication became Pro included) (`docs/PROMO-MODEL.md`, "Publication
  types and the model's groups"). The promo record shows the type and the reason; its Publication type override is
  read-only (a posted front-end / back-end choice is refused). The Directory's Tier cell shows "Not graded".
- **Mail date**: Reporting's earliest `mail_date` across the promo's creative codes (`sales_records`, computed at read
  time, `reporting-results.ts#loadReportingMailDates`); the directory shows only this first mail date (re-mailings
  are listed on the promo record, not in the table or cards); else the planned mail month (`promos.mail_month`, "planned"), else the testbed mail month
  (`model/artifacts/mail-months.json`) or the old run start date ("approx.", greyed). The sort uses the same date.
- **Tier**: the current same-list pull (`promo_pulls`, `kind = current`, the promo's bucket; Reporting wins over the
  testbed) → `pull_rank`: Top 10% ≥ 0.9, Upper 0.65–0.9, Middle 0.35–0.65, Lower 0.1–0.35, Bottom 10% < 0.1. With no
  result yet (new captures), a muted **Pending** with the tooltip "Tier comes from the first 30 days of sales in
  Reporting" (`directory-core.ts#TIER_PENDING`); a Pro / ungraded type shows "Not graded" instead.
- **Predicted**: the current prediction's band, with "backtest" unless its context is `pre_mail`.
- Below 768px each promo is a tappable card (title with its lock or eye icon, Brand: <brand>, gurus; pub · code ·
  type · mail date; tier (or Pending) and
  predicted badges on the right) instead of the table, and the filter bar is a two-column grid (search, Ours/Market,
  the mail-month range and Apply full width; selects two per row). No sideways scroll at 390px. From 768px: the table.
- Filter bar directly above the table, one row that wraps on narrower desktops: search (`q`: title, publisher, guru, publication,
  code), **Publisher** (`pid`), **Publication** (`pubid`) and **Guru** (`guru`): registry ids, options from the
  registry records on the scope's promos, cascading (a publisher limits publications and gurus, a publication sets its
  publisher and limits gurus to its own, a guru limits the rest; picking one re-submits the bar, and Apply does the
  same without JavaScript); old `publisher` / `pub` text links still filter, `type`, `tier` (or `none`), `band` (or `none`), `from`/`to` (mail months), `sort`
  (`mail_desc` default, `mail_asc`, `title`, `tier`), `page`. Active filters show as removable chips with **Clear filters**.
- A row opens `/promo-studio/<id>` (own promos; a promo of another brand of the organization goes through
  `/promo-studio/<id>/brand`, which switches the brand cookie like the brand switcher, then opens it),
  `/promo-studio/market/<id>` or `/promo-studio/shared/<id>`. **+ Upload promo** (Our promos / All promos only) opens
  the create form at `/promo-studio/new`. Never shows money (revenue, orders, price).
- The layout no longer has a promo-list sidebar: every tab renders full width. The Promo Directory has no tab bar (it
  is its own sidebar item); the tool tab bar (`InsightsNav`) starts with **Upload & score** (`/promo-studio/new`), and a
  promo profile shows "← Promo Directory".

### Publishers & gurus (standard records, read-only)

`/promo-studio/publishers` (tool tab **Publishers & gurus**; the console mirror re-exports it) lists the standard
records: the Publications registry's publishers and gurus the organization may see (`orgRegistry`, so another
organization's hidden publisher never shows; the console sees the whole registry). Gurus are the editors:
contributor-only gurus (support staff) are left out, and publishing groups appear only when a promo links to one.
Each record shows how many of the organization's live promos link to it **by id** (`promos.publisher_ref_id`,
`promo_gurus`; deleted, merged and "Platform admins only" promos left out; a member limited to one brand counts only
that brand; the console counts every organization) and links to the Promo Directory filtered by it
(`/promo-studio?pid=<id>&org=ours` or `?guru=<id>&org=ours`). By default only records with promos are listed;
**Show all** lists the rest. Nothing on the page can be edited: "Names are kept in one place: ask your platform admin to
change them in Publications." Data: `features/promos/standard-records.ts` (`countRegistryLinks`, `standardRecordsView`
pure; `loadStandardRecords`).

The old per-brand page at `/promo-studio/directory` (rename, merge, alias or hide free-text publisher, guru and product
names) is gone and redirects here. Its corrections (`promo_entity_overrides`) are no longer read or written anywhere:
every promo name comes from the registry by id, and a promo's own text shows only when it has no registry link. The
table is kept (not dropped) so no data is destroyed.

### The promo record page

`/promo-studio/<id>` (and the console copy, which re-exports it) is the promo record (`apps/web/src/features/promo-model/ui/`):
- Header: title, product, front-end/back-end with who decided it ("set by staff", "from publication", "from promo type", "Jev guess"), the registry publisher, publication (code) and gurus (legacy text greyed with **Link to Publications** while not linked), codes;
- **Publisher, publication and gurus** card on the Breakdown tab: names from the Publications registry (the only place they are edited; More → Details links here and has no publisher, guru or product fields). Writers press **Change** (`?links=1`) for pickers: a registry search (`rq`), Publisher and Publication selects that cascade (server-side from the query; the selects re-submit on change) and the gurus of the chosen publication or publisher as checkboxes. **Save links** (`linkPromoRegistryAction`, audited `promo.registry_linked`) stores ids only; a publication brings its publisher and its only guru, and the link job leaves the promo alone from then on. A missing record is added by an admin under Publications. **+ Add new draft**, **Score now** (when nothing is scored or the newest version is not), **Analysis (Word)** (the Word export of the review), **Original file** (the promo's uploaded `source` file, else the newest draft's `draft_source` file; `files/<fileId>`) and **Transcript (Word)** (`/promo-studio/<id>/transcript`, any promo with copy: the promo title, its registry publisher, publication and creative code, the headline block, then the copy. A captured video's or page's `EYEBROW:` / `HEADLINE:` / `SUBHEAD:` / `SUBHEAD 2:` lines are taken off the top of the copy and used as the headline; otherwise the review's headline is used; `features/promos/transcript-docx.ts`). The same downloads sit at the top of More → Copy. The console has the same routes. "Scoring not configured" shows once, in the Predicted pull strip, when the AI is not set up.
- The promo's own headline block (eyebrow, headline, subhead), then the full-width **Predicted pull** strip (`PredictionCard`): grade, band, percentile within its bucket, a bar, the three parts as compact numbers (each part's explanation in an ⓘ tip), the Result column; the grade legend, the copy-only note, the parts' explanations and "How this was analyzed" fold under **Details**. The tabs start right below (no side column). Also: "Blind · frozen <date> · model <version>" (v1 for older predictions, v1.2 for new ones), backtest/late/copy-only labels, and the Result (pull rank, landed in band) once measured. While scoring it shows the step and refreshes itself; a failure shows its reason.
- A lifecycle strip of all versions (oldest first); `?version=<id>` views one.
- Six tabs (`?tab=`): `breakdown` (spec list, edit form at `&edit=1`, the copy-factor heat strip and the held rules that moved it), `factors` (`&filter=held|gaps`), `review` (the existing review sections without CUB, `&section=`), `versions` (list + scoring details form), `results`, and `more`: sections Documents (`#files`), Package (`#package`), Copy (`#copy`), Details (`#details`), Training read-only (`#training`) and History (`#history`). Old keys (`?tab=summary`, `headline`…) open Review at that section; old `?tab=files|package|copy|details|training|history` links redirect to `?tab=more#<section>` keeping the other parameters (`legacyTabHref` in `ui/format.ts`).
- Data comes from `loadPromoModelView` through the one adapter file `features/promo-model/ui/data.ts` (contract: `features/promo-model/view-types.ts`). Draft upload, scoring, breakdown edits and scoring details post to the server actions `addDraft`, `scoreNow`, `updateBreakdown`, `setPromoModelFields` through the same file; the form field names are listed there.

### The console has every control

In the admin console, `/promo-studio/<id>` opens **any** organization's live promo (any visibility, "Platform admins
only" and market promos included) with every control the owner has: Score now, Analyze / Re-analyze, + Add new draft,
versions, scoring details (type, creative code, mail month), breakdown edits, publisher / publication / guru links,
Details, Documents, Package, Copy lab, Delete, the Word export and the older review, plus the console-only Visibility
setting and a link to Promo model → Duplicates. The page and the actions (`features/promo-model/actions.ts`,
`features/promos/actions.ts`, `features/packager/actions.ts`, the export, file and live routes) resolve the promo by id
with the platform client and work **in its owning organization and brand** (`features/promos/record-scope.ts#promoScope`).
Only platform staff with `platform.brain.manage` (the permission that opens the console's Promo Analyzer) may; each
action checks it again. Every console write is audited on the owning organization and on the platform with the same
action and target as the organization's own action plus `via: "console"` (`auditPromoWrite`). Scoring uses the normal
pipeline and its limits; predictions stay frozen. The console still sees all of Reporting's money. Organizations are
unchanged. Details: `docs/PROMO-MODEL.md`, "The console has every control".

### Promos shown to other organizations (read-only)

`/promo-studio/shared/<id>` (org sites; the console redirects to the full record; `features/promo-model/shared.ts#loadSharedPromo`): an
**At a glance** box (publisher, publication, guru, creative code, type, mail date, result grade and tier, predicted
grade) and, when the owner shares its copy, the promo record with `writable=false` (Breakdown, Copy factors, Versions;
no review, results, files, drafts or scoring). An organization opens only promos whose visibility is **All organizations** and that the sharing rules allow (platform
switch "Organizations can see other organizations' promos", the owner's **Settings → General → Promo sharing**, not
external, publisher not hidden from it); anything else is a 404. In the console this path (and `/promo-studio/market/<id>`)
redirects to the full promo record. Rules: `docs/PROMO-MODEL.md`, "Who sees a promo".

### Visibility (console, platform admins)

Each promo is **Organization only**, **All organizations** or **Platform admins only** (`features/promo-model/visibility.ts`).
The default is computed at read time (SQL `promo_default_visibility`): a creative code, or a publisher that is not on
PubCommand, means All organizations; a PubCommand organization's publication without a creative code means
Organization only; console-workspace promos follow the same rule (the old "Platform admins only" default for them was
removed on 1 Dec 2026); a hidden or deleted registry link fails closed (Organization only). Platform admins change it with the
**Visibility** dropdown in the promo's own settings (the console record's **More → Details**, for any organization's
promo; not in the directory table; a read-only line in the header links there), which saves at once,
shows "(default)" next to a computed value and offers "Reset to default"; audited `promo.visibility_set` on the
platform and the organization. "Platform admins only" hides a promo from its own organization too (directory, page,
Word export, the Analyzer list, the wiki's promos box, organization agents). Organizations see no new control.

### Promos sent from Intel, VidRipper and iSpy

**Their name** (`promo-model/capture-title.ts#capturePromoTitle`, Stephen, 2 Dec 2026): the creative code when the
capture has one; else a promo name a person gave it (the video's Promo name field; the **Creative code** / **Promo
name** fields on the Intel email page's and iSpy's Send to Promo Analyzer); never the headline or the subject line (a
typed name equal to the headline, ignoring case and spacing, does not count). With neither, no promo is created: the
send returns "Name this promo (or add its creative code) to send it to the Promo Analyzer." (shown on the capture
page), and VidRipper's automatic send waits until someone saves a name or a creative code on the video's page, then
sends it. The iSpy agent tool `ispy_send_to_analyzer` takes `creative_code` / `promo_name` the same way. Older promos
still titled by their headline are renamed to their creative code by the manual job `promo-model.retitle-captures`
(dry run supported; audited `promo.updated` per organization; a promo with no creative code keeps its title).

**Who sees them**: a captured promo (`source` `intel-video:`, `intel-email:` or `ispy-`) is **All organizations** by
default, even for a PubCommand organization's own publication: it already mailed publicly (`docs/PROMO-MODEL.md`, "Who
sees a promo"). A platform admin's choice still wins, and a linked publisher or publication the reader cannot see
keeps it Organization only.


Promos made by **Send to Promo Analyzer** (Intel emails `intel/server.ts#sendToPromoAnalyzer`, VidRipper videos
`intel/video.ts#sendVideoToPromoAnalyzer`, iSpy promos and copies `ispy/analyzer.ts#sendIspyToAnalyzer`) are created
with registry links by id, never with publisher, product or guru text (`promo-model/registry-links.ts#handoffPromoLinkData`,
pure rules in `registry-core.ts#handoffLinks`): the source's iSpy publisher (`ispy_publisher_id`; for an iSpy promo
its advertiser's publisher, for an iSpy copy its first non-affiliate send's publisher and publication), the publication
(for Intel, the live registry publication whose `linked_calendar_publication_id` is the capture's Publication Setup
record, when exactly one), and the extraction's experts only by exact name or alias among that publisher's own gurus
(no publisher, no gurus). A publication under another publisher is left out. Only when the source named no expert does a
publication with one guru (or one editor) bring it; when it named experts and none matched, no guru is linked (never the
publication's default editor in their place) and each unmatched name opens a guru row in Publications → Unlinked promo
fields right after the promo is created (`openHandoffGuruReviews`). `registry_link_source` is `auto`, so the review's
hints still fill what is empty, and an expert the review detects that matches a registry guru replaces the automatic
guru links (links a person set are never touched).
Nothing creates a registry record. **Set publisher** on an Intel email or video moves its promo's links
(`relinkHandoffPromo` → `setPromoLinks`, set by staff, gurus kept) and is audited `promo.updated` on the promo.

### Add publisher and guru

A promo with no registry publisher, or no guru, shows **Add publisher and guru** at the top of its page (writers get a
button that opens the registry pickers on the Breakdown tab). It can still be viewed and edited. In the console it is
flagged **Needs publisher and guru** in the Promo Directory, with the filter **Missing publisher or guru**.

### Copy needed

A promo with no copy (no version, no source text), such as one made by the job `promo-model.results-records`, shows a
yellow **Copy needed: upload or paste the copy** box on its record page with its real result (grade and tier from the
current pull) and **+ Add new draft** (the existing draft dialog; the header's button moves into the box).

### Market promos (read-only)

The Promo Directory's filter bar has **Promos** (own and shared, one list) and **Market**. **Market** (`?scope=market`) lists market promos:
promos with `ownership = external` (captured by PubCommand staff in the console workspace), not deleted and not merged,
from every publisher, searchable and filterable by Front-end / Back-end. Each opens `/promo-studio/market/<id>` (org
sites and the console mirror), the promo record with `writable=false`: no drafts, scoring, edits, review, results or
files, and the line "Market promo · captured by PubCommand staff · read-only". Needs `promo.read`. Money (revenue,
orders, price) is never shown for market promos. Data: `features/promo-model/market.ts`. Promos merged into another
(`merged_into_id`) are left out of every list and count. Details: `docs/PROMO-MODEL.md`.

When a promo has no bucket and its type does not say front-end or back-end, scoring asks Jev to decide from the opening
and close of the copy (`classify.ts`, confidence 0.8 or more) and stores the answer; otherwise it asks you to set it.

### Copy lab

`/promo-studio/copy-lab` (sub-navigation **Copy lab**; the console re-exports it at the same path) ranks 2–5 labelled variants of the copy for one product (leads, headlines or whole drafts) before they are split-tested. Viewing needs `promo.read`; starting a comparison, recording a winner or running one again needs `promo.write`.

- **Input** (`features/promo-model/copy-lab-actions.ts#createComparison`): a name, the product code (3 letters), front-end or back-end, an optional planned mail month, and each variant pasted, uploaded (Word, PDF, text) or as page images/scanned PDF (transcribed by the `transcribe` reading). **Open in Copy lab** on a promo's **+ Add new draft** saves the draft, then opens a new comparison with the promo's current version and the draft (`copyLabNewHref(promoId, versionId)`).
- **Readings** (`copy-lab-run.ts`): each variant is cleaned (`cleanForModel`, the source promo's codes, file name and title removed) and gets the **true lead reading** (part `lead`, first 800–1,000 words, `splitLead`) and the **second reading** (r2), two runs each, saved in `promo_readings` and reused by copy hash. The second reading gets web search only when the planned mail month is this month or later.
- **Judge**: one head-to-head group of all variants plus up to 10 of the product's past promos (training-corpus excerpts and this organization's own scored promos, through `buildH2hGroup`), judged twice with shuffled orders. No pull ranks, codes, labels or titles go in (`copy-lab.test.ts`). Variants are ordered by their average position (`mergeRankings`); when the two runs put a different variant first (or only one answered) the comparison is **Too close to call**.
- **Output**: variants in ranked order, each with a band (the model's copy-only parts: second reading, lead reading through the opening model, counted traits, as percentiles averaged and cut in thirds; the head-to-head position if the model cannot load) and the three held-rule answers that most separate it from the others (`separatingAnswers`, rules from `rules.ts`), plus the answers side by side. The page says: "Within one product this ranking correlates about +0.3 with results. Use it to choose what to split-test first."
- **Stored** in `copy_lab_comparisons`: `variants` (key, label, source, text, copy hash, reading ids, result), `ranking_run1`/`ranking_run2` (variant order, confidence, why; run 1 also holds the settings), `too_close`. **Record split-test winner** stores `split_test_winner` and `recorded_at`; the list shows how often the tool's top pick won.
- **Runs** in the background, one comparison at a time per server process (a queue); the result page shows the step and refreshes itself. A comparison cut off by a restart shows **Run it again**.
- Audit: `copy_lab_comparison.created`, `.winner_recorded`, `.winner_cleared`, `.rerun` (target `copy_lab_comparison`).

## Testing without an API key

`pnpm test` covers the parsers (including malformed and missing sections, and old answers with CUB and SCORECARD), attribution, the firewall on the review's context and the stored shape; `apps/web/src/features/promo-model/*.test.ts` cover the scoring pipeline with the AI mocked; `packages/ai/src/stream.test.ts` covers `streamText` against a local SSE server (stream, refusal, max_tokens, no key). For the browser, run a fake Messages API that streams `SAMPLE_ANSWER` slowly and start the dev server with `AI_PROVIDER=anthropic ANTHROPIC_API_KEY=anything ANTHROPIC_BASE_URL=http://127.0.0.1:<port>`.

## AI agents and BrainChat

Read-only agent tools in `apps/web/src/features/agents/insight-tools.ts` need `promo.read` in the brand:
- `promo_search` (the Directory's rows, `brandDirectoryRows`: predicted band and percentile, real-results tier from the same-list pull, mail month; the retired score only as `legacy_score`);
- `promo_get` (`loadPromoModelView`: breakdown, prediction, same-list results, the held copy factors that moved it, versions, codes; IRIS rows as `iris_results`; the retired review as `legacy_review` only when an old analysis has a scorecard);
- `promo_results` (same-list results best first; `source: "iris"` for `listPerformance`, or `both`);
- `promo_best_performers` (Top 10% and Upper results, then predicted High; old stars only as `legacy_starred`);
- `promo_lessons` (visible lessons, pinned first).

Merged duplicates are left out of every tool, and none returns Reporting sales money.

Tiers are returned as their labels. See `docs/AI-AGENTS.md`.

## Other parts of this module

`packager.ts` (copy package), `training.ts` (the Packager's example library), `lessons.ts` (lesson themes), `performance.ts`, `imports.ts`, `sheets.ts` (results), `similar.ts` (similar-promo outcomes), `queue.ts` (bulk queue), `timely.ts` (timely hooks).
