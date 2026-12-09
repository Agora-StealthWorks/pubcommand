---
title: More ways to style Mini-Blog space ads
date: 2026-12-09
summary: Space ads can now have a subheadline, an image on the left with the text wrapping around it, bold, italic and linked words in the text, their own button color, and a thicker border.
apps: [miniblog]
---

New space ad options, on posts and in the ad library (`modules/miniblog/custom-ads.ts`, `features/miniblog/ad-fields.tsx`, `features/miniblog/article.tsx`):

- **Subheadline** (`subhead`): an italic line under the headline, aligned with it.
- **Layout "Image on the left, text wraps around it"** (`layout: "left"`): headline and subheadline across the top, the image floated left with the text flowing beside and under it, the button below. On phones the image goes full width.
- **Text markup** (`adTextParagraphs`, for space ads and stack items): a blank line starts a paragraph, `**bold**`, `*italic*`, and `[words]` link to the ad's own tracked link. Rendered as React elements, never HTML.
- **Button color** (`buttonColor`): the button's own color, with readable text picked automatically. The headline alignment now lines up the button too.
- **Border thickness** (`borderWidth`: 1, 2, 3, 4 or 6 px, snapped to the nearest; default 2).

All new fields are optional JSON keys in the existing `<slot>_ad_custom` and `text_sites.ad_library` columns, so there is no database change. Existing ads look the same, except that words already wrapped in stars or square brackets are now read as formatting. Stars only format when they hug the words, so footnote stars ("312%* in 2024", "*Results not typical") and unpaired markers stay as typed. A Markdown-style `(https://…)` after `[words]` is dropped, because every link in an ad goes to the ad's own tracked link. Link labels and summaries show the text without the markup (`adPlainText`).
