---
title: Follow a topic with Content Aggregator
app: aggregator
category: Apps
audience: platform-wide
order: 55
summary: Make a feed on any topic and AI agents collect the articles, X posts, charts and tickers for you, sort them, and write you a summary every day.
---

# Follow a topic with Content Aggregator

**Who it's for:** editors, copywriters and researchers · **Where:** left menu → **Content Aggregator** (`/aggregator`)

You say what you want to follow. The agents search the web (and X, if you want) on a schedule, read each article,
write its big idea in a line or two, pull out stock tickers and charts, sort the articles into types and write a short
summary every morning. You read the feed like a news page.

> **Words to know**
> - **Feed**: one topic you follow, such as "Uranium supply deals and the miners that benefit".
> - **Data type**: a group the AI files articles under, such as "Earnings" or "Policy". You can change them.
> - **Source**: a website or an X account the feed gets articles from.
> - **Daily summary**: a short write-up of the day's new articles.

## When to use it

- You follow a story for an issue, a promo or a newsletter and want the new articles in one place.
- You want a daily summary of a topic instead of searching every morning.
- You want to collect charts and tickers on a theme.

## Make a feed

1. Open **Content Aggregator** and click **New feed**.
2. **Step 1, What you want:** under **What are you looking for?**, describe the topic the way you would brief a researcher. Click **Next**.
3. **Step 2, A few questions:** the AI asks 5 or 6 questions to sharpen the topic. Click the answers that fit, or type them. Skip any you don't care about. Click **Next**.
4. **Step 3, Review and create:**
   - **Feed name**: filled in for you; change it if you like.
   - Read what the feed will collect: its **Searches**, **Starting data types**, **Sources to check often** and **Tickers**.
   - If you want older articles too, pick a window under **Also look back in time** (**Last 30 days**, **Last 90 days** or **Last year**).
   - **Options** shows the feed's settings on one line, for example "Every 6 hours · 2 weeks · charts on · private". The starting choices suit most feeds. To change them, click **Change options**:
     - **How often should it collect?**: **Every hour**, **Every 6 hours** (the starting choice), **Daily**, **Weekly** or **Only when I run it**.
     - **Keep it running for**: **1 week**, **2 weeks** (the default), **1 month**, **3 months**, **Until a date** or **Indefinitely**. When a feed ends it stops collecting and keeps everything.
     - **Who collects?**: **PubCommand only**, **GrokBot only** or **PubCommand and GrokBot** (see "Connect GrokBot" below). Most feeds need only PubCommand.
     - Tick **Scan X (Twitter)** to search X posts too, **Collect charts and infographics** (on to start) to save charts with a description, and **Share with my organization** to let everyone with the app view it.
5. Click **Create feed**.
   *You'll see:* the feed's page. The first run starts right away; articles appear within a few minutes.

Nothing is saved until you click **Create feed**. Use **Back** to change an earlier step.

## Read the feed

Each feed has the tabs **Articles**, **Charts**, **Sources & types**, **Daily summaries**, **Runs** and, if you can edit it, **Settings**.

On **Articles**:

- The latest daily summary sits on top.
- Each card shows the title, the big idea, the source, how it was found (**Web search**, **X scan**, **Source revisit**, **Historical crawl**, **Manual** or **GrokBot**), the date, a **Chart** badge when it has one, and its tickers.
- Click a data type at the top to see only those articles (**All** shows everything). Click a ticker to see only articles about it. Use **Search articles** to find words.
- **Add an article**: paste a **Link**, or paste the text under **Or paste the text** for pages that need a login, then click **Add article**.

Click a card to open the reader. On a computer it opens beside the list. On a phone it fills the screen; tap
**← Back to articles** to return to the list. The reader shows the big idea, tickers, data types, charts, a summary and the **Full text**. From there:

- **View original ↗** opens the article on its own site.
- **Mute** (followed by the source's name) stops the feed using that source.
- **Send to Research Extractor**: pick a **Project**, or leave **New Editorial project** and type a name, then click **Send**. The article becomes a source in that project and its index cards are made. Promo research must already be linked to its promo project, so start promo research in Research Extractor first and pick it here.
- **Remove from feed** takes the article out.

The **Charts** tab shows every chart and infographic found in the feed, with a description.

## Change the data types

On **Sources & types**, the right side lists the feed's **Data types** with how many articles each has.

- **Turn off** hides that type's articles and stops filing new ones under it. **Turn on** brings it back.
- Click **Rename or merge**: type a new name and click **Rename**, or pick **Merge into** another type and click **Merge** to join the two.
- Type a name under **New data type** and click **Add** to make your own (marked **Yours**).

The AI makes a new type only when nothing fits, and joins near-duplicates every night.

## Choose the sources

The left side of **Sources & types** lists sources in three groups:

- **Suggested**: new sites the agents found. Click **Track** for good ones (they are checked on every run) or **Mute** for the rest.
- **Tracked**: checked on every run. Click **Mute** to stop using one.
- **Muted**: never used in this feed. Click **Unmute** to bring one back.

To add one yourself, type a website (`example.com`) or an X account (`@handle`) and click **Track source**.

**Learn voice** is for writers whose style you want PubCommand's future writing tools to learn from. It is off for
every source to start, and it shows only on **Tracked** sources: click **Track** first, then click **Learn voice: off**
so it reads **Learn voice: on**. Turning it off again, or muting the source, takes back what PubCommand learned from
that writer (unless another feed still learns from them).

## Daily summaries

The **Daily summaries** tab lists one summary per day, written from the articles added since the last one. It is
written at 7:00 Eastern unless you change **Daily summary at (Eastern)** in the feed's **Settings**.

## Look back in time (historical crawl)

To fill a feed with older articles, open the feed's **Settings**, go to **Look back in time**, pick **How far back**
(**30 days**, **90 days**, **1 year**, or **Since a date →** with a date) and click **Start crawl**. It works one week at a
time; the feed shows **Looking back in time…** while it runs. You can also start one in step 3 of a new feed.

## Run, pause, resume and end a feed

- **Run now** (top of the feed) collects right away, without waiting for the schedule.
- **Pause** stops collecting; **Resume** starts again.
- A feed ends by itself at the end of **Keep it running**. To restart it or change the end, open **Settings** → **Keep it running**, pick a new length (or **Indefinitely**) and click **Save**.
- **Delete feed** (in **Settings**, for the owner and admins): type the feed's name and click **Delete**. It is removed for everyone.

The **Runs** tab shows each run: when it started, what kind it was, and how many articles were found, new, already there or failed.

## Share a feed

Feeds are private to you until you share them. In the feed's **Settings** → **Sharing**:

- Tick **Everyone in the organization with the app can view it** and click **Save**, or
- Type a teammate's email, pick **Can view** or **Can edit**, and click **Share**. **Remove** takes it back.

Organization admins can see and manage every feed.

## Read private sites (website logins)

Some sites need a sign-in (paid newsletters, research portals). Save a login once and the feed signs in for you.

1. On the Content Aggregator home page, click **Settings**.
2. Under **Website logins**, open **Add a login**.
3. Type the **Site** (for example `example.com`) and pick **How to sign in**:
   - **Pasted cookie (works for most sites)**: sign in to the site in your browser, open Developer tools → Application (or Storage) → Cookies, copy the session cookie as `name=value`, and paste it in **Password, or the cookie**. Use this for sites with two-step sign-in.
   - **Login form (user name and password)**: fill **User name or email**, **Password, or the cookie** and the **Login page address**.
   - **Basic sign-in (browser pop-up)**: fill the user name and password.
4. Click **Save and test**. PubCommand tries the login right away and shows **Worked** with a date, or the error.

Passwords and cookies are stored encrypted and never shown again. A login is used only for your own feeds. Admins
can click **Share with organization** to let everyone's feeds use it (**Unshare** to stop). Use **Test** to try it again
and **Delete** to remove it.

## Connect GrokBot (optional)

Most feeds do not need GrokBot: PubCommand collects on its own. If you want GrokBot to search and add articles to
your feeds too (using your own access):

1. On Content Aggregator → **Settings**, open **Connect GrokBot** and click **Add PubCommand to GrokBot**. The section is
   already open when one of your organization's feeds, or the organization default, uses GrokBot.
2. In the feed's **Settings**, set **Who collects** to **GrokBot only** or **PubCommand and GrokBot**, and click **Save**.
3. Copy the text under **Instructions for GrokBot**, paste it into GrokBot, and ask it to fill your feeds.

Admins can set which choice new feeds start with (**Who collects in new feeds**), a **Monthly article limit** and
**Extra instructions for GrokBot** under **Organization defaults**.

## Tips

- Be specific in step 1. "Uranium reactor restarts and the miners that benefit" works better than "uranium".
- Track the three or four sources you trust most; mute the noisy ones early.
- Turn off data types you never read: the feed gets cleaner and the summary more useful.
- Start a feed from Research Extractor: tick **Also start a Content Aggregator feed on this topic** when you make a project.

## Common questions

| Question | Answer |
| --- | --- |
| How long does a feed run? | Two weeks unless you pick something else. Pick **Indefinitely** to keep it running until you stop it. |
| A feed ended. Is my content gone? | No. Everything stays. Change **Keep it running** in **Settings** to start it again. |
| Why did collecting stop before the end date? | Your organization may have reached its monthly article limit. It starts again next month, or an admin can raise the limit. |
| An article says "Could not be read". | The site blocked it or needs a login. Add a website login, or paste the text with **Add an article**. |
| I don't see **New feed**. | Your role can only view feeds. Ask your admin for edit access to Content Aggregator. |
| Can other organizations see my feeds? | No. Feeds stay in your organization. PubCommand keeps short, unnamed notes from articles to improve future writing tools; they never name your organization, brand, feed or you. |
| I don't see **Learn voice** on a source. | It shows only on **Tracked** sources. Click **Track** on the source first. |
| I removed an article. Does PubCommand still learn from it? | No. Removing an article takes back what it taught, unless another feed still has the same article. |
| The X scan found nothing. | Make sure **Scan X (Twitter) with Grok** is ticked in the feed's **Settings**. |
