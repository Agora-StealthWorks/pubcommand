---
title: "Promo Model Playground in plain language"
date: 2026-12-01
summary: "The Promo Model Playground now explains its results in plain words. Screening shows High, Medium or Low next to each model, compared with our current reader, and a How to read this box explains what the numbers mean. Info bubbles are no longer cut off."
apps: [console, promo-studio]
---

- **Info bubbles** (`features/promo-model/ui/info-tip.tsx`): the popover is rendered in a portal with `position: fixed`, placed from the ⓘ button's position (`placeTip`: below, or above when there is no room; kept inside the screen) and moved on scroll and resize, so a table's scroll box can no longer clip it. It still opens on hover, focus and tap, closes on Escape or a tap elsewhere, and stays the button's `aria-describedby`. This fixes every page that uses it (Promo Model overview, copy factors, Playground).
- **Plain labels** (`features/promo-model/playground/labels.ts`, pure): reading names (Full / Second / Opening / Judge, with full names in tooltips and the legend), `describeReaders` ("Full, Second: DeepSeek V4 Pro · Opening, Judge: Claude Opus 5.5"), `agreementBand` and `agreementSentence`.
- **Yardstick.** `findYardstick` picks the newest finished screening run whose four readers are all the production reader. It is marked **Current reader (yardstick)**; every other row's agreement is banded against the yardstick's number for the same reading: High within 0.05 (or above), Medium up to 0.20 below, Low beyond. Without a yardstick, fixed lines (0.6 / 0.4) are used and the page says so.
- **Screening table**: columns renamed to Agrees with our current reader, Judge agrees with current, Consistency (2 runs) ("— (screening runs once)") and Seconds per reading; each agreement is a small bar with High / Medium / Low, the number and the share of identical answers. A collapsible **How to read this** box (open on the first visit, `RememberOpen`) sits above it.
- **Full test table and leaderboard**: Predicts sales, Change vs current (grey "within noise" under 0.05 kept), Copy only, Predicts sales by reading, Consistency (2 runs); "beats production" is now "beats current reader".
- Part labels in the run form follow the same names (`PART_LABELS`). Tests: `playground/labels.test.ts`.
