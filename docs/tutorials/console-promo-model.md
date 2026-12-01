---
title: "Promo Model: tracking and rules (staff)"
app: console
category: Platform staff
audience: platform-admin
order: 21
summary: "How to read the Promo Model page (console sidebar: Promos → Promo Model): is the model's prediction matching real results, which alarms are on, which copy rules held up, and how to review possible duplicate promos."
---

# Promo Model: tracking and rules (staff)

In the console sidebar, **Promos** has three items: **Promo Directory** (every promo), **Promo Analyzer** (upload and score, with its tool tabs) and **Promo Model** (this page). You see **Promo Model** if you can see Reporting, and the other two if you have Master Brain access.

The **Promo Model** page shows whether the promo model is working. The model predicts, before a promo mails, how well it will sell compared with other promos sent to the same lists. Thirty days after a promo mails, its real result comes in. This page compares the two.

## When to use it

- Once a month, to see if the model's predictions are matching real results.
- Organizations see a simpler, read-only version of their own numbers under **Promos → Promo Model** in their app.
- When someone asks "how good is the promo model?".
- To see which copy rules (like "put a hook in the lead") held up on real promos.

## Read the Tracking tab

1. In the console sidebar, click **Promos** → **Promo Model**. The **Tracking** tab opens.
2. **Rolling correlation** is the main number. It goes from −1 to +1. Higher is better; above +0.35 is healthy. The range next to it shows how sure we are.
   - If it says **Not enough yet**, fewer than 30 promos have results. Wait for more.
3. **By model version** shows each version of the model on its own. New promos are scored with **v1.2**; promos scored before 1 December 2026 keep **v1** and never change. For each version you see its live number, its **Backtest baseline** (how it did in testing) and how many of its promos have results. A live number well below its baseline, once 50 promos have results, is worth a look.
4. **Average result rank by predicted band** is the simplest check. Promos the model called **High** should do better on average than promos it called **Low**. The number in brackets is how many promos are in each band.
5. **Coverage** shows how many promos mailed this month, how many were scored before mailing, how many were scored too late to count, and how many have results.
6. **Alarms** shows a ✓ when all is well and a **!** when something needs a look.
7. **Biggest misses** lists the promos that did much better or much worse than predicted. Read these by hand: they are where new ideas for the model come from.

## Read the Rules tab

1. Click **Rules**.
2. Each rule shows its **Status**: **Held** (it worked in testing), **Not held**, **Reversed** (it did the opposite), **Unproven** or **Retired** (it stopped working).
3. **r** is how strongly it was linked to results in testing. A minus sign means more of it went with worse results.
4. **Live check** shows how the rule is doing on new promos, once 30 have results.
5. Click a rule's name to open its note in the Master Brain.

## Update the Brain notes

The Master Brain has a **Promo model** folder with the model card, one note per rule and a monthly tracking report. It updates itself on the 1st of every month.

1. To update it now, click **Update Brain notes** at the top of the page. (You need Master Brain access to see this button.)
2. Click **Brain notes →** to open the folder.

## Fill the promo record

The promo model reads each promo's copy, codes, front-end or back-end type and mail month. **Fill promo record** sets these up from what is already in PubCommand.

1. Click **Fill promo record** at the top of the page. (You need permission to run jobs to see this button.)
2. It runs in the background. To see what it added, go to **Usage → Jobs** and open **promo-model.backfill**.

It only adds things. It never moves, merges or deletes a promo, and it is safe to click again: a second run adds nothing.

## One promo, one record

Each promo now exists once. The console no longer keeps its own copies of other organizations' promos: it reads the originals. Promos from other publishers (market promos) stay in the console. Oxford Club and Monument Traders Alliance promos belong to The Oxford Group.

- Clean-up of old duplicates is done by a platform AI agent that can make admin changes, with the **promo_dedupe** tool: first a dry run (a list of what would change), then apply.
- If you open an old link to a promo that was merged, you land on the promo that was kept. If you cannot open that organization, the page says **This promo was merged into another promo**.
- Promos that only look alike are never merged on their own: they are set aside for a person to check on the **Duplicates** tab.

## Review possible duplicates

Some promos look alike but the clean-up was not sure they are the same, so it set them aside for a person. Common cases: a resend ("TPU Tweet" and "TPU Tweet CUB version"), a relaunch, or a copy with legal edits.

1. Click the **Duplicates** tab. Each card shows two promos side by side: title, organization, brand, publisher, creative code, date, word count, prediction and the start of the copy.
2. The line at the top of the card shows why they were paired and how alike they are (a percentage from Jev, or a text similarity from 0 to 1).
3. Under **Keep**, choose the promo to keep. The one marked **Suggested to keep** is picked for you (it has a creative code, or more analyses, or is older).
4. Optionally type a **Reason**.
5. Click one button:
   - **Merge**: they are the same promo. The other one is folded into the one you keep (its analyses, files and codes move over). Its old link opens the one you kept.
   - **Link as version**: same promo, different version (a resend, a legal edit). The other one's copy is kept as a version of the promo you keep, named "Version: …", and then it is merged. Choose **Retired** or **Live** for that version first.
   - **Not a duplicate**: they are different promos. Nothing changes, and this pair will not be flagged again.
6. Click **Reviewed** to see past decisions: who decided, when, and why.

You need Master Brain access to see the buttons. Without it you can look but not decide.

## Tips

- The page shows result ranks and correlations only, never revenue.
- A promo scored after it started selling is marked late and never counts.
- Re-runs (promos that first sold more than 60 days after their mail month) are counted apart.
- Only **pre-mail** predictions (made before the promo mailed) are checked. **Backtests** (old promos, promos already selling, iSpy or Intel promos) are shown as a count under Coverage and never change the numbers.
- If you edit one of the Promo model notes in the Master Brain, the monthly update keeps your version.

## Common questions

**Why does it say "Not enough yet"?** The model needs at least 30 promos that were scored before mailing and have 30 days of results. Until then any number would be luck.

**Why did Fill promo record skip some promos?** Copies of promos that the console keeps from other organizations are skipped on purpose; they will be joined to their originals later. Promos with no text are skipped too.

**Can a merge be undone?** Not with a button. Every decision is in the audit log with everything that moved, so an admin can reverse it by hand.

**Do the AI readers see these notes or rules?** No. The readers only ever see the promo's copy, its launch month and its offer type.
