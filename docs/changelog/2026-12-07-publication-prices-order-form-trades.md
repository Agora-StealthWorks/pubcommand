---
title: Retail prices, order forms and recent trades for support agents
date: 2026-12-07
summary: Each publication now has an Order Form URL and an Other retail price, and Support publishers can mark its retail prices as confirmed. Confirmed prices, terms and the order form go straight to your support assistant. The assistant can now answer "what trades closed recently?" from the track record.
apps: [pubsetup, wiki, support]
---

- `calendar_publications` gains `other_retail_price`, `order_form_url` and `price_status` (`draft` | `confirmed`,
  default `draft`). Publication Setup's Pricing group shows them (`modules/pubsetup/fields.ts`); the console's
  Publications page edits them with the other prices (`SETUP_EDIT_KEYS`); the wiki shows them, with an
  **Order form** link and whether the prices are confirmed. The Brain note includes them.
- Support Knowledge's pricing record (`pricingDraft`, `modules/support/sources.ts`) now carries the annual, unlimited
  and other retail prices, pricing notes (terms, guarantee), price points and the order form, and is published when
  `price_status` is `confirmed` (a draft otherwise). The typical sale price never comes across. Saving a publication
  re-runs the Publication Setup sync for brands that use Support.
- `lookup_trades` with no ticker, publication or dates returns the most recent closed trades (last 90 days, newest
  first, at most 10). Ranking is still refused.
- The prompt pushed to ElevenLabs names only tools actually attached there. If `lookup_trades` was not pushed (no
  agent key stored as a secret, or a push error), the prompt leaves out the track-record section and category, and the
  push result lists the missing tools. ElevenLabs' Architect had flagged an agent whose prompt promised trade
  lookups with no tool attached.
- Only people with Support publish rights can set **Retail prices** to **Confirmed**
  (`resolvePriceStatus`, `features/pubsetup/records.ts`); anyone else's save keeps a confirmation only if no price
  field changed, and otherwise saves as not confirmed with a notice. AI agents (MCP tools) cannot confirm prices.
- The Publication Setup sync now runs the content gate on price records too (a hit keeps it a draft) and publishes a
  confirmed price as confirmed. A price record someone edited or confirmed by hand in Support is locked, so it keeps
  its own text: unlock it to take Publication Setup's prices.
