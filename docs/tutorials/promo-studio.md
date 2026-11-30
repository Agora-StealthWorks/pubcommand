---
title: Get a copy review of a promo with Promo Analyzer
app: promo-studio
category: Apps
audience: platform-wide
order: 40
summary: Upload a sales letter, video script or webinar script, get a full written review, and see a blind prediction of how well it will pull (Low, Middle or High). Add new drafts and score them before you mail.
---

# Get a copy review of a promo with Promo Analyzer

**Who it's for:** copywriters, editors, marketers · **Where:** left menu → **Promo Analyzer** (`/promo-studio`)

> **Words to know**
> - **Promo**: a sales piece: sales letter, VSL (video sales letter) or webinar script.
> - **Promo / creative code**: your internal code for a promo. It links the promo to its sales. Its first three letters are the product (for example TPU).
> - **Front-end / back-end**: a low-price offer to new readers, or a higher-price offer mostly to existing customers.
> - **Pull**: how well a promo sold compared with other promos sent to the same lists.
> - **Lessons**: notes about what worked and what didn't, kept for reference. They don't change reviews or predictions.
> - **Pre-mail prediction**: a prediction made before the promo mails. Only these are used to check how good the model is. Anything else (an old promo, one already selling, one brought in from iSpy or Intel) is a **backtest**.

## Analyze a promo

1. Open **Promo Analyzer** in the left menu.
   *You'll see:* **Analyze a promo** on the right and **Past reviews** on the left.

2. Add the promo one of two ways:
   - **Promo file**: a Word (.docx) or PDF file up to 50 MB. Scanned PDFs work too.
   - **…or paste the copy** into the box.
3. Optional but helpful:
   - **Title**.
   - **Approx. date it started running**, so the AI knows when it ran.
   - **Promo / creative code**, to link it to its sales and its product.
   - **Front-end or back-end**, and the **Planned mail month**. The prediction needs front-end or back-end (or the promo type), and uses the mail month to judge timing.
   - **Details**: publisher, guru(s), product, price, promo type and status. Leave blanks and the AI fills them in.
4. Click **Upload and analyze**.
   *You'll see:* the review being written live: headline and the 4 U's, outline, the 16-Word Sales Letter, offer, tease and promo facts.
5. When the review is done, the **prediction** starts by itself if you filled in the **Planned mail month**. It takes a few minutes. Without a planned month, or for an older promo, click **Score now** on the promo page when you want one.

You can close the tab. The review and the prediction finish anyway and appear under **Past reviews**.

## Read the prediction

The **Prediction** card shows:
- the band: **Low**, **Middle** or **High**, and the percentile within front-end or back-end;
- its three parts: **Copy** (blind AI readings of the copy plus counted traits), **Product average** (how this product's earlier promos pulled) and **Head-to-head** (the AI judge ranking it against the product's earlier promos);
- when it was scored, and whether it was scored before mailing. A promo scored after its first sale is marked **late** and is not used to check the model.
- **backtest, not pre-mail**: the promo was scored after it mailed, from old copy, or without a future mail month. You still see its prediction, but it is not used to check the model. Only pre-mail predictions use a web search to judge how timely the promo is.

About 30 days after the promo mails, the card adds the **Result**: how it really pulled and whether it landed in its band.

The prediction never sees sales, titles or codes. A new product, or one with fewer than 3 earlier promos, gets a prediction from the copy only.

## The promo page

Open any promo to see its record page.

- **Top:** the promo's own eyebrow, headline and subhead, next to the **Predicted pull** card: the band (Low, Middle or High), its percentile among front-end or back-end promos, and three parts (Copy, Product avg, Head-to-head). "Blind · frozen" means it was scored before mailing and never changes. After about 30 days the card adds the **actual pull rank** and whether it landed in its band.
- **The strip under it** shows every draft and version, oldest to newest. Click one to see its factors.
- **Tabs:** **Breakdown** (what the promo is: big idea, mechanism, expert, offer, guarantee, tease), **Copy factors**, **Review** (the written copy review), **Versions & drafts**, **Results** and **More**.
- **More** holds the rest, one section under the other: **Documents** (the original file and supporting files), **Package**, **Copy**, **Details**, **Training (read-only)** and **History**. Click a section name at the top of More to jump to it. Old links to those tabs still work.

### Add a new draft

1. Click **+ Add new draft**.
2. Choose **Upload** (Word, PDF, scanned pages, page images or screenshots) or **Paste**.
3. Fill in **Label**, **What changed** and **Planned mail month**.
4. Pick one: **Score it and compare with the current version**, **Open in Copy lab** (coming soon) or **Just save the draft**.
5. Click **Add draft**. It's saved as a new version of the same promo, never a separate promo.

Scoring takes about 3 minutes. The card shows progress ("Reading the copy… 2 of 4") and refreshes by itself. If other promos are being scored at the same moment, it waits its turn ("Waiting for other promos to finish scoring"). If nothing has been scored yet, click **Score now**. **Score now** is also the way to score the same copy again.

### Copy factors

**Copy factors** lists every answer from the blind readings and the counted traits, grouped (Opening, Lead, Idea and belief, Construction, Timing, Proof/offer/close, Counted traits).
Each factor shows its strength (three bars), yes/no or a count, and what testing found: **held**, **reversed**, **no effect in product**, **unproven** or **back-end rule**. Use **Held rules only** to see what matters, and **Gaps vs top third** for the to-do list of your next draft.

### Fix the breakdown

On **Breakdown**, click **Edit**, correct the fields and click **Save breakdown**. Your corrections are kept; the review won't overwrite them.

## Results and training

You no longer type scores. Real results come from sales automatically, and **More → Training (read-only)** shows any scores entered before as history.

**Lessons** no longer shape reviews or predictions. They are kept as history and reference. What the model learns from real results lives in the Master Brain under **Promo model** rules (platform staff see it in the console).

Everything you teach also goes into your brand's **Brain**.

## Other tabs

- **Performance**: how analyzed promos did.
- **Lessons**: earlier lessons, kept as history and reference.
- **Directory**: all promos in one list.
- **Bulk re-analyze**: run reviews again on many promos.
- **Training library**: examples the analyzer learns from.

## Good to know

- PDFs are read with their design. Word files and pasted copy are read as words only.
- It knows your brand, publications and editors from Publication Setup.

## Troubleshooting

| What's happening | What to do |
| --- | --- |
| My file was refused | Use .docx or .pdf, up to 50 MB. Or paste the text. |
| The review is still running | Long promos take a few minutes. You can leave and come back. |
| There is no prediction | Set **Front-end or back-end** (or the promo type) and click **Score now**. The AI key must be set. |
| The prediction says "copy only" | The product has fewer than 3 earlier promos, or the promo has no creative code. Add the creative code if you have one. |
