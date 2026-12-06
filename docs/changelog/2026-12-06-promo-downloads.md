---
title: Download a promo's original file or its transcript in Word
date: 2026-12-06
summary: Every promo page now has an Original file button to download what was uploaded, and a Transcript (Word) button that gives you the promo's copy as a Word document with its headline on top.
apps: [promo-studio]
---

The promo record header (Promo Analyzer, organization sites and the admin console) now shows up to three downloads:

- **Analysis (Word)**: the existing Word export of the review (was labeled "Download").
- **Original file**: the promo's uploaded `source` file, else the newest draft's `draft_source` file, served by the
  existing `/promo-studio/<id>/files/<fileId>` route. Pasted promos have none, so the button is hidden.
- **Transcript (Word)**: new route `/promo-studio/<id>/transcript` (and the console copy). It builds a .docx with the
  promo title, its Publications registry publisher, publication (pub code · name) and creative code, the headline block
  (eyebrow, headline, subhead, subhead 2), then the copy split into paragraphs. For captured videos and transcript
  pages, the `EYEBROW:` / `HEADLINE:` / `SUBHEAD:` / `SUBHEAD 2:` lines at the top of the copy are the headline; for
  other promos the headline comes from the review. Shown only when the promo has copy (a scanned PDF has none).

The same buttons sit at the top of **More → Copy**. Code: `features/promos/transcript-docx.ts` (tested in
`transcript-docx.test.ts`).
