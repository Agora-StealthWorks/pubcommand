---
title: Letter grades for predicted and actual pull
date: 2026-12-01
summary: Every promo's prediction now shows an easy letter grade from A+ to D. Once results are in, the actual result gets a letter grade too, so you can compare them at a glance.
apps: [promo-studio]
---

The Predicted pull card on the promo page shows a letter grade on the left of the band, behind a separator. The
Promo Directory shows grades in the Predicted and Results columns, and the promo tools for AI agents return a `grade`.

Grades are a reading aid only: the Promo Model and the same-list pull are unchanged. The band picks the letter
(high → A, middle → B, low → C or D) and the percentile within front-end or back-end picks the step (A+ 95th+, A 85th+,
A-; B+ 56th+, B 45th+, B-; C+ 22nd+, C 11th+, D). Actual results are graded from the pull rank by thirds.
