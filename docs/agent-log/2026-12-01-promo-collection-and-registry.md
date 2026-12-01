# 2026-12-01 (afternoon/evening): promo collection, registry records, Promo Model v1.2, Reporting

## Shipped (Agora-StealthWorks/pubcommand)
- #92 Publications record pages, Link to publisher, Publication Setup ↔ registry sync, letter grades.
- #96 Promo Model v1.2 (16 transcript-formatting traits dropped; five-period +0.614 vs v1 +0.618), Playground, complete promo collection and sharing, guru Editor/Contributor roles.
- #97 Per-promo visibility, required publisher and guru on uploads, Reporting-based mapping, publisher aliases.
- #98 Promo Analyzer results and Mail Date from Reporting (Google Sheet only a fallback), open directory, Playground clarity, Oxford Financial Group alias, Crowdability publisher.
- #100 Console full controls on any promo; directory column fix; placeholder-code fix (NAJ… codes were skipped).
- #102 Bulk scoring job `promo-model.score-unscored`; `registry_merge_publishers` MCP tool.
- #103 Extension: a creative code places the VidRipper capture via Reporting.
- #104 Publications bulk remove + Undo, quick add, contributors don't count; tighter promo page; AI retries on 429; backlog scores one promo at a time.
- #105 Bulk-remove fixes; VidRipper capture body fix (see Lesson).
- Data runs (production, approved by Stephen): copy import 96 promos (all The Oxford Group); results-records 607 promos; auto-map set 119 guru publishers, 31 editors.

## Open
- Bulk scoring run (271 promos, about $0.33 a promo): first batches hit OpenRouter 402/429 (account balance with in-flight reservations; auto top-up now set). When this run finishes, start a new manual run to retry failures.
- Needs mapping: 27 gurus, 77 publications, 156 Reporting products; Money Map (gone) leaves 37 promos unplaced.
- Promo Catalog copy (58 entries) from the MTA knowledge vault not bundled: copying text from stephenpriorhub/brain into this repo was blocked; Stephen can run `export_copy_import.py --vault` himself.
- Suggested task: protect other slow uploads (promo files, Brain zips) from the middleware body race.

## Lessons
- Next 15.5 Node-runtime middleware: a route that awaits before reading its body can get a cut-off body on slow uploads. Read the body first or keep the route out of the matcher (rule added to AGENTS.md).
- Test DBs: the shared local DB picks up migrations from other branches; run checks on a fresh database per release.
- Random test fixtures exposed a real bug: `isCreativeCodeKey` rejected every code starting with NA/TEST/NONE/TBD.
- Text searches over JSON for money leaks are flaky (random ids contain digits); check keys and values structurally.
