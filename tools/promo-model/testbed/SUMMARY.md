# Promo copy model: summary of the whole project

30 November 2026. Plain-language summary. The technical detail is in `MODEL_SPEC.md`; the file list is in `README.md`.

**Confidential.** This pack holds internal Agora sales figures and promo copy. Keep it inside the company.

## The goal

Build a model that reads a promo's copy before it mails and predicts how well it will sell. The end goal is to know how to construct winning promos.

## Where it stands

| Model | Score on promos it never saw |
|---|---|
| Copy alone | +0.57 |
| The product's past average alone | +0.48 |
| **The model: copy + product average + head-to-head ranking** | **+0.62** |

The score is a correlation: 0 is chance, 1 is perfect. The ceiling is about 0.85, because that is how closely a promo's result agrees with itself when measured on different lists.

About forty versions were tried on the same 158 promos, so the best ones look a little better than they are. Treat copy alone as roughly +0.50 to +0.55 until it is confirmed on new promos.

In practice: at the October 2025 test, the promos the model put in its top third had an average result rank of 0.81. Its bottom third averaged 0.32.

## What the model is

1. **Copy score.** AI readers answer about 80 fixed questions about the promo. They never see sales results. This is combined with a reading of the opening and with 74 traits counted from the copywriting books. Front-end and back-end promos get separate weights.
2. **Product average.** How that product's past promos have sold on the same lists. A new product gets the house average.
3. **Head-to-head ranking.** An AI judge ranks the new promo against the other promos for the same product. This is the part that tells a stronger promo from a weaker one for the same product.

All readings were done by Claude. Jev was not used.

## What it predicts

A "same-list pull" score: how a promo sold in its first 30 days on each list, compared with other promos sent to those same lists. Front-end is judged on orders, back-end on sales. This removes the traffic source, which the copy cannot control. 908 promos have this score; 158 of them also have copy on file.

## How it got here

| Step | Result |
|---|---|
| Reviewed the existing OxfordHub analyzer | Its scores looked accurate because the scoring prompt was shown past results. Only 7 analysed promos were scored before launch |
| Built a fair test | Train on promos launched before a date, predict the ones after, at five dates |
| Word-pattern and counting models | +0.39 to +0.45 |
| Added lessons from 11 copywriting books as counted traits | +0.45 |
| Blind reading of each opening | +0.50 |
| Full blind AI reading of all 158 promos, 50 questions | +0.53 |
| Questions learned from past winners and losers, plus timeliness | +0.57 |
| Added product average and head-to-head ranking | +0.62 |

## What makes a promo pull, on this evidence

These held up when tested on promos the readers had not studied. Each still needs confirming on new promos.

**Within the same product, the lead decides it:**
- A hook: one surprising, specific detail a reader would repeat
- A lead that feels new
- A headline that is urgent, unique, useful and specific
- A lead type that fits how aware the reader already is
- One belief and one idea, not several
- A loop the reader has to keep reading to close

**Across promos:**
- A brand-new service or top-tier offer beats a re-offer
- A story involving access to powerful people
- A counted set of specific picks about to move, or one definite pick handed over
- A topic that investors' interest is rising in at launch

**Back-end promos:**
- Hurts: a teach-yourself or academy framing, a win-count guarantee, asking the reader for effort, a percent-gain headline, going against the market mood
- Helps: plain share-buying, a real scheduled catalyst, a pitch that fits the market mood

## What did not work

- **Proof, offer, guarantee and call-to-action scores** did not separate winners from losers for the same product.
- **Lead type by itself** made no difference.
- **Most patterns learned from past winners** vanished or reversed on later promos. Two examples: headlines built on the size of a money pool, and hiding the asset class behind a new name.
- **Market direction alone** (the S&P's recent moves) does not predict how a promo pulls.
- **A stand-in for file growth** (recent front-end orders) related to back-end sales only weakly. The real file-size figures were not available.

## Corrections made along the way

- An early claim that "the signal is in the lead" was wrong. File header notes had leaked the product code into the text. Cleaned, a lead-only word model scores +0.24, not +0.46.
- An early claim that the product average from the results sheet would be the biggest gain was wrong on the full sheet.
- The earliest mail month is not the right date for every copy file. For 33 of 158 promos it differs from the first-sale month, and in at least 8 the copy on file is a later version.

## Known limits

- 158 promos, 85% from the Oxford group.
- A promo runs a median of 7 page versions, and many copy files hold several headlines or leads. The model matches one lead to a blended result.
- The AI readers only know the world up to mid-2026. Timeliness for later promos was a guess.
- One recent launch, BIL LAUNCH - 1 (reported $4.1M in four days), was rated 7 of 10 by two blind readers. That is good, not great, so the model may have under-called it. Its same-list score cannot be worked out until 30 days of sales are in.

## What would improve it most

1. **Score each lead version against its own results**, not the promo's blended total.
2. **Tie each copy file to its promo code**, so every promo gets the right mail month for timeliness.
3. **Add copy for the 750 promos that have results and no copy**, mostly Paradigm and Banyan Hill.
4. **Give the timeliness reader a monthly market-and-news brief**, and live web search in production.
5. **Flag re-runs.** 93 of 781 scored promos first sell more than 60 days after their earliest mail month, and they pull worse.
6. **Get the real file-size growth figures** for back-end.

## Next step for Claude Code

Reproduce the +0.62 from the files in this pack, then wire the reader and judge calls into the analyzer so new promos are scored before launch and checked against results 30 days later. `MODEL_SPEC.md` has the exact steps.
