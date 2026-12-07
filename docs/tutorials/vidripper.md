---
title: Save and study promo videos with VidRipper
app: vidripper
category: Apps
audience: platform-wide
order: 65
summary: Save a promo video, webinar or sales page and get its words (transcript), screenshots, headline and an AI summary of the offer, without typing anything out.
---

# Save and study promo videos with VidRipper

**Who it's for:** anyone with VidRipper access · **Where:** left menu → **VidRipper** (`/vidripper`)

> **Words to know**
> - **Capture**: one saved video and everything VidRipper pulled from it.
> - **Transcript**: the spoken words of the video, as text. VidRipper treats this as "the promo".
> - **Creative code**: your internal code for a promo. It links the capture to send results.

Your captures are private to your brand. Other organizations never see them.

## Capture a video from a link

1. Open **VidRipper** in the left menu.
   *You'll see:* a **Capture a video** box at the top and your list of captures below.

2. Paste the page or video link. It can be a sales page, a webinar replay, or a YouTube, Vimeo, Wistia, Vidalytics or Brightcove video.
3. Type the **Creative code** if you have it. It becomes the promo's name in Promo Analyzer.
4. Click **Capture**.
   *You'll see:* the video in the list as **Queued**, then **Capturing**, then **Done**. Long videos can take several minutes, and only one capture runs at a time. The page updates by itself.

**What happens in the background:** VidRipper finds the video, writes the transcript, takes 12 screenshots and writes an AI summary. If Promo Analyzer is turned on for your organization and the video has a **creative code** or a **promo name**, the transcript is **sent there for a review automatically**. The promo is named by its creative code (or the promo name you typed), never by its headline. Without either, the video's page says **Name this promo (or add its creative code) to send it to the Promo Analyzer.** Promos sent from VidRipper are shown to all organizations, because they already mailed publicly.

**Link didn't work?** Pages behind a sign-in, robot-protected pages and click-to-load players can't be read from a link. Use the Chrome extension instead (see "Install the PubCommand Extension for Chrome").

## Look at a capture

1. Click a video in the list.
2. Watch it under **The video**, at the top of the page. It plays in its own player (Wistia, YouTube, Vimeo or Brightcove). Some hosts, such as Vidalytics, have no player we can show: click **Watch it on the original page** instead.
3. Read the **Transcript (the promo)**. Click **Download .docx** for a Word document with the headline on top, or **.txt** for plain text.
4. See the **Screenshots**. Click one to see it full size, or **Download all (.zip)**.
5. Captured with the Chrome extension? See the **Full page**, the whole sales page top to bottom. Click **Download PDF** to save it.
6. The **Extraction** box shows the AI summary (prices, names and claims, as stated). Click **Extract** or **Run again** to make it.

## Capture a transcript page

Some promo pages have the transcript written out on the page instead of a video (for example Weiss Ratings' transcript pages). Use the Chrome extension:

1. Open the transcript page in Chrome.
2. Click the PubCommand button.
3. Type the **Creative code** (or tick **Non-Agora** and type a **Promo name**).
4. Under **HTML Transcript Page?**, click **Capture Transcript**. Keep the tab open until it finishes (a few seconds; long pages take longer).
   *You'll see:* the page in your VidRipper list marked **transcript page**. Its copy is shown as the promo, with the headline, the full page, **Download .docx** and **Download PDF**. It goes to Promo Analyzer like a video.

## Promos from outside Agora

A promo from another company has no Agora creative code. Tick **Non-Agora** (under the creative code): the creative code box goes away. Give it a **Promo name** instead. It is marked **Non-Agora** in your list. Untick it to bring the creative code box back.

## Name it and set the publisher

1. Open the video.
2. Type a **Promo name** and the **Creative code**, then click **Save**. Use the name your team uses, not the headline.
   *You'll see:* if the video was waiting for a name, it is sent to Promo Analyzer now. The promo there is named by the creative code, or by the promo name when there is no code.
   *You'll see:* with a creative code, the promo's **Real-world results** from Reporting (grade, lists, mail date, and orders and revenue for your own publications) as soon as Reporting has sales for that code. Spaces and dashes in the code don't matter: `IMCBLACK26-1` matches `IMCBLACK26 - 1`.
3. Pick the **Publisher** (and brand or publication, if you know them), then click **Set publisher**.
   *You'll see:* the video's Promo Analyzer promo moves to the same publisher and publication from the **Publications**
   list. Its gurus stay as they were; change them on the promo's **Breakdown** tab.

## Send it to Promo Analyzer by hand

If it wasn't sent automatically, open the video and click **Send transcript to Promo Analyzer**. If the video has no creative code and no promo name yet, type a **Promo name** in the box above the button first.


## Find a video

Use **Search**, **Publisher**, **Publication**, **Status** and the **From** / **To** dates, then click **Filter**. **Clear** shows everything. **Export CSV** downloads the filtered list.

## Troubleshooting

| What's happening | What to do |
| --- | --- |
| The capture failed | Click **Try again**. If it fails again, try the Chrome extension. |
| I want to re-do a finished one | Click **Capture again**. |
| "Private and internal addresses are refused" | Only public pages can be captured from a link. |
| I don't see VidRipper | Your organization needs VidRipper turned on, and your role needs access. Ask your admin. |
| I see videos but no Capture button | Your role is view-only. Ask for edit access. |
| No Send button | The box says why and where to fix it: Promo Analyzer blocked or not on the plan (PubCommand staff: **Console → Organizations →** your organization **→ Apps**), switched off in **Settings → Apps** (your admin), or you need edit access to Promo Analyzer (your admin, **Settings → Users**). If you can fix it, there's a link. |
| "No sales in Reporting yet" | Reporting has no sales for that creative code yet. Check the code is right; results appear the day after sales come in. |
| A capture link says "Page not found" | Captures belong to one brand (the extension files each one under the brand its creative code belongs to, for example Banyan Hill → Money and Markets). Opening a capture of another of your brands switches you to that brand. If you can only use one brand, you are not switched: ask your admin for access to the other brand. |
| A publication is missing from the **Publication** list | The list shows the chosen brand's publications from Publication Setup. Pick the right **Publisher** and **Brand** first. A publication staff add in the console (**Publications**) appears here as soon as it is saved with a pub code; if it still doesn't, ask staff to check it has a pub code and a brand. |

## Who is talking, and the host

When two or more people speak in a video, the transcript says who is talking: each paragraph starts with the
speaker's name, for example **Doug Hill:** or **James Altucher:**. PubCommand works the names out from the video itself
(introductions, "I'm …", people calling each other by name). When it can't tell, the paragraph starts with
**Speaker 1:**, **Speaker 2:** and so on.

The **Extraction** box lists the promo's **Gurus** and, separately, the **Host**: someone who only introduces or
interviews the guru. A host is not counted as the promo's guru, so the promo shows under the real guru's name. Many
promos have no host.

Tip: videos captured before this was added have no names in the transcript. Capture the video again to get them.
Click **Run again** in the Extraction box to move a host out of the gurus.

## Good to know

- The video file itself isn't kept. The transcript, screenshots and page are.
- **Delete video** removes the capture for your brand.
- Captures belong to one brand. Opening a capture of another of your organization's brands (from a link or the extension) switches you to that brand, like the brand switcher.
- VidRipper is also reachable from the **Videos** tab in iSpy.
- **PubCommand staff:** the console's **VidRipper** (`admin.<root>/intel/videos`) lists every organization's videos. Use the **Organization** filter to see one organization's. Opening another organization's video shows it read-only, with a link to open it in that organization to change it.
