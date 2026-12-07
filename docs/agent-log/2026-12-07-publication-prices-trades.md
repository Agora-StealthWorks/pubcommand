# 2026-12-07: Publication prices, order forms and recent trades for support agents

**Asked:** MTA's ElevenLabs agent ("Eric") offered closed-trade lookups, then refused without a ticker and could not
pull recent trades. ElevenLabs' Architect said the prompt names `lookup_trades` but no such tool is attached. Also: add
Retail Prices and an Order Form URL to the publication wiki, bring MTA's over from MERLIN, keep them editable and
readable by the support knowledge tool.

**Shipped (branch `claude/pub-pricing-order-form-trades`):**
- `calendar_publications`: `other_retail_price`, `order_form_url`, `price_status` (`draft` | `confirmed`). Edited in
  Publication Setup and the console Publications page, shown on the wiki (Order form link, confirmed or not).
- Support pricing record: retail prices, terms, offers, order form; published only when confirmed; never the sale
  price. Saving a publication re-syncs Support for brands with Publication Setup sync on (the hourly job still runs).
- `lookup_trades` with no filter returns recent closes (90 days, max 10).
- ElevenLabs push renders the prompt with only the tools actually attached, and warns which are missing.
- MTA prices copied from MERLIN (15 publications MERLIN had published; drafts FRSTMOVE, SAT, UNBOUNDF left out).

**Open:**
- Eric is not in the ElevenLabs workspace this session's connector reaches (only "Howard" is), so the live agent and
  conversation could not be inspected. After deploy, someone with Support access must open Support → Agents → Eric's
  agent and **Push to ElevenLabs**, pasting the agent key once if the push says tools were not pushed. That is the
  likely reason `lookup_trades` was never attached.
- Eric needs the **Track record** category and the **Members** audience for `lookup_trades` to be offered at all.

**Lesson:** MERLIN's Postgres has no public URL either; `railway ssh -s merlin -- node -e ...` with a read-only Prisma
query works from the merlin checkout (stdin must be `</dev/null`). Direct psql to PubCommand production was refused
by the auto-mode classifier.
