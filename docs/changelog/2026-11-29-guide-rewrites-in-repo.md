---
title: Rewritten help guides saved for good
date: 2026-11-29
summary: The 24 help guides GrokBot rewrote are now saved in PubCommand itself, so future updates build on them instead of asking for a review. The Billing guide is gone.
apps: [support, getting-help]
---

- Copied every live Platform Support guide (`support_tutorial_get`) into `docs/tutorials/*.md`, front matter included, and checked each file parses to exactly the live title, summary, text, audience, app and section.
- `planArticleSync()` now treats an edited guide whose repository file matches it (`fileMatchesRow()`) as committed back: it follows the file again and clears the edit mark and any pending "Repo updated, review" (the console guide was waiting). No content changes.
- `support_tutorial_get` also returns `order`.
- `docs/tutorials/billing.md` is deleted (the Billing app is removed); its guide archives on the next sync.
