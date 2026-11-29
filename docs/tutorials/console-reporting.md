---
title: Reporting: Agora sales (staff)
app: console
category: Platform staff
audience: platform-admin
order: 20
summary: How to read Agora's daily sales in the console, and how the daily sheet is saved before it refreshes.
---

# Reporting: Agora sales (staff)

**Reporting** in the admin console shows Agora's sales. PubCommand saves the daily sales sheet every morning, before Agora wipes it, so every day is kept.

## When to use it

- To see yesterday's sales, or any date range since January 2022.
- To compare creative codes or pubs by orders, revenue and average order value (AOV).
- To see which order pages (IRIS) and vendors a creative code sold through.

## See sales

1. In the console sidebar, click **Reporting**. The **Sales** tab opens on yesterday's sales.
2. Click **Date** to pick a range: **Yesterday**, **Last 7 days**, **Month to date**, and so on, or type your own dates.
3. Use the other dropdowns to narrow it down: **Affiliate**, **Item code**, **Creative code**, **Channel type**, **Channel**, **Vendor**. Each has a search box. Tick as many as you like.
4. Under **Group by**, choose **Creative code** (the default), **Pub** or **Affiliate**.
5. Under **Pub type**, choose **All** (the default), **Front-End**, **Back-End** or **Product**.
6. Click a column name to sort by it. Click it again to flip the order.
7. Click a row to open its breakdown:
   - for a creative code: by **IRIS Page 1**, **Vendor** and **IRIS link** (click the link to open the page);
   - for a pub: by creative code;
   - for an affiliate: by pub.
8. **Clear filters** takes every dropdown back to "All".

## Set up the sheets (super admins)

1. Open **Reporting → Sources**.
2. Paste each Google Sheet's link and click **Save sheet**.
3. Share both Google Sheets as **Viewer** with the email shown under **Google access**.
4. On each sheet, click **Read column headers**, then check **Column mapping** and click **Save mapping**.
5. On the daily sheet, click **Read now** to save yesterday right away.
6. On the history sheet, click **Import history**. It runs in the background; reload the page to see its progress.

## Tips

- AOV is Batch revenue divided by Orders.
- All amounts are US dollars. Dates are Eastern time.
- If yesterday is missing after 11 AM, the Sources page says so. Check the sheet was refreshed and that it is still shared.

## Common questions

**What if the sheet is changed during the day?** The next hourly read replaces that day with the new numbers. Nothing is counted twice.

**What if I run the history import twice?** The second run removes the first one's rows before importing again.

**Can Support staff see Reporting?** No. Only super admins and Ops staff.
