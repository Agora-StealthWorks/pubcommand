---
title: Pre-market and after-hours prices on daily charts
date: 2026-12-07
summary: Daily charts can now end on the latest pre-market or after-hours price. Tick "End on the latest pre-market or after-hours price" in ChartBuilder. It is off unless you turn it on.
apps: [charts]
---

`data.extended` now also applies to daily charts whose range ends today. `market.extendedQuote()` reads Massive 5-minute
bars with extended hours for the last five days and returns the newest one when it falls outside 9:30-16:00 New York
(null in the regular session, for crypto, FRED and ratios, or without Massive). `withExtendedPoint()` appends it after
the last daily bar (same day: +12 h; a newer day: that day) and adds a note naming the session and time. Tokens such as
`{gain}` use that last price. The chart API and the agent chart tool take `extendedHours: true`.
