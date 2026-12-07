---
title: Get a copy review of a promo with Promo Analyzer
app: promo-studio
category: Apps
audience: platform-wide
order: 40
summary: Everything about promos sits under Promos in the left menu. Promo Directory finds any promo (yours or other publishers'). Promo Analyzer uploads a sales letter, video script or webinar script, writes a full review and predicts, blind, how well it will pull (Low, Middle or High). Promo Model shows how well those predictions have worked.
---

# Get a copy review of a promo with Promo Analyzer

**Who it's for:** copywriters, editors, marketers · **Where:** left menu → **Promos**

Click **Promos** in the left menu to open it. It has three items underneath:

- **Promo Directory**: every promo in one table (`/promo-studio`).
- **Promo Analyzer**: upload and score a promo, plus the tools: **Copy lab**, **Performance**, **Lessons**, **Publishers & gurus**, **Bulk re-analyze** and **Training library** (`/promo-studio/new`).
- **Promo Model**: what the prediction is, how well it has worked, and how it is doing for your organization (`/promo-studio/model`).

> **Words to know**
> - **Promo**: a sales piece: sales letter, VSL (video sales letter) or webinar script.
> - **Promo / creative code**: your internal code for a promo. It links the promo to its sales. Its first three letters are the product (for example TPU).
> - **Front-end / back-end**: a low-price offer to new readers, or a higher-price offer mostly to existing customers.
> - **Pull**: how well a promo sold compared with other promos sent to the same lists.
> - **Lessons**: notes about what worked and what didn't, kept for reference. They don't change reviews or predictions.
> - **Pre-mail prediction**: a prediction made before the promo mails. Only these are used to check how good the model is. Anything else (an old promo, one already selling, one brought in from iSpy or Intel) is a **backtest**.

## Find a promo in the Promo Directory

The **Promo Directory** is the first page you see when you open **Promos**. It is a table with one row per promo. Under each title, **Brand:** is the brand of the promo's publication (from Publications), for example **Brand: Paradigm Press**. On a phone, each promo is a card instead: the title on top, then **Brand:** and the guru, then publication and code, type and mail date, with the tier and prediction on the right. Tap a card to open it.

1. In the left menu, click **Promos** → **Promo Directory**.
   *You'll see:* **Promo Directory** at the top and a filter bar right above the table.
2. In the filter bar, pick one of the two tabs:
   - **Promos**: every promo of your organization, from all its brands (for example both Monument Traders Alliance and The Oxford Club), every promo of **your own publications** that the PubCommand team captured for you (for example a VidRipper capture made in the admin console), the promos other organizations on PubCommand share with everyone, **and** the market promos (below), all in one list. Other organizations' promos have a small **eye** icon next to the title and open read-only (see below). If you can only work in one brand, you only see that brand of your own promos.
   - **Market**: only the market promos: promos the PubCommand team captured (for example with VidRipper in the admin console), read-only.
   To see only your own promos, click **Ours only** (click it again to see everything).
3. Type in the search box to find a title, publisher, guru or code.
4. Narrow the list with the drop-downs: **All brands** (when your organization has more than one), **All publishers**, **All publications**, **All gurus**, **Any type** (Front-end or Back-end), **Any tier**, **Any prediction**, **Copy: any** (**Has copy** or **Missing copy**), and the **Mailed … to …** months. Choose how to sort (**Newest mail date**, **Oldest mail date**, **Title A–Z**, **Best tier first**). Click **Apply**.
   The publisher, publication and guru lists work together: pick a publisher and the other two only show that publisher's publications and gurus. Pick a publication and its publisher is chosen for you, and only its gurus are left. Pick a guru and only that guru's publications are left.
5. Each filter you use shows as a small chip under the bar. Click a chip's **×** to remove that filter, or **Clear filters** to remove them all.
6. Click any row to open that promo's page with all its tabs. A promo of another of your brands opens in that brand (the brand switcher at the top changes to it).

What the columns mean:
- **Promo**: the title, with **Brand:** and the brand's name underneath, then the guru(s). **Copy needed** in orange means the promo has results but no copy yet.
- A small **lock** next to a title means only your organization can see that promo; no other organization can. A small **eye** in the same place means it is another organization's promo: you can look at it but not change it. Hover over the icon to see what it means.
- **Publisher**, **Pub** (the publication code, like TPU) and **Creative code**. Publisher, publication and gurus come from the **Publications** list that PubCommand admins keep. Grey, slanted text means the promo is not linked to that list yet.
- **Publication type**: the type of the promo's publication, like **Front-end**, **Back-end** or **Pro**. It comes from the promo's publication. Hover over it to see where it came from. (What the analysis calls the offer, like "Mega-Bundle VSL", is not the type: you see it on the promo's page as **Format**.)
- **Mail date**: the month it first mailed, like "Mar 2025", from **Reporting** (the earliest mail date of the promo's creative code). Only the first mail date shows here; the promo's page says if it was mailed again. A grey, slanted date means Reporting has no mail date yet: **planned** is the planned mail month someone typed in, **approx.** is an older rough date.
- **Tier**: how the promo really sold compared with other promos sent to the same lists: **Top 10%**, **Upper**, **Middle**, **Lower** or **Bottom 10%**. **Pending** means there is no result yet: the tier comes from the first 30 days of sales in Reporting. Hover **Pending** to see the day the tier will be assigned (30 days after the first sale). **Not graded** means its publication type (like Pro) is not graded.
- **Predicted**: the Promo Model's band (**High**, **Middle** or **Low**). **backtest** next to it means it was scored after the promo mailed, so it is not a real forecast.

Tips:
- The table shows 50 promos a page. Use **Next →** and **← Previous** at the bottom.
- Click the **Promo**, **Mail date** or **Tier** column heading to sort by it. Click **Mail date** again to flip the order.
- The directory never shows revenue or orders.

## Analyze a promo

1. In the left menu, click **Promos** → **Promo Analyzer** (or **+ Upload promo**, top right of the Promo Directory). The **Upload & score** tab opens.
   *You'll see:* the **Analyze a promo** page.

2. Add the promo one of two ways:
   - **Promo file**: a Word (.docx) or PDF file up to 50 MB. Scanned PDFs work too.
   - **…or paste the copy** into the box.
3. Fill in **Publisher and guru (required)**. Every new promo needs both:
   - Pick the **Publication** if you know it: its **Publisher** is filled in for you, and so is its editor when it has
     only one.
   - Or pick the **Publisher** first, then tick at least one guru under **Gurus** (use **Search gurus** to find one).
   - Missing a publisher or guru in the lists? Ask a PubCommand admin to add it under **Publications**.
   *You'll see:* a message if you click **Upload and analyze** without a publisher or a guru. Nothing is saved until
   both are chosen, and your file and pasted copy stay in the form.
4. Optional but helpful:
   - **Title**.
   - **Creative code** (just under the publication), exactly as in Reporting, like `TPU UNICORN - 1`. Pick a publication first and its creative codes from Reporting show up as suggestions while you type. The code links the promo to its sales: its results and its **Mail date** then come from Reporting by themselves.
   - **Front-end or back-end**, and the **Planned mail month**. The prediction needs front-end or back-end (or the promo type), and uses the mail month to judge timing.
   - **Details**: price, promo type and status. Leave blanks and the AI fills them in. The publisher, publication and
     gurus are only the ones you picked in step 3: there are no text boxes for them.
5. Click **Upload and analyze**.
   *You'll see:* the review being written live: headline and the 4 U's, outline, the 16-Word Sales Letter, offer, tease and promo facts.
6. When the review is done, the **prediction** starts by itself if you filled in the **Planned mail month**. It takes a few minutes. Without a planned month, or for an older promo, click **Score now** on the promo page when you want one.

You can close the tab. The review and the prediction finish anyway and appear in the **Promo Directory**.

## Read the prediction

The **Predicted pull** strip, right under the promo's headline, shows:
- a **letter grade** (A+ to D) on the left: the easy way to read it. A means the top third, B the middle third, C or D the bottom third. Click **Details** under the strip to see this again under **Grades**;
- the band: **Low**, **Middle** or **High**, and the percentile within front-end or within back-end promos;
- its three parts as big numbers: **Copy** (blind AI readings of the copy plus counted traits), **Product avg** (how this product's earlier promos pulled) and **Head-to-head** (the AI judge ranking it against the product's earlier promos). Tap the ⓘ next to a part to read how it was worked out;
- when it was scored, and whether it was scored before mailing. A promo scored after its first sale is marked **late** and is not used to check the model.
- **backtest, not pre-mail**: the promo was scored after it mailed, from old copy, or without a future mail month. You still see its prediction, but it is not used to check the model. Only pre-mail predictions use a web search to judge how timely the promo is.

About 30 days after the promo mails, the strip adds the **Actual result**, read the same way as the prediction: a grade and a percentile, like **B · 55th percentile**. Point at it to see the raw pull rank. It also says whether the promo landed in its band. A promo that first sold more than 60 days after its mail month is marked **Re-run**: re-runs pull worse for reasons the copy can't fix.

The prediction never sees sales, titles or codes. A new product, or one with fewer than 3 earlier promos, gets a prediction from the copy only.

**Low confidence (copy only).** When a promo is scored on its copy alone, the strip shows a yellow **low confidence · copy only** label (tap its ⓘ for the full note) and a range instead of one number, for example **likely 62nd–97th percentile** (the single number is still shown as the "point estimate"). The range says where test promos that the copy scored about the same actually landed: two in three of them fell inside it. Copy alone is the model's weakest case, so read the range, not the single number.

**How this was analyzed.** Click **Details: grades and how this was analyzed** under the strip. A small box names the **Promo Analyzer model** that made the prediction (for example **Promo Model v1**) and the **LLMs** (AI models) used for each part, for example "Claude Opus 5.5 (readers, head-to-head judge), Claude Opus 5.5 (vision transcription)". The **Review** tab has the same box for the written copy review.

If you can edit promos and the AI is not set up, the strip says so in one short line.

## The promo page

Open any promo to see its record page.

- **Top:** the promo's own eyebrow, headline and subhead, then the **Predicted pull** strip across the page: the grade, the band (Low, Middle or High), its percentile among front-end or back-end promos, and three parts (Copy, Product avg, Head-to-head). The longer explanations are behind the ⓘ buttons and under **Details**. "Blind · frozen" means it was scored before mailing and never changes. After about 30 days the strip adds the **actual result** as a grade and percentile too, and whether it landed in its band. The Promo Directory shows both grades (Results and Predicted columns). The Promo Model's prediction is the only grade at the top of the page; older spreadsheet results (like "Middle 35%") are under **Results → Real-world results**.
- **The strip under it** shows every draft and version, oldest to newest. Click one to see its factors.
- **Tabs:** **Breakdown** (what the promo is: big idea, mechanism, expert, offer, guarantee, tease), **Copy factors**, **Review** (the written copy review), **Versions & drafts**, **Results** and **More**.
- **Download buttons** (top right): **Analysis (Word)** is the copy review as a Word document. **Original file** downloads the file you uploaded (the PDF or Word file; a pasted promo has none). **Transcript (Word)** downloads the promo's copy as a Word document with its headline on top (eyebrow, headline and subhead), plus its publisher, publication and creative code. The same buttons are at the top of **More → Copy**. A promo captured with VidRipper also plays its video there, above the transcript.
- **More** holds the rest, one section under the other: **Documents** (the original file and supporting files), **Package**, **Copy**, **Details**, **Training (read-only)** and **History**. Click a section name at the top of More to jump to it. Old links to those tabs still work.

### Add a new draft

1. Click **+ Add new draft**.
2. Choose **Upload** (Word, PDF, scanned pages, page images or screenshots) or **Paste**.
3. Fill in **Label**, **What changed** and **Planned mail month**.
4. Pick one: **Score it and compare with the current version**, **Open in Copy lab with other drafts** or **Just save the draft**.
5. Click **Add draft**. It's saved as a new version of the same promo, never a separate promo.

Scoring takes about 3 minutes. The card shows progress ("Reading the copy… 2 of 4") and refreshes by itself. If other promos are being scored at the same moment, it waits its turn ("Waiting for other promos to finish scoring"). If nothing has been scored yet, click **Score now**. **Score now** is also the way to score the same copy again.

### Copy factors

**Copy factors** first shows only the factors that **held** in testing: more of them went with better pull (▲) or worse pull (▼) within the same product, on promos the model had not seen. That is a pattern, not a promise: only a split test shows that changing a script raises pull. Front-end promos show 15 of these, back-end promos 20 (5 more rules hold only on back-end promos).

1. Read the held factors. Each shows its strength (three bars), yes/no or a count.
2. Tap or point at **ⓘ** next to any factor. It says what the AI reader is asked about it, and the evidence, for example "Held: +0.33 within the same product", or "Counts toward the score; not tested on its own."
3. Click **Show all inputs (N)** to open every other answer and count the model reads (about 160 in all). They all count toward the score, but none of them held on its own. Offer, guarantee, call to action, testimonials and track record are here: in testing they did not separate stronger from weaker promos of the same product. (One exception stays in the held list on back-end promos: a guarantee that promises a number of winning trades went with worse pull.)
4. Click **Gaps vs top third** for the to-do list of your next draft: held factors where this version is below its product's best third of promos. This button only appears when the product has enough earlier promos to compare with.

### Set the publisher, publication and gurus

The publisher, publication and gurus of a promo come from one shared list, **Publications**, so every promo uses the same names and pub codes.

1. Open the promo. On the **Breakdown** tab, find the **Publisher, publication and gurus** box. (Or click **Link to Publications** at the top of the page.)
2. Click **Change**.
3. Pick the **Publisher**. The **Publication** list then shows only that publisher's publications.
4. Pick the **Publication**. Its publisher is filled in for you, and the gurus below are its gurus.
5. Tick the **Gurus**. If the publication has just one guru, you can leave them all unticked: it is added for you.
6. Click **Save links**.

Tips:
- Can't find it? Type part of the name or the pub code in **Search the registry** and click **Show choices**.
- If a publisher, publication or guru is missing from the lists, ask a PubCommand admin to add it under **Publications**. You can't add a new one from a promo, so there are never two copies of the same publication.
- Grey, slanted text is what was typed on the promo before. It is kept so nothing is lost, but it is not used until the promo is linked.

### Front-end or back-end

Next to the type at the top of the promo you see where it came from:
- **from publication**: the promo's publication says it is a front-end or back-end publication. This is the usual case.
- **set by staff**: someone picked it on the promo.
- **from promo type**: the promo type picked when it was uploaded.
- **Jev guess**: nothing else said, so PubCommand guessed from the copy.

To override it, open **Versions & drafts**, pick **Front-end** or **Back-end** under **Front-end or back-end** and click **Save scoring details**. Pick **Automatic** to go back to the publication's choice.

### Add publisher and guru (older promos)

Older promos may have no publisher or guru yet. Their page shows a yellow **Add publisher and guru** box. You can still
open and edit the promo as usual.

1. Click **Add publisher and guru** in the yellow box.
   *You'll see:* the **Publisher, publication and gurus** pickers on the **Breakdown** tab.
2. Pick the publication (or the publisher), tick the guru(s) and click **Save links**.
   *You'll see:* **Publisher, publication and gurus saved.** and the yellow box is gone.

### Change the publisher, publication or gurus

These come from the **Publications** list, so they are never typed. **More → Details** has no Publisher, Guru(s) or
Product boxes; it links to the right place instead.

1. Open the promo and click the **Breakdown** tab (or **change them on the Breakdown tab** under **More → Details**).
2. In the **Publisher, publication and gurus** box, click **Change**.
3. Pick the publication (or the publisher), tick the guru(s) and click **Save links**.

### Fix the breakdown

On **Breakdown**, click **Edit**, correct the fields and click **Save breakdown**. Your corrections are kept; the review won't overwrite them.

## See other organizations' promos

Other organizations on PubCommand share some of their promos with everyone, so you can learn from them. You only see
promos shown to all organizations, and never their revenue, orders or any other money.

1. In the left menu, click **Promos** → **Promo Directory**.
2. They are already in the list, marked with a small **eye** icon next to the title. Click **Ours only** to hide them.
3. Search and filter the same way as for your own promos.
4. Click a promo to open its read-only page. The top shows the organization's name and **read-only** (or **Captured by the PubCommand team · read-only** for a promo our team captured, for example with VidRipper).
   *You'll see:* an **At a glance** box with the publisher, publication, guru, creative code, type, **Mail date**, the real
   **Result** (grade and tier) and the **Predicted** grade, and, when the promo has sales in Reporting, a **Real-world
   results** box with its grade, percentile, lists, mail dates and first and last sale (never orders or revenue). If the other organization shares its copy, the page also shows
   the headline, the **Breakdown**, **Copy factors** and **Versions & drafts**, and **Watch the video** for a promo captured from a video. If not, it says so.

Good to know:
- They are in the same list as your own promos. Click **Ours only** to hide them.
- Which promos show here: by default, promos with a creative code, promos captured from public mail (VidRipper videos, Intel emails and iSpy promos sent to Promo Analyzer) and promos of publishers that are not on PubCommand. Another promo of a PubCommand organization's publication without a creative code stays with its organization. PubCommand's platform admins can change this for any promo.

- You can't edit, add drafts to or score another organization's promo.
- If you never see other organizations' promos, PubCommand has sharing turned off for now.
- Your organization admin decides whether your own promos are shared at all: **Settings → General → Promo sharing**.

## See a promo's real results (from Reporting)

Results come straight from **Reporting**, PubCommand's copy of the daily sales. You don't import anything.

1. Open the promo and click the **Results** tab.
   *You'll see:* **Real-world results · From Reporting** with:
   - the grade and percentile, like **A- · Upper**: how it sold against promos sent to the same lists;
   - **Orders, first 30 days** and **Revenue, first 30 days**, and **Orders, all time** and **Revenue, all time** (every sale so far). Only your organization sees these;
   - **Lists**, **Mail date**, **First sale** and **Last sale**, and **Mailed again** when it went out again later.
2. No results? The promo needs its creative code. Type it in **Add creative code** on the Results tab (or click **Add
   creative code** at the top of the page) and click **Add creative code**. Results and the Mail date appear by themselves.

Good to know:
- The code is matched like Reporting does: spaces, dashes and capital letters don't matter (`TPU UNICORN - 1` = `tpu unicorn 1`).
- The grade appears about 30 days after the promo mails, once it has sold on at least 3 lists.
- The top of the promo page shows the **Mail date** from Reporting. Without Reporting data it says **Planned mail date** or **Approx. mail date (no Reporting data)**.
- A promo with no sales in Reporting can still use results imported on the **Performance** page (your own sheet). Organizations whose publications report through Reporting see "Not needed: results come from Reporting" there.

## Add the copy to a promo that has results but no copy

Some promos have real results from Reporting but nobody has uploaded their copy yet. Their page shows a yellow box:
**Copy needed: upload or paste the copy**, with the promo's real result when there is one.

1. Open the promo (in the Promo Directory, pick **Missing copy** under **Copy: any** to list them all).
2. In the yellow box, click **+ Add new draft**.
3. Upload the Word or PDF file, or click **Paste** and paste the copy.
4. Choose what happens next (**Just save the draft** is fine) and save. The yellow box goes away.

If the real promo comes in another way, for example from VidRipper, a promo email or an upload, with the same creative
code, you don't need to do anything. The "copy needed" promo joins the real one by itself, and its results come along.
Spaces and dashes in the code don't matter (`SEIELONAUG-1` and `SEI ELON AUG - 1` are the same code). If the real promo
belongs to another organization, the pair goes to the PubCommand team to check instead.

## Browse market promos

"Market promos" are promos the PubCommand team captured itself (for example with VidRipper in the admin console),
rather than promos made inside an organization. Every organization can read them, like a shared swipe file, and they
are in the normal **Promos** list too. You can't change them. A captured promo of one of **your** publications is
yours: it is in your **Promos** list and your wiki even when it is not shared with everyone.

1. In the left menu, click **Promos** → **Promo Directory**.
2. In the filter bar, click **Market**. (Click **Our promos** to go back to your own promos.)
3. Type in the search box to find a title, publisher, guru or code. Pick **Front-end** or **Back-end** under **Any type** to show only that kind, then click **Apply**.
4. Click a promo to open it. The top says **Captured by the PubCommand team from another company's marketing · read-only**.
5. Captured from a video? Click **Watch the video** to play it.
6. Read its headline, the predicted pull, the **Breakdown**, **Copy factors** and **Versions & drafts**.

Tips:
- Market promos never show sales, orders or revenue.
- If the same promo was saved twice, the copies are combined and you only see one.



Use **Copy lab** when you have two to five versions of the copy for the same product (different leads, headlines or whole drafts) and want to know which to split-test first.

1. Click **Promos** → **Promo Analyzer**, then the **Copy lab** tab above the page.
2. Click **New comparison**.
3. Give it a **Name**, type the **Product code** (like TPU), choose **Front-end or back-end**, and add the **Planned mail month** if you know it.
4. For each variant, type a **label** and click **Paste** or **Upload** (Word, PDF, scanned pages or screenshots). Click **+ Add a variant** for more, up to five.
5. Click **Compare variants**. It takes a few minutes; the page shows what it is doing and refreshes by itself.
6. Read the result: the variants in order, each with a band (High, Middle or Low) and the three answers that set it apart (▲ helps, ▼ hurts). **The answers side by side** shows why.
7. When your split test finishes, pick the winner and click **Record split-test winner**.

From a promo, **+ Add new draft** → **Open in Copy lab with other drafts** saves the draft and opens a new comparison with the promo's current version and the draft already filled in.

Tips:
- **Too close to call** means the two rankings (done in a different order each time) disagreed on the best one. Test the top two.
- Within one product the ranking matches real results only loosely (about +0.3). It tells you what to test first, not who wins.
- Recording winners teaches the next model, and the list shows how often the tool's top pick won.

## Results and training

You no longer type scores. Real results come from sales automatically, and **More → Training (read-only)** shows any scores entered before as history.

**Lessons** no longer shape reviews or predictions. They are kept as history and reference. What the model learns from real results lives in the Master Brain under **Promo model** rules (platform staff see it in the console).

Everything you teach also goes into your brand's **Brain**.

## See how good the predictions are (Promo Model)

1. In the left menu, click **Promos** → **Promo Model**.
2. **What it predicts** and **How well it has worked** explain the prediction in plain words. In testing it matched real results at about +0.62 (on a scale from −1 to +1) on 158 promos it had never seen.
3. **Your tracking** shows your own numbers: how many promos were predicted before mailing, how many are backtests (scored after mailing, never used to judge the model), and how many have their 30-day results.
4. **Average result rank by predicted band** appears once 30 of your promos predicted before mailing have results. Until then it says **Not enough yet**. Promos called **High** should do better on average than promos called **Low**.
5. **What held up** lists the copy advice that matched real results in testing.

The page is read-only and never shows revenue or orders.

**Why does one prediction say "model v1" and a newer one "model v1.2"?** Since 1 December 2026 new promos are scored with model **v1.2**. Most promos are videos, read as transcripts, so v1.2 no longer looks at things that only show how the transcript was typed (capital letters, bullets, "…", line breaks, sentence length). It tested just as well. Predictions made earlier keep **v1** and never change. **Score now** adds a new v1.2 prediction next to the old one.

## Other tabs

These are tabs at the top of **Promo Analyzer**:

- **Upload & score**: upload a promo and get its review and prediction.

- **Copy lab**: rank drafts for the same product before you split-test them.
- **Performance**: how analyzed promos did.
- **Lessons**: earlier lessons, kept as history and reference.
- **Publishers & gurus**: the publishers and gurus your promos are linked to (see below).
- **Bulk re-analyze**: run reviews again on many promos.
- **Training library**: examples the analyzer learns from. When you add an example, type its publication's name or pub
  code in **Publication (optional)**: if it is in **Publications**, the example is linked to it and shows its official name.

## See your publishers and gurus

The **Publishers & gurus** tab shows the official list of publishers and gurus (from **Publications**) and how many of your promos are linked to each one.

1. Click **Promos** in the left menu, then **Promo Analyzer**.
2. Click the **Publishers & gurus** tab at the top.
3. Click a publisher or guru to open the **Promo Directory** showing only its promos.
4. Click **Show all** to also see publishers and gurus with no promos yet.

**Tips**

- You can't rename or merge names here. Names are kept in one place: ask your platform admin to change them in **Publications**. The new name then shows everywhere.
- A promo still showing an old typed name is not linked yet. Open the promo and use **Add publisher and guru** (or ask an admin).

**Common questions**

**Where did renaming and hiding names go?** That page was removed. Every promo now uses the one official name from Publications, so there is nothing to fix per brand.

**Why is a guru missing?** Support staff who only help on a publication (contributors) are not listed. Only editors are.

## Good to know

- **Where is the file I uploaded?** On the promo's page, press **Original file** at the top right. For a video, the **Transcript (Word)** button gives you the transcript with the page's headline on top.

- PDFs are read with their design. Word files and pasted copy are read as words only.
- It knows your brand, publications and editors from Publication Setup.

## Troubleshooting

| What's happening | What to do |
| --- | --- |
| "Set front-end or back-end (or the promo type) first." | Link the promo to its publication (see **Set the publisher, publication and gurus**): the publication says front-end or back-end. PubCommand also tries to tell from the copy. When it can't tell for sure, open **Versions & drafts**, choose front-end or back-end, then click **Score now**. |
| My file was refused | Use .docx or .pdf, up to 50 MB. Or paste the text. |
| The review is still running | Long promos take a few minutes. You can leave and come back. |
| There is no prediction | Link the promo's publication, or set **Front-end or back-end**, and click **Score now**. The AI key must be set. |
| The publisher or guru is grey and slanted | The promo is not linked to the Publications list yet. Click **Link to Publications** and pick it. |
| The prediction says "copy only" | The product has fewer than 3 earlier promos, or the promo has no creative code. Add the creative code if you have one. Read the range it shows, not the single number. |
| There is no "Gaps vs top third" button | The product has too few earlier promos to compare with, so there is no fair top third yet. |
