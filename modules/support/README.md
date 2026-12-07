# Support Knowledge (`support`)

What a brand's customer support assistants (ElevenLabs chat, member chat, phone) may tell readers. Route
`/support` on the organization site. Permissions: `support.read`, `support.write` (write drafts, import),
`support.publish` (publish, confirm prices, agents, keys, syncs). Tabs: **Records**, **Sources**, **Agents**, **Gaps**.

## Records
- One customer-safe answer per record: category × audience (public or members) decides which agents read it.
  Categories (`taxonomy.ts`): products, editors, how-to, billing, pricing, events, FAQs, known issues,
  **promos** (what editors said in promos, as written), website directory, and track record (live, never stored).
- One write path (`features/support/records.ts`): validate → content gate (`gate.ts`: internal material,
  marketing metrics, copywriters, discounts, card numbers, secrets) → revision → save → search index.
  Nothing internal can be published; prices stay drafts until the retail list price is confirmed (the publication's
  **Retail prices: Confirmed** in Publication Setup, or confirming the record here).
- **Needs a check**: a published record not changed or checked for 180 days shows a badge and is listed by the
  Records filter "Needs a check". "Still correct: mark as checked" on the record resets it.
- The list can be filtered by source (`?source=faq-import`, `promo`, `gap`, …).

## Sources
- **FAQ import**: upload Word, PDF (with text), Excel, CSV, Markdown, text, HTML or JSON, paste a shared Google
  Doc/Sheet link (read through its export link, so it must be "anyone with the link can view"), or paste text.
  The AI (`support.faq-import`, rules in `faq-import.ts`) reads up to six 40,000-character parts, pulls out
  question/answer pairs only from the material, and leaves out personal details (also scrubbed by code: emails,
  phone, card and account numbers). Questions already in Support Knowledge are skipped; at most 150 drafts per
  import. Every pair becomes a **draft** record (source `faq-import`, sourceRef `faq:<question>`); an open gap with
  the same question is linked and marked answered. It runs in the background; the last result is on
  `support_settings.last_faq_import` and shown on Sources. Audited `support.faq.import-started` / `support.faq.imported`.
- **Promos** (organizations with Promo Analyzer): add a promo's copy as written (its current version, else the text
  it was analyzed from) as a draft record in Promos & presentations (source `promo`, sourceRef `promo:<id>`).
  Never the analysis, scores or results. "Refresh" re-copies changed text unless the record was edited here.
- Publication Setup sync, website directory (CSV, Google Sheet, WordPress ingest), and Brand Brain proposals
  (a publisher approves each one).

## Agents
- One profile per place customers ask, with its own key; the key is the scope. Settings: persona, where it runs,
  **tone** (warm, professional, upbeat, calm), opening line, what to do when it cannot help, extra instructions,
  **topics it must not discuss**, and **how it answers a price question** (`{service}`, `{price}`, `{signup}`).
  Saving warns when the wording reads like advice or a promise (`adviceHits` in `guide.ts`).
- The guide (system prompt, `guide.ts`) is built from these settings and the brand profile; the same text is shown,
  downloaded, bundled and pushed to ElevenLabs with the documents and tools (two-way sync, `sync.ts`).
- Each agent card shows the last 30 days: lookups, the share that found an answer, and questions it could not answer.
- Tools: `search_knowledge`, `get_record`, `list_categories`, `find_articles`, and for finance brands with the
  track-record category and members audience, `lookup_trades`.

## Track record (`lookup_trades`)
Read live from the **official publication records** (Track Record → Overview, `track_record_trades`, synced from
the shared Airtable or each publication's Google Sheet): active publications with a source, closed trades only,
the record's own return (so the agent says the number the record shows). A ticker matches the symbol or an
option's underlying; a publication matches its pub code exactly or its name (`trades.ts`).

The rest is the brand's **Track record lookups** settings (Support → Agents, finance brands, `support.publish` to
change; `support_settings.trades_*`, `TradeRules`):
- **Recent trades cover (days)**, default 90: what an unfiltered lookup ("what closed recently?") returns. 0 requires a
  ticker, publication or dates.
- **Most trades per answer**, default 10 (1 to 50).
- **Allow best and worst trade lists**, default off. Off: newest close first, ranking words are refused. On: the tool
  gains an `order` parameter (`best` | `worst`, also read from words like "worst trades") and sorts by the record's
  return.
The tool description and the agent guide are written from these settings, so an ElevenLabs agent picks up a change on
its next push.

The pushed prompt names only tools that are really attached on ElevenLabs: when `lookup_trades` (or any tool) was not
pushed, for example because the agent key was never pasted, the prompt leaves it out (and its track-record section
and category), and the push result says which tools are missing. This stops an agent promising lookups it cannot make.
The guide shown on the agent page and in the bundle lists every tool the agent's scope allows; the pushed prompt is
that guide minus any tool not attached.

## Prices and the order form
Each publication's pricing record comes from Publication Setup (also edited from the wiki and the console's
Publications page): annual retail price, unlimited (lifetime) retail price, other retail price, pricing notes (terms
and guarantee), price points, and the **order form URL** (falls back to the sign-up page). The typical sale price
never comes across. The record is **published** only when the publication's **Retail prices** field is
**Confirmed** (only people with `support.publish` can set it; a save by anyone else that changes a price drops it to
not confirmed); otherwise it stays a draft that agents never read. Price records pass the content gate like any
other. A price record edited or confirmed by hand in Support is locked and keeps its own text: unlock it to take
Publication Setup's prices. Saving a publication in Publication Setup re-syncs
Support Knowledge for brands that use it, so agents get changes at once.

## Gaps
Questions an agent could not answer (ElevenLabs post-call webhook, or pasted by hand), most asked first.
**Draft it with AI** (`support.gap-draft`, `gap-draft.ts`) writes an answer only from Support Knowledge records and
the brand's own Brain notes, saves it as a draft record and marks the gap answered; when nothing covers the
question it says so and nothing is saved. **Write it myself** opens a new record linked to the gap.
