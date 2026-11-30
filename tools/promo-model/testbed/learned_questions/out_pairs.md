# Proposed new rubric questions from 8 same-product winner/loser pairs

Source: `/home/claude/hyp/set_pairs.txt` (opening ~1000 words + closing ~500 words of each promo) checked against `/home/claude/blind/RUBRIC.md`.

## Read this first: limits of the evidence

- **n = 8 pairs, scored by one reader who could see the labels.** Counts below are my own unblinded judgment, so they are optimistic. Treat every question as a hypothesis to test blind on the full set.
- **Pair 2 is not a fair pair.** The loser is a post-purchase lifetime-upgrade upsell, not a front-end promo. I mark it "n/a" in most counts.
- **Pair 1 loser's closing is footnotes only**, so close-based questions cannot be judged for it.
- **Dates differ inside pairs** (e.g. Pair 4: 2020 vs 2024; Pair 6: 2022 vs 2024), so some differences may be market timing, not copy.
- Counts are given as winner higher / loser higher / tie or not judgeable.

## One-line read of each pair

| Pair | Winner | Loser |
|---|---|---|
| 1 | "The Nuclear Miracle": one name-brand $1 stock, price target, February catalyst, guru monologue | "Bitcoin America": Trump-led, 3X Bitcoin "backdoor", podcast interview with host |
| 2 | "S.A.M." AI tool launch demo, guru's $37k-to-$2.7M story | Lifetime-upgrade upsell letter from the publisher (not comparable) |
| 3 | "The 23 Enigma": one trade on the 23rd, dollar payouts on $5,000, countdown | "The Samurai Code": 1750 Japanese rice-merchant history, percent gains, learn to spot a chart pattern |
| 4 | "Secret from a Costco manager": guru's own 100-fold investment, free ticker in close | Bill O'Reilly hosts, opens on Enron (2001), "Wall Street's deceptions" |
| 5 | "The $50 Trade": make back 2022 losses, "NOT stocks, not crypto", January 15 | "Penny Options Summit": asset class named in headline, hosted launch, deliverables close |
| 6 | "All-In": guru's own hundreds of thousands, "#1 investment for 2023", in for $3, asset class withheld | "Microcap Millionaire Academy": asset class in headline, teaches the system, Q&A close |
| 7 | "The Next Magnificent Seven": AI, $1,000 in each of 7 stocks to $1M | "Radical new ideology destroying the market under Biden": anti-woke, US history lesson, price-led close |
| 8 | "#1 Oil and Gas Income Play for 2023": "NOT a stock, bond or private company", one pick | "How to Build the Perfect Dividend Portfolio": six-step how-to, familiar dividend stocks |

## The 10 questions

### 1. `x_category_disguised`
**Question:** In the headline and first ~300 words, is the product's familiar asset class or method (options, microcaps, dividend stocks, chart patterns) kept hidden behind a new name or a "it's NOT a stock, bond..." tease, rather than named outright?
- **0:** Familiar category named in the headline or product title ("Penny Options Summit", "Microcap Millionaire Academy", "Perfect Dividend Portfolio").
- **3:** Category never named in the lead; a coined name plus explicit negations ("NOT a stock, bond or private company", "Wall Street cannot touch").
- **Expected direction:** winners higher.
- **Count:** 3 / 0 / 5 (winner higher in Pairs 5, 6, 8; ties in 1, 3, 4, 7; Pair 2 n/a). Never reversed. Cleanest same-product signal, because the category is identical within a pair and only the winner hides it.

### 2. `x_low_entry_stake`
**Question:** Does the headline or first ~150 words state a small, specific dollar amount the reader needs to take part?
- **0:** No entry amount in the lead.
- **3:** A small exact stake is in the headline or deck and repeated ("$1 stock", "as little as $50", "get in for as little as $3", "$1,000 in each").
- **Expected direction:** winners higher.
- **Count:** 4 / 0 / 4 (winner higher in Pairs 1, 3, 6, 7; ties in 4, 5, 8; Pair 2 n/a). Pair 5 is a tie only because both lead on cheapness; the winner's is the reader's stake ($50), the loser's is a contract price ($5 or less).

### 3. `x_dollar_payoff`
**Question:** Is the main promise in the lead stated as a concrete dollar or life outcome from a stated stake, rather than as percentages or multiples?
- **0:** Payoff given only as percent gains, yields or "10X".
- **3:** Headline-level dollar or life outcome tied to a stake ("$9,550, $12,150, $18,400 ... from $5,000", "$1,000 in each could make you a millionaire", "$100,000 income stream").
- **Expected direction:** winners higher.
- **Count:** 4 / 1 / 3 (winner higher in Pairs 3, 5, 7, 8; loser higher in Pair 6; ties in 1, 4; Pair 2 n/a). Moderate. Pair 3 is the clearest: same editor, dollars beat percentages.

### 4. `x_skin_in_game`
**Question:** In the lead, does the editor present his own money or his own first-person investing result as the reason to listen (not just credentials, media mentions or subscriber wins)?
- **0:** Only credentials, third-party studies or reader testimonials.
- **3:** The idea itself is built on the editor's own money ("I've put hundreds of thousands of my own money into it", "what I purchased is worth roughly 100 times what I paid").
- **Expected direction:** winners higher.
- **Count:** 5 / 1 / 2 (winner higher in Pairs 1, 2, 4, 6, 7; loser higher in Pair 8; ties in 3, 5). Pairs 4 and 6 are strong; 1 and 7 are slight; Pair 2 is confounded by the upsell. Distinct from `l_cred` and `track_record`, which reward credentials and published results.

### 5. `x_partisan_frame` (reverse-scored)
**Question:** Does the headline or lead hang the idea on a politician, a party-political grievance or a political media personality?
- **0:** No political figure or grievance; the idea rests on a company, technology, market pattern or sector.
- **3:** A politician or culture-war theme is the headline subject ("President Trump's BIGGEST breakthrough", "stocks are tanking under Biden ... radical new ideology", Bill O'Reilly as host).
- **Expected direction:** winners LOWER.
- **Count (winner lower):** 3 / 0 / 5 (Pairs 1, 4, 7; no winner is more political than its loser). Important because the existing `l_topical` rewards any news or famous name, and here the politically attached promo lost every time it appeared. Only 3 cases, and Pairs 1 and 4 differ in other ways too.

### 6. `x_done_for_you`
**Question:** Is the reader asked to take one small, definite action (buy this one stock, place this one trade, buy these seven tickers) rather than to learn a system, criteria or multi-step process?
- **0:** Framed as education: "Academy", "How to build", "six-step process", "I'll show you how to spot it on any chart", "all the criteria so you can use it yourself".
- **3:** A single named pick or a single dated trade, with explicit "you DON'T need to..." simplicity.
- **Expected direction:** winners higher.
- **Count:** 4 / 0 / 4 (winner higher in Pairs 3, 6, 8, and slightly 7; ties in 1, 4, 5; Pair 2 n/a). All three "teach the system" promos (Pair 3, 6, 8 losers) lost to a "here is the one thing" version.

### 7. `x_moment_call`
**Question:** Is the premise a call about this particular market moment (a named year, a beaten-down price about to turn, a sector move under way), rather than an evergreen method that would read the same any year?
- **0:** Evergreen: could be mailed unchanged in any year.
- **3:** The whole idea depends on now: "#1 ... for 2023", "make back what you lost in the 2022 bear market", "new bull market as soon as March 29, 2023".
- **Expected direction:** winners higher.
- **Count:** 4 / 0 / 4 (winner higher in Pairs 3 (slight), 5, 6, 8; ties in 1, 4, 7; Pair 2 n/a). Overlaps partly with `l_event` and `l_topical`; the new part is evergreen-versus-dated premise. Could be redundant; test before keeping.

### 8. `x_close_on_idea`
**Question:** Do the last ~500 words return to the specific opportunity (restating the pick, the catalyst and what waiting costs) rather than to the product, its deliverables or a general thank-you?
- **0:** Close is a deliverables list, Q&A wrap-up or generic sign-off.
- **3:** Close restates the big idea with numbers and a cost-of-delay argument ("if you wait until $10 ... 150% instead of 2,500%", "the 23rd is coming up").
- **Expected direction:** winners higher.
- **Count:** 4 / 0 / 4 (winner higher in Pairs 3, 6, 8, and slightly 7; Pairs 1 and 5 not judgeable from the excerpt; Pair 4 tie; Pair 2 n/a).

### 9. `x_close_price_led` (reverse-scored)
**Question:** In the last ~500 words, is the closing argument the price or discount itself (dollar price, percent off, savings)?
- **0:** No price or discount in the close; reader is sent to "review everything" on the order page.
- **3:** Price and discount are the main closing argument ("55% discount ... just $1,799", "$249 ... for just $49", "50% off plus an extra $500 off").
- **Expected direction:** winners LOWER.
- **Count (winner lower):** 4 / 0 / 4 (Pairs 2, 3, 5, 7; Pair 2 confounded, so 3 real cases). No winner states a dollar price in its final 500 words. Caveat: this may reflect where the excerpt cut falls rather than a real difference; needs full-text check.

### 10. `x_open_present_day`
**Question:** Do the first ~100 words of body copy place the reader in the present (current news, current market, a present-tense demonstration) rather than in a history lesson or old backstory?
- **0:** Opens on events more than ten years old or a civics/history passage (1750 Japan, Enron in 2001, the founding of America).
- **3:** Opens on something happening now ("Nuclear fusion recently made major headlines", "Here's a $50 bill").
- **Expected direction:** winners higher.
- **Count:** 3 / 0 / 5 (winner higher in Pairs 3, 7, and slightly 6; ties elsewhere). **Weakest of the ten.** Pair 4's winner itself runs on a 30-year-old personal story, so the pattern may really be "remote history" versus "personal or current" rather than old versus new.

## Patterns I looked for and did not find

- **Format (monologue vs hosted interview):** winner is monologue and loser is hosted in Pairs 1 and 5, but both formats appear on both sides elsewhere; already covered by `format`.
- **Coined short name in the headline:** both winners and losers have one ("The 23 Enigma" vs "The Samurai Code").
- **Naming famous investors (Buffett, Icahn, Dimon):** appears equally on both sides.
- **Numbers in the headline:** present in nearly every promo on both sides.
- **Free ticker in the close:** present in winners of Pairs 4 and 6, but already covered by `free_reveal`.
