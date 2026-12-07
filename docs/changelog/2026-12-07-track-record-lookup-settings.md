---
title: Choose how your support assistant answers trade questions
date: 2026-12-07
summary: Finance brands can now set how far back "recent trades" goes, how many trades one answer lists, and whether the assistant may list best and worst trades. Find it in Support Knowledge → Agents → Track record lookups.
apps: [support]
---

- `support_settings` gains `trades_recent_days` (default 90; 0 requires a ticker, publication or dates),
  `trades_max_results` (default 10, 1 to 50) and `trades_allow_ranking` (default false).
- `modules/support/trades.ts`: `TradeRules`, `tradeRules()` (clamps stored or typed values), `checkTradeQuery(query, now,
  rules)` and `selectTrades` honour them. With ranking on, `lookup_trades` takes `order` (`best` | `worst`, also inferred
  from words like "worst trades") and sorts by the record's return; with it off, ranking words are refused as before.
- `toolsFor` and `renderGuide` write the tool description and the track-record instructions from the settings, so the
  pushed ElevenLabs tool and prompt match. Saving is audited as `support.trade_rules.updated`.
