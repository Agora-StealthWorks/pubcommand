# 2026-12-02 — VidRipper: HTML transcript pages, full-page PDF, Word download, Non-Agora

## Shipped
- #136 (https://github.com/Agora-StealthWorks/pubcommand/pull/136): PubCommand Extension 3.2.0 adds "HTML Transcript Page?" →
  **Capture Transcript** (the page's copy stored as the capture's transcript, `capture_kind = 'page'`, no download);
  every extension page capture also sends the whole page (scrolled and stitched in the browser, `intel_page_shots`),
  shown as **Full page** with **Download PDF**; **Download .docx** on every capture (the original VidRipper's headline
  layout); **Non-Agora** (no creative code, named instead; `non_agora`).
- Tested against Stephen's saved Weiss Ratings page (`weissratingsplus.com/RPL/is-2512/...`): 8,879 words of copy, 18
  full-page pieces for a 56,000 px page.

## Open
- Charts on the saved Weiss page never loaded in the test harness (the saved copy's scripts fail offline; the images are
  never requested). The extension now pre-scrolls and asks for every lazy image before capturing; confirm the charts in
  the PDF of the first live capture.
- Pages taller than 60,000 px are cut in the full-page screenshot (the copy is always complete).

## Lesson
- Bootstrap 5 sets `scroll-behavior: smooth`: a full-page capture that reads `scrollY` right after `scrollTo` gets an
  in-between position and stitches screens at the wrong height. Turn smooth scrolling off, scroll with
  `behavior: 'instant'`, and read the position again just before each screenshot.
- Inside a TypeScript template literal, `\/` becomes `/`: generated extension scripts need `\\/` (and `\\'`). Run
  `node --check` on every generated file (the package test parses them).
