---
title: "Promo page: tighter top, no empty space"
date: 2026-12-01
summary: "The top of a promo's page is now much shorter. The prediction sits in one strip across the page, and the longer explanations open from the ⓘ buttons and Details."
apps: [promo-studio, console]
---

- `features/promo-model/ui/promo-record.tsx`: the headline block and the prediction no longer sit in a two-column grid (the short headline card left a large empty column beside the tall prediction card). Both are now full width, one under the other, and the tabs start right below.
- `PredictionCard` is a compact strip: a header row (title, "Blind · frozen", version and warning badges), then three columns from `md` up: grade and band with the range bar, the three parts (Copy, Product avg, Head-to-head) as big numbers with their explanations in `InfoTip`s, and the result (or when it is due). On phones the columns stack.
- The copy-only note moves into an ⓘ beside the "low confidence · copy only" badge; the grade legend, the parts' full explanations, the copy-only note and the "How this was analyzed" box fold under a "Details" disclosure. Nothing was removed.
