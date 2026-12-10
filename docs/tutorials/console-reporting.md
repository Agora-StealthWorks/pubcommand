---
title: "Reporting: Agora sales (staff)"
app: console
category: Platform staff
audience: platform-admin
order: 20
summary: "How to read Agora's daily sales and email send results in the console, and how the daily sheets are saved and linked."
---

# Reporting: Agora sales (staff)

**Reporting** in the admin console shows Agora's sales and the results of every Agora email send (**Mailings**). PubCommand saves the daily sales sheet every morning, before Agora wipes it, so every day is kept.

## When to use it

- To see yesterday's sales, or any date range since January 2022.
- To compare creative codes or pubs by orders, revenue and average order value (AOV).
- To see which order pages (IRIS) and vendors a creative code sold through.

## See sales

1. In the console sidebar, click **Reporting**. The **Sales** tab opens on yesterday's sales.
2. Click **Date** to pick a range: **Yesterday**, **Last 7 days**, **Month to date**, and so on, or type your own dates.
3. Use the other dropdowns to narrow it down: **Affiliate**, **Item code**, **Creative code**, **Channel type**, **Channel**, **Vendor**. Each has a search box. Tick as many as you like.
   - Grouped by creative code, a small green **◆** next to a code means it has been put through Promo Analyzer. Click it to open that promo. No mark means no promo has that code yet.
   - Grouped by creative code, the **Pub** column shows the creative code's main pub: the one that brought in the most revenue. "+2 more" means it also sold two other pubs; click the row to see them.
   - Grouped by creative code, **Mail date** is the earliest mail month of that creative code (when the promo code was created, e.g. Dec 2021). Click it to sort by it.
4. Under **Group by**, choose **Creative code** (the default), **Pub** or **Affiliate**. Affiliates show by their name in **Publications**: a sheet name that is another name (Also called) of a publisher or brand shows under that record, with "AF: " kept for affiliate sales.
5. Under **Market**, choose **All** (the default), **Financial** or **Health**. Health is every sale whose affiliate is a Health publisher in **Publications** (for example Agora Health and its companies); everything else is Financial. If a health company's sales show under Financial, open **Publications**, find that publisher (or add the sheet's name to its **Also called**) and set its feed to **Health**.
6. Under **Pub type**, choose **All** (the default), **Front-End**, **Back-End** or **Product**.
7. Click a column name to sort by it. Click it again to flip the order.
8. Click a row to open its breakdown:
   - for a creative code: by **IRIS Page 1**, **Vendor** and **IRIS link** (click the link to open the page);
   - for a pub: by creative code;
   - for an affiliate: by pub.
9. **Clear filters** takes every dropdown back to "All".

## See list sizes

1. Open **Reporting → Pub Size** (in the left menu under Reporting, or the **Pub Size** tab).
2. Each pub code shows its **List size** and its growth over **1 day**, **7 days**, **30 days** and **1 year** (number and percent). Growth appears once that many days have been saved.
3. Click a column name to sort. Click a publication's name to open its record in Console → Publications, where its list size is shown too. Each publication's page in the organization's wiki shows it as well.
4. Click **Not in the registry** to see pub codes PubCommand does not know yet. Check the name, publisher and brand, then click **Add to registry**.

## See email send results (Mailings)

1. Open **Reporting → Mailings** (in the left menu under Reporting, below Pub Size, or the **Mailings** tab). It shows every send from Agora's daily mailing sheet, for the last 7 days up to yesterday.
2. Under **Market**, choose **All** (the default), **Financial** or **Health**. Organizations only see their own market.
3. Filter, group, sort and open sends the same way as in an organization (see the Reporting tutorial): **Group by** Send, List, Publication, Sender, Offer or Day; click a row for its offers, its subject for the send's page.
4. On a send's page, **Seen in iSpy** lists the iSpy emails matched to it: **matched**, **confirmed**, or **possible match** (not sure yet).
5. To ask questions about sends in plain words, use **Master Brain → BrainChat** (for example "Which lists had the best click rate last month?").

## Check iSpy matches

PubCommand matches each send to the iSpy emails that caught it: an email received around the mail date, on the same list (or publication, or publisher), with a similar subject. Unsure ones show **possible match**.

1. Open the iSpy email (from the send's **Seen in iSpy** list, or from iSpy). The **Send results (Agora)** card shows the send.
2. Click **Right send** to confirm it, or **Wrong send** to remove it. A wrong send is never matched to that email again. Clicked it by mistake? Open the send in Reporting → Mailings: under **Seen in iSpy** the email shows **marked wrong**; click **Put back**.
3. Only iSpy or Reporting staff see these buttons.

## Set up Mailings (super admins)

1. Open **Reporting → Sources** and scroll to **Mailings**.
2. Paste the mailing sheet's link (and its **Tab**, if it is not the first one), keep **Read automatically** ticked and click **Save sheet**. Share the sheet as **Viewer** with the email shown under **Google access**.
3. Click **Read now** to read it right away. Otherwise it is read every morning at 6:15 AM Eastern; each mail date in the sheet replaces what was saved for that day.
4. The card shows how many sends are saved, how many are linked to a list or publication, how many were seen in iSpy and how many iSpy matches need review.
5. Open **Lists not in the registry** to see the list codes PubCommand could not link (or that match more than one list). For each, open **Publications → Manage**, add the code as a synonym of the right list (or set the list's editorial or dedicated pub code), then click **Link lists again**.

## Set up the sheets (super admins)

1. Open **Reporting → Sources**.
2. Paste the daily sheet's link and click **Save sheet**. For the history, paste every history sheet's link, **one per line** (for example one per quarter: each export stops at 50,000 rows), and click **Save sheet**.
3. Share both Google Sheets as **Viewer** with the email shown under **Google access**.
4. On each sheet, click **Read column headers**, then check **Column mapping** and click **Save mapping**.
5. On the daily sheet, click **Read now** to save yesterday right away.
6. Under the history sheets, click **Import history**. It reads every sheet and every tab in it, in the background; reload the page to see each tab's progress.
7. When it is done, check the table: a tab marked **dates overlap** or **cut off at 50,000?** needs fixing in Google Sheets, then click **Import again from the top**.

## Connect Joe's Live Boards (super admins)

1. Open **Reporting → Sources** and scroll to **Joe's Live Boards**. Click a group to open it.
2. Under **How orders are read**, pick the feed: a board endpoint or group totals endpoint (Joe's Sandlot format), or a Keen order stream.
3. Paste the **Feed address (URL)** (or the Keen project ID) and the **Access key**. For Keen, open **Advanced** and set the field names if they differ from the ones shown.
4. Pick the group's **Publisher** (from Publications: its name is shown on the board) and its **Organization**. Tick **Lock board** if only that organization should open the full board (everyone else still sees the card's total).
5. Click **Save and test**. The message shows today's orders and revenue, or what went wrong.
6. Open **Reporting → Joe's Live Boards** to see it live.

## Tips

- AOV is Batch revenue divided by Orders.
- All amounts are US dollars. Dates are Eastern time.
- The Master Brain learns from Mailings: every Monday it writes notes in the **Send results** folder (each list's last 90 days against the 90 days before, best subject lines, best-earning offers, and what a good send looks like in each market). An iSpy email matched to a send also shows that send's results in its Brain note once the send is a week old.
- If yesterday is missing after 11 AM, the Sources page says so. Check the sheet was refreshed and that it is still shared.

## Common questions

**What if the sheet is changed during the day?** The next hourly read replaces that day with the new numbers. Nothing is counted twice.

**How do I start the history over?** Under the history sheets, tick **Remove all history sales** and click **Clear history**. Days saved from the daily sheet stay.

**What if I run the history import twice?** The second run removes the first one's rows before importing again.

**Why several history sheets?** Agora's reporting tool exports at most 50,000 rows, about 3–4 months of sales. Export one sheet per quarter (or per month when it is busy) and paste every link.

**Why are open and click rates different from Agora's averages?** PubCommand adds up opens (or clickers) and divides by everyone mailed, so big sends weigh more. "Link clicks" on an offer are raw clicks (repeats and link scanners included) and are not used in any rate.

**Can Support staff see Reporting?** No. Only super admins and Ops staff.
