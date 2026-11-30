# Back-end promos: 10 proposed new questions

Source: `set_be.txt` (12 winners, 12 losers; opening ~1000 words and closing ~500 words each). Counts are my own reading of those excerpts only. The middle of every promo is unseen, so close-dependent items (guarantee, price) are under-counted where the excerpt did not show them.

Labels used below, in file order:

- Winners: W1 Nvidia buyout / Alpha 3 "blue spike"; W2 American Birthright Phase 2; W3 Emergency Summit (Chairman's Circle); W4 Dark Ticker; W5 Free Year of Momentum Alert; W6 Next Wave pre-IPO (Chairman's Circle); W7 Next Big Short; W8 Infinite Momentum; W9 Alex Green All-In; W10 Profit Box; W11 S.A.M. AI tool; W12 Financial Freedom Accelerator (Chairman's Circle).
- Losers: L1 World Record Chart Pattern; L2 Penny Options Summit; L3 AI Lightning Trades sprint; L4 Project 9; L5 Microcap Millionaire Academy; L6 War Room "Magic 9" order page; L7 O'Reilly insider "truth detector"; L8 Financial Independence Day (buybacks); L9 Samurai Code; L10 Free Year of Technical Pattern Profits; L11 World's Fastest Traders (War Room); L12 Dot-BOMB II (War Room).

"High end" means a score of 2-3 unless stated.

---

## 1. `x_plain_shares`

**Question:** Can the reader get the promised gain by simply buying and holding shares (or a direct stake), with no options, shorting or leverage?

- **0:** The gains shown come from options or other derivatives, or from intraday trading; shares alone would not produce them.
- **3:** The copy says or plainly shows the play is ordinary shares or a direct stake ("stock gains, no options required", "buy shares before the announcement", "get in for as little as $3").

**Expected direction:** winners HIGH.

**Count at high end:** winners 8/12 (W1, W2, W3, W6, W8, W9, W10, W12); losers 1/12 (L5). L7 and L8 are stock-picking ideas whose headline gains come from options, so I score them 1.

**Strength:** strongest split in the set. Two near-controlled comparisons support it: W5 vs L10 are the same "free year, before midnight" offer, and the stock-based one won while the chart-pattern options one lost; W10 is the only winner from the guru behind five of the losers, and it is the one that stresses plain cheap stocks.

---

## 2. `x_specific_pending_play`

**Question:** Is the reader sold a small, counted number of specific positions that are already identified and about to move (one stock, "three small stocks", "four stocks that just flashed"), rather than a method that will produce trades in general?

- **0:** Only a strategy or pattern is sold; future trades are unspecified ("2-3 alerts a month", "1-3 opportunities every day").
- **3:** The lead itself is built on a stated number of specific positions, described individually (industry, size, what will move them), with a reason they move soon.

**Expected direction:** winners HIGH.

**Count at high end:** winners 7/12 (W1, W2, W6, W7, W9, W10 at 3; W5 at 2); losers 1/12 (L12, and only in the close). L2 and L7 mention a "No. 1 opportunity" or three plays late, score 1.

**Strength:** strong. Partly overlaps `l_event`, but it is a different thing: `l_event` asks about a date, this asks whether the product is a concrete trade or an abstract method.

---

## 3. `x_teach_method`

**Question:** How much is the promo framed as teaching the reader a trading technique to learn and apply ("training", "academy", "I'll show you how to spot it yourself", "take notes", "learn to trade")?

- **0:** Nothing to learn; the reader is told what to buy, or a tool/system does the work.
- **3:** Explicitly billed as a training, class or academy, or the lead promises to teach the full pattern/criteria so the reader can do it alone.

**Expected direction:** winners LOW.

**Count at high end:** winners 2/12 (W12, W5 mildly); losers 9/12 (L1, L3, L4, L5, L6, L7, L9, L10, L11).

**Strength:** strong, and the largest count on the loser side. Not covered by the rubric (`free_reveal` is about giving away a ticker, not about asking the reader to study).

---

## 4. `x_recent_enabler`

**Question:** Does the opportunity exist because of something that changed recently and is named (a new rule, executive order, deal closing, newly built technology), so the copy answers "why could I not have done this five years ago"?

- **0:** The mechanism is openly old or timeless (a 300-year-old pattern, a chart formation from a 1,000-page encyclopedia, a strategy Buffett has used for 50 years).
- **3:** A specific, recent, named change is the reason the opportunity exists.

**Expected direction:** winners HIGH.

**Count at high end:** score 3: winners 6/12 (W1, W2, W4, W6, W8, W11), losers 0/12. Score 2+: winners 8/12 (adds W3, W9), losers 2/12 (L3, L12).

**Strength:** strong, but overlaps `l_new`, `new_opportunity` and `l_topical`. The added value is the hard anchor at 0: five losers actively advertise how old their mechanism is.

---

## 5. `x_win_count_guarantee`

**Question:** Is the guarantee a promised number of winning trades or a win rate, with extra free subscription time as the remedy?

- **0:** No such guarantee; a plain refund, a satisfaction credit, or a single bold outcome promise.
- **3:** A trade-count or win-rate promise ("52 triple-digit winners", "one double every month", "252 winning trades", "100% win rate") paid in more of the same service, often with "all sales final" or "no refunds".

**Expected direction:** winners LOW.

**Count at high end:** winners 0/12; losers 6/12 (L1, L3, L4, L6, L9, L12).

**Strength:** clean but measured on closes only. Winner guarantees I could see were a cash refund (W3, W11) or one large outcome with a credit (W2 "one stock up 500%", W8 "account doubles in two years"). Several winner closes did not show the guarantee, so the winner count could be above zero.

---

## 6. `x_trade_tempo`

**Question:** How fast and how frequent is the trading the reader is asked to do?

- **0:** A handful of positions held for months or years; minimal activity ("10 minutes a month").
- **3:** Holding periods in minutes, hours or overnight, and/or daily trades, a chat room, livestreams, a "sprint".

**Expected direction:** winners LOW.

**Count at high end:** winners 3/12 (W4, W11, W1); losers 7/12 (L3, L6, L11, L12 at 3; L2, L9, L10 at 2).

**Strength:** moderate. W4 (Dark Ticker) is a clear exception: overnight options trades, and a winner. Correlated with question 1.

---

## 7. `x_lead_max_gain`

**Question:** What is the largest gain claimed for this opportunity in the first ~1000 words (ignore gains attributed to famous outside traders)?

- **0:** Under 200%, or no figure.
- **1:** 200% to 999%.
- **2:** 1,000% to 2,999% (10x to 30x).
- **3:** 3,000% or more (30x or more, e.g. "7,100%", "300 to 1", "$300 into $24,000").

**Expected direction:** winners HIGH.

**Count at high end:** winners 7/12 (W1, W3, W6, W7, W8, W10, W11); losers 3/12 (L5, L8, L12).

**Strength:** moderate, and overlaps `promise_size`. Worth keeping only because it is a number a reader can read off, not a judgment. Three top winners score low (W2 leads with 523%, W9 and W12 give no figure), so it is not necessary for a win.

---

## 8. `x_new_to_own`

**Question:** Is the thing for sale something an existing customer could not already have bought: a newly launched product with charter/founding status, or a step up to an all-inclusive top-tier membership?

- **0:** A long-running service offered again at a discount, possibly under a new idea name.
- **3:** Explicit charter/founding/inaugural membership in a product introduced in this promo, or the publisher's highest all-access tier (lifetime, access to future services, legacy benefits).

**Expected direction:** winners HIGH.

**Count at high end:** winners 7/12 (W4, W8, W11 charter launches; W3, W6, W12 top tier; W1 a "new system" at 2); losers 1/12 (L2; L4 is called a launch but delivers an existing service, score 1).

**Strength:** fairly strong but mixes two things and is a product fact more than a copy fact. Seven of the twelve losers resell the same two existing services (L1, L4, L9, L10 one; L6, L11, L12 another). That may be list fatigue with those products, not copy.

---

## 9. `x_backstory_lead`

**Question:** How much of the first ~1000 words is spent on the past (historical tales, famous traders of earlier decades, the guru's career origin, "how I discovered it") instead of what is happening now or about to happen?

- **0:** Almost entirely present or future tense; any history is a sentence or two.
- **3:** The lead is mostly a historical story, legend roll-call or origin story before the current opportunity appears.

**Expected direction:** winners LOW.

**Count at high end:** winners 2/12 (W7 Lehman history, W5 investing legends); losers 5/12 (L1, L4, L7, L9, L10; L5, L11 and L12 score about 1-2).

**Strength:** weak to moderate. W7 wins with a long history lead, but that history is an analogy for a named present-day target. The existing `story` item would reward these leads, so the direction here is opposite.

---

## 10. `x_ai_engine`

**Question:** Is artificial intelligence the engine of the system or the subject of the investment?

- **0:** AI is absent or mentioned in passing.
- **3:** AI is the named mechanism (an AI tool or indicator picks the trades) or the investment itself (an AI company or AI deal).

**Expected direction:** winners HIGH.

**Count at high end:** winners 5/12 (W1, W8, W11, W6, W5); losers 1/12 (L3).

**Strength:** weak as a general rule. It is confounded with date (all are 2023-2025 promos) and overlaps question 4. L3 shows AI alone does not rescue a fast-trading, learn-the-method promo.

---

## Things I checked that did NOT separate winners from losers

- Numbered seat caps ("first 100", "45 spaces"): 7 winners, 6 losers.
- A backtest or accuracy percentage: 6 winners, 5 losers.
- A free named pick given away: 5 winners, 3 losers.
- "First time ever / never revealed" claims: common on both sides.
- Guru or insider money in the trade: 4 winners, 3 losers.
- Two-for-one or free-year framing: 3 winners, 2 losers.
- Interview vs single-voice format, and discount percentage in the close: no pattern.

## Main caveat

Guru and product are tangled with outcome. Five losers share one guru and four of those sell the same options service; three more sell one trading room. Winners are spread over at least four publishers. Questions 1, 3, 5, 6 and 8 could be picking up "which product" as much as "what the copy does". The W5/L10 pair and W10 are the only within-template or within-guru checks available here, and both point the same way as question 1.
