# Front-end set: 10 proposed NEW rubric questions

Source: `/home/claude/hyp/set_fe.txt` (12 winners, 12 losers; opening ~1000 words + closing ~500) read against `/home/claude/blind/RUBRIC.md`.

## Labels used for the counts

Winners: W1 Trump Exec. Order 001 / 7 AI stocks; W2 America's Secret Trust Fund; W3 Nuclear Miracle $1 stock; W4 #1 Oil and Gas Income Play; W5 Next Magnificent Seven; W6 Communique upgrade (2022); W7 Rebirth of the American Dream (O'Reilly); W8 Putin's Stupidity; W9 Elon Super-IPO May 14 2025; W10 Communique Unlimited Pro upgrade (2025); W11 Biden Orders Dollar Replaced; W12 Elon Super-IPO Dec 31 2024.

Losers: L1 Super Stock (offer section); L2 Trump's Midnight Tweet; L3 Super Income System; L4 Woke ideology destroying stocks; L5 Bitcoin America / 3X backdoor; L6 Opening Bell Aftershocks; L7 Perfect Dividend Portfolio / 100-percenters; L8 #1 Critical Tech for AI (cooling); L9 Lifetime upsell; L10 Housing Crisis 2022; L11 Elon robotaxi; L12 America's Energy Emergency.

## Read these caveats first

- n = 24. Every count below is my own reading of excerpts, not of full promos. A 2-promo swing changes most of these.
- Publisher confound. Five winners (W1, W2, W9, W11, W12) are scanned promos from other publishers (Paradigm, Strategic Fortunes); all 12 losers are Oxford Club / Monument Traders. Questions 3 and 4 lean heavily on those five. Inside Oxford/MTA only, the split on 3 and 4 is much smaller.
- Near-duplicates. W9 and W12 are the same promo with a different date, and W6 and W10 are the same upgrade letter three years apart. Treat each pair as roughly one observation.
- Odd formats. W6, W10 (upgrade letters to existing subscribers) and L9 (order-page upsell) and L1 (excerpt begins in the offer section) do not fit most questions; they mostly score low on everything here regardless of label.
- Unjudgeable closes. The closing excerpts of L5 and L12 are footnote dumps, so close-based counts use 10 losers.
- Era confound. Several winners ride the 2024-25 Trump/Musk news cycle. Two losers (L2, L5) also use Trump and one (L11) uses Musk, which is why "names a famous person" alone is NOT proposed: it splits about 7 v 4 and `l_topical` already covers it.

---

## 1. `x_headline_scale_not_percent`

**Question:** What is the dominant number in the headline complex (headline + deck)? Is it the size of the event or money pool (billions/trillions of dollars, millions of people, a company-scale figure), or a percent/multiple return on a trade?

- **0** = headline's main number is a trade return or yield ("627% within hours", "300%+ within minutes", "yields as high as 131%", "3X Bitcoin's gains"), or a guru's personal P&L.
- **3** = headline's main number is the scale of the thing itself ("$150 Trillion", "$113 billion initiative", "20,000,000 new millionaires", "$5 billion in annual revenue", IPO "larger than any in history"); any personal gain figure is secondary or absent.
- 1-2 = no number, or mixed.

**Expected direction:** winners HIGH.
**High end (score 3):** winners 7/12 (W1, W2, W3, W5 partial via "millionaire", W7, W9, W12); losers 0/12.
**Low end (score 0, percent-return headline):** winners 0/12; losers 5/12 (L2, L3, L5, L6, L7; L8 also leads on a growth-rate percent).
**Strength:** the strongest split in the set. Not captured by `promise_size` or `l_specific`, which reward both kinds of number equally.

## 2. `x_effort_asked` (reverse-keyed)

**Question:** How much ongoing activity does the copy ask of the buyer to get the result: being at a screen at set times, placing options or short-term trades, attending live sessions, learning a multi-step method?

- **0** = buy a small number of named holdings once and wait (a report hands over the names).
- **3** = the reader must trade actively and fast or be present on a schedule ("you MUST be ready to wake up and trade at 9:30 AM", gains "within hours" of a tweet, weekly live chatroom sessions, a six-step process the reader is taught).

**Expected direction:** winners LOW.
**High end (score 2-3):** winners 0/12; losers 5/12 (L2, L6 strongly; L3, L5, L7 moderately; L9 is a trading-service upsell and would add a sixth).
**Strength:** strong, but partly a product confound: this is really "trading service v buy-and-hold newsletter". Still observable from copy alone and absent from the rubric.

## 3. `x_single_public_act`

**Question:** Does the whole idea hinge on ONE discrete, publicly verifiable act by a named person or institution (a numbered executive order, a court ruling, a section of the US Code, an IPO, a pipeline shut-off), as opposed to a trend, a recurring behaviour, a market condition, or the editor's method?

- **0** = no such act; the idea rests on a trend, a forecast, or a system.
- **3** = one named act with identifying detail the reader could look up (order number, statute title/section, named deal, specific day it happens or happened), and the copy returns to it as the cause of the opportunity.

**Expected direction:** winners HIGH.
**High end (score 3):** winners 6/12 (W1, W2, W8, W9, W11, W12; W7 and W3 score 2); losers 0/12 (L2 = recurring tweets, L5 = several Trump moves at once, L11 = product rollout, each about 1-2).
**Strength:** large on paper, but see the publisher caveat: 5 of the 6 are non-Oxford promos, and W9/W12 are one promo. Different from `l_event` (which a rotating "next Fed meeting" date also satisfies, as in L3) and from `l_topical`.

## 4. `x_power_access`

**Question:** Is the speaker's authority in the lead presented as proximity to political or institutional power or to the event itself (advised presidents/CIA/Fed, met the President, a contact inside the closed-door meeting), rather than as trading skill, books, or a track record?

- **0** = credibility is purely market credentials (floor trader, bestselling author, win streak, CNBC label).
- **3** = credibility is insider access to government or to the specific event, stated in the first 300 words.

**Expected direction:** winners HIGH.
**High end (score 3):** winners 5/12 (W2, W7, W9, W11, W12); losers 0/12 (L8's unnamed "contact with keen knowledge" is a 1).
**Strength:** moderate. Same publisher caveat as question 3; only W7 is an Oxford promo. `l_cred` asks whether credibility is established, not what kind.

## 5. `x_named_money_already_in`

**Question:** In the opening, does the copy name specific billionaires or institutions who have already committed money to this same theme, with amounts?

- **0** = none, or a generic "smart money is buying".
- **3** = three or more named investors/institutions, each with a dollar or share figure, in the first ~600 words.

**Expected direction:** winners HIGH.
**High end (score 3):** winners 2/12 (W1, W4). Score 2 (named endorsers without amounts, or named amounts only in the close): W2, W5, W7, W8. So 6/12 winners at 2+.
**Losers at 2+:** 0/12 (L11 quotes Dimon and Andreessen praising Musk, not investing: 1; L1 mentions Buffett/Icahn inside a product description: 1).
**Strength:** moderate, honest count at the true high end is only 2 v 0. Partly overlaps `proof_variety`, but this is narrower and placed in the lead.

## 6. `x_world_not_product`

**Question:** What are the first ~1000 words mostly about: something happening in the outside world, or the editor/service (his system, his own account, his past trades, product features, the offer)?

- **0** = mostly the product, the editor's method, a demo of his trade, or the offer.
- **3** = almost entirely an external story (an event, a technology, a company, a policy); the editor appears only briefly as narrator.

**Expected direction:** winners HIGH.
**High end (score 3):** winners 10/12 (all except the two upgrade letters W6, W10); losers 5/12 (L4, L8, L10, L11, L12).
**Strength:** moderate. It explains seven losers (L1, L2, L3, L5, L6, L7, L9) but not the five external-story losers. Related to `reader_focus` but not the same axis.

## 7. `x_real_noun_not_coined_label`

**Question:** Is the central named thing a real, checkable entity (a law, an order, a company event, a technology, an asset class) or a label the marketer coined for a technique?

- **0** = the core noun is a coined trade name for a method or pick class ("Super Income System", "Opening Bell Aftershocks", "100-percenters", "interest rate multiplier", "Super Stock", "Bitcoin Backdoor").
- **3** = the core noun exists outside the promo and could be searched (Executive Order 14067, Title 30, a small modular reactor contract, Starlink IPO, oil and gas royalties, Nord Stream cut-off).

**Expected direction:** winners HIGH.
**High end (score 3):** winners 8/12 (W1, W2, W3, W4, W8, W9, W11, W12; W5 and W7 score 2); losers 4/12 (L4, L8, L11, L12).
**Low end (score 0-1):** winners 2/12 (W6, W10); losers 7/12 (L1, L2, L3, L5, L6, L7, L10).
**Strength:** moderate, and correlated with question 6. It is the opposite of what `mechanism` rewards (a named unique mechanism), which is why it is worth testing separately.

## 8. `x_boom_era_parallel`

**Question:** Does the lead map the opportunity one-to-one onto a famous past wealth-creating era and quote what that era paid?

- **0** = no historical parallel, or the only parallel is to a crash (2008, 1973).
- **3** = explicit "this is the next X" tied to a well-known boom (the Manhattan Project/Space Race, the original Magnificent Seven, the Roaring Twenties, the dawn of the internet/AOL), with gain figures from that era.

**Expected direction:** winners HIGH.
**High end (score 3):** winners 5/12 (W1, W5, W7, W9, W12); losers 0/12. Score 2: L8 (Synaptics/Micron/Nvidia supplier examples), L11 (Musk's earlier companies).
**Strength:** moderate; W9/W12 are one promo, so effectively 4 v 0. Crash parallels appear in two losers (L10, L12) and no winner's headline.

## 9. `x_locked_out_now_open`

**Question:** Does the copy frame the reader as an ordinary person who has been kept out of something the rich or the government held, and who is now being let in?

- **0** = no such framing.
- **3** = explicit and central: a "birthright" hidden from the public, pre-IPO profits "locked out" for non-insiders ("that rigged game ends today"), income that "regular investors are being left out of... that changes now".

**Expected direction:** winners HIGH.
**High end (score 3):** winners 4/12 (W2, W4, W9, W12); W1 scores 2 ("join" the billionaires). Losers 0/12 at 3; L2 ("you don't need to be in Trump's inner circle") and L5 ("for everyday American traders") score 1-2.
**Strength:** weak to moderate; effectively 3 independent winners. Distinct from `villain` because no enemy is required, only an exclusion that is ending.

## 10. `x_close_returns_to_idea`

**Question:** In the final ~500 words, does the copy restate the core idea and its timing as the reason to act, or does it end on product features, bonuses, testimonials, or the editor's lifestyle?

- **0** = the close is about the service, an extra bonus, testimonials, or the guru's biography; the lead idea is not mentioned.
- **3** = the close names the lead idea again, with its key number or date, as the reason to click now.

**Expected direction:** winners HIGH.
**High end (score 3):** winners 7/12 (W1, W3, W4, W5, W8, W9, W12; W2, W7, W11 score 2); losers 3/10 judgeable (L2, L4, L8; L11 scores 2 but drifts into unrelated energy picks).
**Low end (0-1):** winners 2/12 (W6, W10); losers 6/10 (L1, L3, L6, L7, L9, L10).
**Strength:** moderate. Not the same as `cta` (clear and repeated) or `urgency_real`.

---

## Looked for and NOT proposed (too weak in this set)

- Famous name in the headline: about 7 winners v 4 losers; already `l_topical`.
- Fear/crisis lead v opportunity lead: 2 winners (W11, W8 opening) v 3 losers (L4, L10, L12). No usable split, though the three doom-forecast losers all predict damage to the reader's existing assets.
- Opening sentence is a self-introduction ("Hi, I'm..."): 6 winners v 7 losers. No split.
- Low dollar entry stated early ("$1 stock", "as little as $50"): about 6 v 5. No split.
- A dated deadline: both groups have them; already `l_event` / `urgency_real`.
- Price, guarantee length, button wording in the close: no visible difference.
- Interview v monologue format: 3 v 2.
