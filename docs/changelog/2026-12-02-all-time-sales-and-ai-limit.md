---
title: "Promo results show all-time sales; the AI waits out a busy spending limit"
date: 2026-12-02
summary: A promo's real-world results now show all-time orders and revenue next to the first 30 days. When the AI account's spending limit is busy, background jobs wait and try again, and people see a plain message instead of an error code.
apps: [promo-studio]
---

- Real-world results (`features/promo-model/reporting-results.ts`, `ui/reporting-results.tsx`): `money` gains `ordersAll` and `revenueAll`, summed over every sale of the promo's codes with the same rule as the 30-day figures (own publications only for an organization; every sale in the console).
- OpenRouter "in-flight budget" 402 (`reason: in_flight_budget_exhausted`, credit counting running requests): `packages/ai/src/in-flight.ts`. Structured calls in the background lane wait the Retry-After (15 s to 2.5 min) and retry up to 3 times; interactive calls, chat and streams return "The AI account's spending limit is in use by other requests right now. Try again in a couple of minutes (adding credits in OpenRouter raises the limit)."
