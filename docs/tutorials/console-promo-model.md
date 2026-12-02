---
title: "Promo Model: tracking and rules (staff)"
app: console
category: Platform staff
audience: platform-admin
order: 21
summary: "How to read the Promo Model page (console: Promos → Promo Model): how the model works, whether predictions match real results, alarms, copy rules, duplicate review, the Playground, Sharing, who sees each promo (Visibility), and the console's complete Promo Directory, where you can open any promo and change anything."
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
4. **Promo Backtest Data** shows how the model did on promos that had already run when they were scored: the testbed, copy imports, VidRipper captures and the "score every promo" run. Each is compared with its real 30-day result.
   - Trust the **not used to build the model** row most. The model has never seen those promos, so it is a fair test.
   - The **used to build the model** row will look better than it really is, because the model learned from those exact promos.
   - **Copy score alone** is the copy reading without the product's average. It is the cleanest test of the copy.
   - Under the table: how High, Middle and Low promos actually did, and where the promos came from.
   - These promos never count toward the main number or the alarms. With fewer than 30 promos, read the range: it is a small sample.
5. **Average result rank by predicted band** is the simplest check. Promos the model called **High** should do better on average than promos it called **Low**. The number in brackets is how many promos are in each band.
6. **Coverage** shows how many promos mailed this month, how many were scored before mailing, how many were scored too late to count, and how many have results.
7. **Alarms** shows a ✓ when all is well and a **!** when something needs a look.
8. **Biggest misses** lists the promos that did much better or much worse than predicted. Read these by hand: they are where new ideas for the model come from.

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

## The complete Promo Directory

In the console, **Promos → Promo Directory** shows the complete collection: every live promo of every organization
and brand, plus the market library.

1. Click **Promos → Promo Directory**. **All promos** is selected.
2. Use **All organizations** and **All brands** to narrow it to one organization or brand, plus the usual filters
   (publisher, publication, guru, type, tier, prediction, **Copy: any**, mail months).
3. Each row shows its **Organization · Brand**. Click any row to open the promo's full page.
4. To find older promos that still need a publisher or guru, choose **Missing publisher or guru** in the filter bar
   and click **Apply**. Those rows also say **Needs publisher and guru** under the title. Open one and click
   **Add publisher and guru** to fix it.

## Open any promo and change anything

In the console you can open any promo and change anything. It does not matter which organization owns it or who
it is shown to (even **Platform admins only** and market promos).

1. Click **Promos → Promo Directory** and click the promo.
   *You'll see:* the promo's full page. On another organization's promo, a line under the title names the
   organization and brand.
2. Use the same buttons the organization has: **Score now**, **+ Add new draft**, **Analyze** / **Re-analyze**,
   **Scoring details** (front-end or back-end, creative code, mail month), **Edit** on the Breakdown, **Add publisher
   and guru**, and under **More**: Details, Documents, Package, Copy lab and **Delete promo**.
3. Console-only extras: **Visibility** (platform admins) under **More → Details**, and a link to **Promo model →
   Duplicates** to merge duplicates.

Tips:
- Your change is saved on the organization's own promo. It shows up for them right away.
- Every change is recorded twice: in the platform audit log and in the organization's **Activity**, marked as made
  from the console.
- **Score now** works exactly as it does for the organization: it takes a few minutes, and older predictions are kept
  as they were. The AI cost is counted on the console, not on the organization.
- To delete another organization's promo (or a market promo), tick the box that names the owner, then click
  **Delete promo**. It is deleted for them too.
- You need Master Brain access to open the Promo Directory and change promos. Support staff cannot.

## Choose who sees a promo (Visibility)

Every promo has a **Visibility**. Platform admins (super admin and admin) can change it; nobody else sees the control.

- **Organization only**: only the organization that owns it.
- **All organizations**: every organization, read-only, with no money (and the copy only if the owner shares it).
- **Platform admins only**: only the console. Even the organization that owns it no longer sees it.

When nobody has chosen, PubCommand picks a **default**: a promo with a creative code, or from a publisher that is not
on PubCommand (for example Brownstone or another competitor), is **All organizations**; a promo of a PubCommand
organization's publication without a creative code is **Organization only**. Promos kept in the console follow the
same rule (they are no longer **Platform admins only** by default); set one to **Platform admins only** yourself if
it should stay in the console. The default updates by itself when the promo's links or codes change.

Visibility is one of the promo's own settings, not a column in the Promo Directory.

1. Open **Promos → Promo Directory** and click the promo.
   *You'll see:* a small line under the title, for example **Visibility: All organizations (default) · Change in settings**.
2. Click **Change in settings** (or open **More** and scroll to **Details**).
   *You'll see:* the **Visibility** dropdown, on any organization's promo.
3. Pick **Organization only**, **All organizations** or **Platform admins only**.
   *You'll see:* the page reloads with **Visibility: …**. It is saved at once; there is no Save button.
4. To go back to the automatic choice, pick **Reset to default (…)**.

Tips:
- **(default)** next to a value means PubCommand chose it; no "(default)" means a platform admin did.
- Every change is recorded in the platform audit log and in the owning organization's **Activity**.
- **All organizations** still needs the **Sharing** switch on, and the owner may opt out in its Settings.

## Make a record for every promo with results

Reporting has same-list results for many creative codes that never got a promo record. The job
**promo-model.results-records** creates one promo for each of them, with no copy yet, so the collection is complete.

1. First a dry run: ask a platform AI agent to run the job with **dryRun** (the MCP `run_job` tool). It lists how many
   promos it would create for each organization and how many would go to the console.
2. Then run it for real from **Usage → Jobs → promo-model.results-records → Run now**.

Each new promo goes to the organization whose publication the code's first letters name (and to that publication's
brand), or to the console when no organization is found (as a market promo for a competitor or affiliate publisher).
Its title is the creative code (the page shows the publication from its link). It has the results, the publisher, publication and gurus, the type
and the mail month, but no copy: its page says **Copy needed: upload or paste the copy**. It is never scored. Running
it again creates nothing new.

## Score every promo that has copy but no prediction

Many promos came in with their copy but were never scored. The job **promo-model.score-unscored** scores all of them,
a few at a time, until none are left or it reaches its spending limit ($150 a run unless a platform admin changes it).

1. First a dry run: ask a platform AI agent to run the job with **dryRun** (the MCP `run_job` tool). It tells you how
   many promos it would score for each organization and what that should cost.
2. Then start it from **Usage → Jobs → promo-model.score-unscored → Run now**. It scores the first 10 promos.
3. It carries on by itself every 10 minutes, 10 promos at a time. Open the job on **Usage → Jobs** to see how many are
   scored, which failed and why, how many are left and what it has cost so far.

These promos have already mailed, so they are scored as **backtests**: they show the "backtest, not pre-mail" label and
never count in Tracking. A promo that already has a prediction is never scored again. If it stops at the spending limit,
click **Run now** again to start a new run with a fresh limit.

## Refresh promo Brain notes

Each analysed promo has notes in the Brain (its review, its facts and its copy). They name the promo's publisher,
publication and gurus from **Publications**. When you change a promo's links (for example with **Save links** on the
promo, or **Link** under Publications → Unlinked promo fields), its notes are refreshed by themselves a moment later.
To refresh all of them at once, for example after a big clean-up in Publications:

1. First a dry run: ask a platform AI agent to run the job **promo-model.reteach-notes** with **dryRun** (the MCP
   `run_job` tool). It tells you how many notes would change. Nothing is written.
2. Go to **Usage → Jobs → promo-model.reteach-notes** and click **Run now**.
3. Open the run to see the counts: notes changed, unchanged, and kept because someone edited them.

It uses the analysis already saved, so it costs nothing (no AI) and does not re-score anything. Notes someone edited
by hand in the Brain are left as they are. It also runs by itself once a week.

## Turn sharing between organizations on or off

The **Sharing** tab decides whether organizations can see other organizations' promos that are set to **All
organizations** (listed in their Promo Directory with the owner's name). It is on by default.

1. Click **Promo Model → Sharing**.
2. Tick or untick **Organizations can see other organizations' promos** and click **Save**. Only platform admins can
   change it; it is recorded in the audit log.

Each organization can also opt out in its own **Settings → General → Promo sharing**, and choose whether to include
the copy. A promo is shared only when its visibility is All organizations and both switches are on. Shared promos
never show revenue or other money.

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

## See how the model works

1. Open **Promos** → **Promo Model**. At the top of the **Tracking** tab is **How the model works**. It is open the first time you visit and folded away after that: click the heading to open or close it. Tap an **ⓘ** to see the technical name behind a plain label.
2. The **diagram** shows each step, from the promo's copy to its grade, and what happens after it mails. The yellow dashed box is the **blind zone**: the AI readers there only ever see the copy, never sales or results.
3. **Latest results** shows each model version's score on the five-period test: the model is trained on older promos and tested on newer ones, five times. The small print under the table says where each number comes from.
4. **Live so far** shows how the model is doing on promos scored before they mailed. Below 30 promos it says **Not enough yet**.
5. **What it is made of** lists each part of the score, how much it counts, and how many answers or traits feed it. Counts always name the model version, for example **58 counted traits (v1.2)**, and the diagram shows the same numbers.

**What does +0.62 mean?** Rank the promos by the model's score and by how they really sold: the two lists mostly agree. 0 would be a coin toss and +1 perfect. At +0.62 the model picks the better seller of two promos about 7 times in 10.

## Test other AI models (Playground)

The **Playground** tab lets you try other AI models (Claude, Gemini, GPT, DeepSeek) as the model's readers and see whether the predictions would get better. It costs money (OpenRouter), so it works in two stages.

1. Open **Promos** → **Promo Model** → **Playground**. Click **How it works ›** under the first line for the details (how many promos have copy and a result, the test, the cost).
2. Under **Reader for each part**, pick a model for each reading, or **Keep the production readers' stored answers** to leave that part as it is (free).
3. Leave **Screen first** ticked for a cheap first look: about 20 promos, one run. It only tells you how closely the new model answers like the current one. It does not say anything about sales: 20 promos are too few.
4. To test for real, untick **Screen first**. The **full test** uses every promo, reads each one twice and runs the five-period test. Only this number counts.
5. Check the **estimated cost** (both stages are shown next to the checkbox). Click **Review and run**, then **Run for about $…** to confirm.
6. The run reads in the background. Come back later: screening runs appear under **Screening runs**, full tests under **Leaderboard: full tests**. Tap or hover an **ⓘ** for what a column means (tap anywhere else or press Escape to close it).

**The four readings.** Every promo is read in four parts. The tables use short names:

- **Full** = Full reading (50 questions about the whole promo)
- **Second** = Second reading (timing & learned questions)
- **Opening** = Opening reading (the first ~170 words)
- **Judge** = Head-to-head judge (puts promos sent to the same lists in order)

**How to read Screening runs.** The **How to read this** box above the table explains it (it is open the first time; click it to open it again).

1. Screening mainly checks whether a model answers our questions the way our current reader (Claude Opus 5.5) does.
2. Find the row marked **Current reader (yardstick)**. Even our current reader, asked again, does not match its own earlier answers perfectly (for example about 0.65 on the full reading). That is as close as any model can be expected to get.
3. **Agrees with our current reader** shows a bar and a word for each reading, compared with the yardstick: **High** (green) = within 0.05 of the yardstick or better, **Medium** (amber) = up to 0.20 lower, **Low** (red) = much lower. The number is in brackets, and hover shows a full sentence such as "Full reading: High (0.65), 71% identical answers".
4. A model rated **High** could replace the current reader. A **Low** model answers differently: not necessarily worse, but riskier.
5. **Judge agrees with current** is the same for the head-to-head judge.
6. **Consistency (2 runs)** shows "— (screening runs once)": only the full test reads each promo twice.
7. **Matches real results** is a rough check against real sales. It uses only the screened promos that already have a measured result, scores them with the current model (its weights are not changed), and checks whether their order matches how they really sold: +1 = the same order, 0 = a coin toss. It reads like **0.41 (n=18)**: the number, then how many promos it used. Under it is the current reader's number on the same promos. Tap the **ⓘ** for the likely range. It is greyed out when fewer than 15 promos have a result.
   Rough: 20 promos is too few to trust, and these promos helped train the model, so numbers run high. Use it to spot a clearly worse reader, not to pick a winner. The Full test is the real measure.
8. **Cost / promo** and **Seconds per reading** are what OpenRouter actually charged and took.
9. For a promising, cheaper model, click **Run the full test with this reader**.

**How to read the Leaderboard (full tests).** This is the real test of whether a model predicts sales better.

- **Predicts real results (five-period test)** is the main number. It runs from 0 (a coin toss) to +1 (promos in exactly the order they sold), e.g. **+0.61**. FE and BE are front-end and back-end promos.
- **Change vs current** is this run minus the current reader on the same promos. Green is better, red is worse, and grey **within noise** (under 0.05) means no real difference.
- **Copy only** shows the same for the part of the score that comes from the promo's words alone. **Predicts real results by reading** shows each reading on its own.
- **Consistency (2 runs)** shows how closely the two readings of the same promo agree. Higher is steadier.
- On a phone each run is a card.

**Limits.** Each run may spend at most $50 and the whole Playground $50 a month. A platform admin can raise either (the cap box on the form, and **Monthly playground budget** at the bottom). If a run would go over its cap, it stops before the next reading and shows **Stopped at the cap**. Under the form, **Key in use** names the OpenRouter key the readings are paid with (never the key itself). One full pass of a top model over all 158 scripts is about 2M input tokens, about $30–35; two runs need about $70, so a full test of a top model needs an admin.

**Reading the results.** A difference under 0.05 is shown grey as **within noise**: it means nothing. A run is marked **beats current reader** only when it is more than 0.05 better and wins on at least 4 of the 5 periods. The page also counts how many reader combinations have been tried: the more you try, the more likely one looks good by luck.

**New models to try** lists models that appeared on OpenRouter since last week, with prices. Click **Test it** to fill the form with that model. Nothing is ever tested or switched automatically: changing the readers the real predictions use is a separate admin decision.

## Tips

- The page shows result ranks and correlations only, never revenue.
- A promo scored after it started selling is marked late and never counts.
- Re-runs (promos that first sold more than 60 days after their mail month) are counted apart.
- Only **pre-mail** predictions (made before the promo mailed) are checked. **Backtests** (old promos, promos already selling, iSpy or Intel promos) are shown as a count under Coverage and never change the numbers.
- If you edit one of the Promo model notes in the Master Brain, the monthly update keeps your version.

## Common questions

**Why does it say "Not enough yet"?** The model needs at least 30 promos that were scored before mailing and have 30 days of results. Until then any number would be luck.

**Why did Fill promo record skip some promos?** Copies of promos that the console keeps from other organizations are skipped on purpose; they will be joined to their originals later. Promos with no text are skipped too.

**Why does an organization no longer see one of its own promos?** A platform admin set it to **Platform admins only**. Pick another visibility (or **Reset to default**) to show it again.

**Is the old "sent" rule still used?** No. Whether a promo has mailed no longer decides who sees it; its visibility does.

**Will scoring old promos change their existing predictions?** No. Predictions are frozen. The job only scores promos
that have no prediction for their current copy.

**Can a merge be undone?** Not with a button. Every decision is in the audit log with everything that moved, so an admin can reverse it by hand.

**Do the AI readers see these notes or rules?** No. The readers only ever see the promo's copy, its launch month and its offer type. The same is true in the Playground.

**Why does the Playground test on older promos only?** It trains the model on promos launched before each of five dates and tests it on the ones after, the same test every other model number uses. Testing on the promos the model was trained on would make a reader look better than it is.

**Can I switch the real readers from the Playground?** No. The page only shows a proposal when a model clearly wins; switching is a separate admin change.
