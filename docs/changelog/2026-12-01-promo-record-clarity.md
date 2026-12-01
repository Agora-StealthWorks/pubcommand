---
title: "Promo record: clearer copy factors, one grade, honest ranges"
date: 2026-12-01
summary: The promo page now shows first only the copy factors that held in testing, with an ⓘ on each that says what is checked and the evidence. A promo scored on its copy alone shows a likely range and a low-confidence note, and every analysis says which model and AI models made it.
apps: [promo-studio, console]
---

- **Copy factors**: the default view lists only factors whose rule held (rules.ts status held, plus back-end rules on back-end promos): 15 on front-end promos, 20 on back-end. Every other input (about 160) is under a collapsed **Show all inputs (N)**, including offer, guarantee, call to action, testimonials and track record. The win-count guarantee rule (held, back-end) stays in the held list on back-end promos.
- **ⓘ explanations** (`factor-help.ts`): the reader's rubric question or what a trait counts, then the evidence ("Held: +0.33 within the same product", "Counts toward the score; not tested on its own."). No weights or importance numbers; "held" is worded as a pattern, not a promise.
- **No book authors**: the counted traits' author badges are gone; traits have plain labels and generic themes (Readability, Emotion, Persuasion…).
- **One grade in the header**: the old Performance-sheet tier chip ("Middle 35%") no longer sits beside the prediction; it stays under Results → Real-world results.
- **Gaps** compare only with the product's own top third, and are hidden when the product has too few earlier promos (the same rule as copy-only predictions).
- **Copy-only range**: copy-only predictions show "likely Xth–Yth percentile" from out-of-fold evidence (`copy-range.ts`, `tools/promo-model/export_copy_range.py`; method in docs/PROMO-MODEL.md) and a low-confidence note.
- **Actual result** reads like the prediction ("B · 55th percentile", raw rank in the tooltip), with a grade legend and a **Re-run** mark when the first sale came more than 60 days after the mail month. The Promo Directory shows the grade legend too.
- **Provenance box** on the Predicted pull card (Promo Analyzer model from the prediction's version; LLMs per part) and on the Review tab. Agent JSON adds `model_name`, `llms`, `confidence`, `likely_range` and `result.rerun`.
- "Scoring not configured" is now one line, shown only to people who can edit the promo.
