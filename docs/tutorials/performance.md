---
title: "See a publication's track record"
app: performance
category: Apps
audience: platform-wide
order: 30
summary: "See the official results of each publication's recommendations, and connect where those results come from."
---

# See a publication's track record

**Who it's for:** finance brands · **Where:** left menu → **Track Record** (`/performance`)

> **Words to know**
> - **Closed trade**: a recommendation that was sold. Only these count in the record.
> - **Source**: where the trades come from: the shared Airtable (set up by PubCommand) or the publication's own Google Sheet.

## See a publication's record

1. Open **Track Record**.
2. Pick the publication.
   *You'll see:* a summary table (Month to Date, Year to Date, Since Inception: closed trades, win rate, average return) and the list of closed trades. Click a column to sort.

## Connect a publication (needs edit rights)

1. Open **Track Record → Settings**.
   *You'll see:* every publication with how it's shown, its source and its last sync.
2. Click **Edit** (or **Set up**) next to the publication.
3. Choose a source:
   - **Airtable**: pick its pub code.
   - **Google Sheet**: paste the sheet's link. Every tab with a list of trades is found for you.
4. Click **Save and sync**. After a minute, refresh.
   *You'll see:* **Tabs found on the last sync**, with how many trades each tab had.

## Check the data

**Sync & data checks** shows when each publication last updated and any rows that couldn't be read.

## Manage portfolios

**Portfolio Manager** keeps portfolios and recommendations in PubCommand, with gains worked out from real prices.
There are two kinds, and they work the same way (gains, stats, a public link, a widget and CSV export):

- **Live**: follows a publication's track record (the shared Airtable or its Google Sheet) and refreshes every hour.
- **Private**: kept only in PubCommand. You add the recommendations yourself.

### Add a Live portfolio (needs edit rights)

1. Open **Track Record → Portfolios**.
2. In the **New portfolio** box, under **Live portfolio**, pick one from **Publication and portfolio**.
   Pick **All of …** to follow every trade of that publication.
3. Type a **Name** if you like (you can leave it empty).
4. Click **Add Live portfolio**.
   *You'll see:* the portfolio with a green **Live** tag, filled with the trades from the track record.

### Add all the portfolios you already track (needs edit rights)

1. Open **Track Record → Portfolios**.
2. Find **Existing Track Record portfolios**. It lists the portfolios in your Airtable or sheets that aren't here yet.
3. Click **Add** next to one, or **Add all** to add every one at once.

### Create a Private portfolio (needs edit rights)

1. Open **Track Record → Portfolios**.
2. In the **New portfolio** box, under **Private portfolio**, type a **Name** and, if you like, the **Publication**.
3. Click **Create Private portfolio**. Then add recommendations by hand or import a CSV.

### Change or close a position in a Live portfolio

1. Open the Live portfolio and click the position.
2. Close it or update it. You can also add a new position, just as in a Private portfolio.
   *You'll see:* an **Edited** tag on that position. The hourly refresh keeps your version.

Your changes stay in PubCommand. Nothing is sent to Airtable or the sheet.

### Go back to the track record's version

1. Open the position you changed.
2. Click **Undo my changes**.
   *You'll see:* the position as it is in Airtable or the sheet again.

### Refresh a Live portfolio now

Open the portfolio and click **Sync now**. Otherwise it refreshes by itself every hour.

### Stop following the track record (needs edit rights)

1. Open the Live portfolio and go to the **Settings** tab.
2. Under **Stop following Track Record**, click **Make it Private**.
   *You'll see:* a **Private** tag. Every position is kept as it is now, and nothing refreshes any more.

## Common questions

**I closed a trade in a Live portfolio. Will the next refresh undo it?**
No. Once you change a position, the hourly refresh keeps your version. Click **Undo my changes** on the position if you want the track record's version back.

**Does closing a trade in a Live portfolio change Airtable, the sheet or the publication's record?**
No. Your changes stay in Portfolio Manager. The publication's record (the summary table and closed trades) always shows what's in Airtable or the sheet.

**Who can change positions?**
Anyone who can see Track Record can close, update and add positions. Your organization admin can take that away for some people. Deleting a position, or creating and changing portfolios, needs edit rights.

## Good to know

- Nothing is ever written back to Airtable or your sheet, not even changes made in a Live portfolio.
- Share the Google Sheet as "anyone with the link can view" (or with PubCommand's Google account, if your team set one up).
- Tabs like "Summary" or "Notes" are skipped. A trade on several tabs is counted once.
- Use the **Tabs found** table only to leave a tab out, rename its portfolio, or keep a tab out of the headline numbers.
- Records refresh by themselves every hour.
