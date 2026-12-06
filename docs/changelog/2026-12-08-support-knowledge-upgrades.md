---
title: Support Knowledge - FAQ import, promos, AI gap answers and agent tone
date: 2026-12-08
summary: Turn support chats or Q&A files into draft FAQs in one step. Add promo copy, let AI draft answers to unanswered questions, set each agent's tone and price wording, and see which answers need a check. The track record lookup now reads the official publication records.
apps: [support]
---

- **FAQ import** (Sources → FAQ import): Word, PDF, Excel, CSV, Markdown, text, a shared Google Doc/Sheet link or
  pasted text. The AI (`support.faq-import`) extracts question/answer pairs from the material only, personal details
  are removed, known questions are skipped, and each new pair is a draft record (source `faq-import`). Matching open
  gaps are linked and marked answered. Runs in the background; result stored on `support_settings.last_faq_import`.
- **Promos** (Sources → Promos): a promo's copy as written becomes a draft record in the new category
  "Promos & presentations" (source `promo`, sourceRef `promo:<id>`). Never the analysis or results.
- **Gaps → Draft it with AI** (`support.gap-draft`): an answer from Support Knowledge and the brand's Brain, saved as
  a draft; the content gate still runs.
- **Agents**: new settings tone, topics it must not discuss and price answer wording (columns `tone`,
  `avoid_topics`, `pricing_script`); a warning on advice-like wording; 30-day lookups / found-an-answer / gaps per agent.
- **Needs a check**: published records unchanged for 180 days are flagged; "mark as checked" resets them.
- **Track record**: `lookup_trades` now reads `track_record_trades` (the official publication records) instead of
  Portfolio Manager portfolios with a public link, and returns the record's own return. Publication matches the pub code.
- Shared upload reader moved to `apps/web/src/lib/file-text.ts` (adds Excel); BrainChat uses it too.
- Migration `20261208120000_support_kb_upgrades` (additive columns only).
