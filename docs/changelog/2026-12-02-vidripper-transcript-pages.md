---
title: "VidRipper captures transcript pages, saves the full page as a PDF, and gives you a Word doc"
date: 2026-12-02
summary: "In the PubCommand Extension, click Capture Transcript on a promo page that has its transcript written out: VidRipper saves the copy and analyzes it like a video. Every capture from the extension now saves the whole page, which you can download as a PDF, and every promo has a Word download with the headline on top. Promos from outside Agora can be marked Non-Agora and named instead of given a creative code."
apps: [vidripper, intel]
---

- **HTML transcript pages.** The extension's VidRipper panel has **HTML Transcript Page?** → **Capture Transcript**
  (extension 3.2.0). It sends the page's copy (`main`/`article` text, else the page), the top screenshot, hero text and
  the full page to `POST /api/extension/vidripper/capture` with `kind: "page"`. The capture is an `intel_videos` row
  with `capture_kind = 'page'` and the copy as its transcript (`transcript_source = 'page'`): no download, and the same
  publisher match, headline block, AI read, Promo Analyzer hand-off and Reporting results as a video.
- **Full page.** Every page capture from the extension scrolls and stitches the whole page in the browser (fixed and
  sticky bars hidden after the first screen; JPEG pieces up to 1400 px wide, cut at 60,000 px; lazy images loaded first). Stored in the new
  `intel_page_shots` table (tenant RLS); shown as **Full page** on the capture with **Download PDF** (`/vidripper/<id>/pdf`,
  built with pdf-lib, one Letter-width page per piece).
- **Word download.** **Download .docx** (`/vidripper/<id>/doc`, built with `docx`): the headline block as the original
  VidRipper laid it out (eyebrow 13pt, headline 26pt, subhead 16pt, subhead2 14pt, bold), the promo's details, then the
  transcript or the page's copy.
- **Non-Agora.** A checkbox in the extension, next to the paste field and on the capture page. It clears the creative
  code and the promo is named by its promo name (`intel_videos.non_agora`). Lists show **Non-Agora**.
- Migration `20261202200000_vidripper_transcript_pages`.
