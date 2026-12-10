# Mini-Blog

Route `/mini-blog`. Formerly "text-letter sites" inside Funnels; now its own app.

A Mini-Blog (a "T-Letter") is a small public site per brand: the latest post, an archive, one page per post, and (for Email Mini-Blogs only) an email sign-up page. It carries everything the OxfordHub T-Letter site (`stephenpriorhub/mta-sms`) had, plus themes, mediums, ad zones and a fuller stat engine. **Nothing is sent** (no email provider yet); email opt-ins are exported as CSV.

A Mini-Blog can be for **any medium** (email, push, social, text…): the screens no longer assume one. Only Email Mini-Blogs have a sign-up form; every other medium has none (readers get posts by link) and its `/subscribe` page and submit route return 404. No Mini-Blog collects phone numbers; phone opt-ins collected long ago stay listed (masked) on the Subscribers tab and in the CSV export. A new Mini-Blog's medium starts as the first one on the organization's list (the database default is Email).

Permissions: `miniblog.read` (see everything), `miniblog.write` (create sites, write posts), `miniblog.publish` (publish/unpublish posts), `miniblog.manage` (go live, delete/restore a site, ad codes, app settings, export opt-ins). Entitlement `miniblog`.

## Mediums (`mediums.ts`)

Mini-Blog → App settings (`/mini-blog/settings`, `miniblog.manage`) holds the organization's list (`miniblog_settings.mediums`): Email, SMS, Push Notification until an admin saves one. A new Mini-Blog asks for its medium (and Calendar publication). The medium decides the sign-up form (`subscribeKind`: "email"/"newsletter" → email address; every other medium, SMS included → no form, `/subscribe` 404s), the go-live checks (Email needs a privacy link; others only a name and link name); the Calendar names it in the notes of its posts' Calendar issues (their type is Issue).

## Themes (`themes.ts`) and the shared renderer

T-Letter (new Mini-Blogs), Classic (every Mini-Blog made before themes), Newsprint, Minimal, Midnight. Settings → Look shows each theme as a preview, then header color, link color, button color, page background (the color around the content box) and logo size, with a live preview (`features/miniblog/look-editor.tsx`). Button color, border color and page background are optional (`text_sites.button_color`, `border_color`, `page_bg`): empty means buttons use the link color, borders follow the theme (the boxed "Action to take" box uses the link color) and the page uses the theme's background. A border color set on the Mini-Blog outlines the content box, the "Action to take" box (both styles), the archive list, the sign-up box and space ads (`--mb-card-line`), separate from the link color. Footer text and links on the page switch to a readable light or dark color when the chosen colors would not show on that background. `features/miniblog/article.tsx` renders the page parts from CSS variables; the public pages, the Look preview and the post editor's live preview all use it, so previews match. "Use the brand look" sets the header and link colors and the logo from the brand; the theme, logo size (a new Mini-Blog starts at the brand's), button color and page background stay the Mini-Blog's own. Because saving with it on copies the brand's header and link colors over the fields, changing the header or link color in Settings → Look turns "Use the brand look" off (with a note) so the chosen colors are kept. Logos are centered.

## Posts (T-Letter fields)

The post editor has a sticky save bar at the bottom of the form ("Unsaved changes" / "Saving…" / "All changes saved"; closing or reloading the page with unsaved changes asks first). Title, link name, publish time, internal category (the Mini-Blog's list, filterable) and tickers (copied to the Calendar issue), body, top, content and bottom ads, "Action to take" with a secondary line and button. The editor (`features/miniblog/post-editor.tsx`) shows a live preview beside the form. Each ad slot has **Swap with** buttons that trade its whole ad (choice and custom content) with another slot's. Every Mini-Blog preview (post editor, ad library form, Settings → Look) is drawn at the public page's real width (712px on a computer, 375px on a phone, `features/miniblog/site-preview.tsx`) and scaled down to fit, so wrapping and line breaks match the live page. The page's phone rules (`@media (max-width:480px)`, for space ads and floated body images) each have an `@container` twin, and the preview box is the container, so the **Phone** preview uses them too. The live page is not a container (that would change where fixed-position network ad units sit). Deleted posts go to the Recycle bin tab; deleted Mini-Blogs to the Recycle bin on the list page.

## Ads (`ads.ts`, `features/miniblog/ad-preview.tsx`)

Every post has three ad slots: the **top ad** (above the card), the **content ad** (where the writer put `[content ad]`, inserted with the editor's "+ Content ad" button) and the **bottom ad** (at the end of the post, **before or after** the "Action to take" box: `text_posts.bottom_ad_position`, `before` | `after`, default after). On the post, each slot (`AdSlotFields` in `features/miniblog/ad-fields.tsx`) is a four-way choice, stored in `text_posts.top_ad` / `content_ad` / `bottom_ad`:

- **No ad** (`none`).
- **Custom ad**, written on the post, of one of four types (`custom-ads.ts`):
  - **Text ad** (`text`): the T-Letter light-grey box, text and an optional link (`<slot>_ad_text` / `<slot>_ad_link`). Optional `sponsor` (shown as "[Sponsored by …]" after the text) and `look` (`box`, the default, or `plain`: a bold underlined link with no box). On a post these two live in `<slot>_ad_custom` as `{ type: "text", sponsor, look }` (the text and link stay in their columns, never copied); in the ad library the whole ad is JSON.
  - **Ribbon space ad** (`ribbon`): a news-card link. Headline, a short text, a source line (optional small icon `sourceIconId` and name `source`) and a square image on the right (`imageId`); the whole card is one tracked link. Style: background, border, headline color and sizes (no alignment). JSON in `<slot>_ad_custom`.
  - **Space ad** (`space`): an optional small uppercase label above the headline (`eyebrow`, e.g. "Sponsored"; max 40 characters), headline (a link), an optional italic subheadline (`subhead`), an uploaded image, short text, then either a "Details here" link or a button (the writer picks; `button` null = link). Layout `top` (default: headline, image under it, then text and link/button), `side` (image on the right of the text; above it on phones) or `left` (headline and subheadline across the top, the image floated left with the text wrapping around it, the button under both; image full width on phones). Stored as JSON in `<slot>_ad_custom`.
  - A space ad's text is written in the shared rich-text editor (images, embeds, headings, quotes, dividers and the HTML view turned off) and stored as `html` in the ad JSON (max 8,000 characters). It is cleaned with the rich-text sanitizer on save (`parseCustomField` in `actions.ts`) and again before it is rendered or handed to the editor (`features/miniblog/ad-html.ts`: the public view, the post page and the Ads tab). Every link in it is tracked as an ad link (`customAdLinks` adds them; on the page `rewriteLinks` points them at `/go/` and every link gets `rel="nofollow sponsored noopener"`). Ads written before the editor keep their plain `text`, which opens in the editor converted (`adTextToHtml`).
  - Stack item text (and the older space ad `text`) takes light markup, never HTML (`adTextParagraphs`): a blank line starts a paragraph, `**bold**`, `*italic*`, and `[words]` links those words to the ad's own link.
  - **Space ad stack** (`stack`): a header (e.g. "Further reading") above up to 4 small space ads (headline, image on the right, text, link). JSON in `<slot>_ad_custom`.
  - Space ads and stacks have a **headline alignment** (left, center, right; also the stack header) and optional **headline and text sizes** (`align`, `headlineSize` 12–48 px, `textSize` 11–28 px; null = 19 / 15 px), set as CSS variables on the ad only.
  - Space ads and stacks can have their own **link color** (headline, "Details here" and the stack header; set as `--mb-accent` on the ad only), **background color** and **border color** with a **border thickness** (`linkColor`, `bg`, `border`: `#rrggbb` only, null = the page's own look; `borderWidth` 1–6 px, null = 2). A space ad's button can be **Normal**, **Wide** or **Full width** (`buttonWidth`) and **Normal** or **Large** (`buttonSize`), and can have its own **button color** (`buttonColor`, text color picked for contrast; null = the Mini-Blog's button color) and lines up with the headline alignment.
  The custom content is kept on the post even when the slot is switched to something else, so switching back does not lose it.
  A custom ad can be saved to the library from the post ("Save to ad library as …"): the slot then points to the new library ad.
- **From ad library** (`lib:<id>`): an ad from the Mini-Blog's **ad library** (`text_sites.ad_library`, JSON, up to 100 ads). The library ad is the one record of that ad: editing it on the Ads tab changes every post that uses it; removing it sets those slots back to no ad.
- **Ad zone** (`code:<zone id>`): one of the Mini-Blog's ad zones.

Every custom-ad and library-ad link is a tracked **Ad** link (`text_links`, kind `ad`, labelled with the headline). Images are uploads stored on the Mini-Blog (`funnel_assets`, kind `post_image`, `uploadAdImage`), kept by id, and only the Mini-Blog's own images are accepted on save.

The **Ads tab** shows a map of where the three slots sit (with how many posts use each), the **Ad library** (each ad's name, type, the posts that show it, its clicks and click rate, with Edit, Remove and "+ Add an ad"; anyone with `miniblog.write` edits it, every change audited as `miniblog.ad_library.*`), then the ad zones. A library ad's clicks are the clicks on its own links on the posts that show it (`libraryAdStats`).

**Ad zones** are ad network tags saved once per Mini-Blog on the Ads tab (`miniblog.manage`; `text_sites.ad_codes`: Kevel, Taboola, AdSense, custom HTML). The Ads tab lists every zone with a **live preview** (loaded only when someone clicks **Load live preview**: loading asks the network for a real ad, which networks can count as an invalid impression) and the posts that use it. Previews (Ads tab and the post editor) run the code in a sandboxed iframe (`allow-scripts`, no same-origin: no access to PubCommand's cookies or pages); some networks only fill ads on their approved domain, so an empty preview can still work live. On public pages the code is inserted and its `<script>` tags are re-created so they actually run (`AdCodeRunner` in `features/miniblog/tracker.tsx`; markup set with innerHTML never runs scripts). Tags that rely on `document.write` cannot load after the page; networks give an async tag. Only admins edit zones, every change is audited, and removing a zone sets posts that used it back to no ad.

## Stat engine (`stats.ts`, `engagement.ts`, `features/miniblog/stats.ts`, `features/miniblog/tracker.tsx`)

The T-Letter engine plus engagement. A small first-party tracker on public pages (`MiniBlogTracker`, with a `<noscript>` pixel fallback) loads the view pixel (`GET /b/<site>/px?p=<post>&ref=<referrer host>&<the page's own query>`); the `/go/` click redirect and the beacon carry the same anonymous cookie (`mb_vid`). Unique = distinct visitor ids (rows without one count singly).

- **Views**: each view stores the visitor's **tracked URL parameters** (`text_views.params`), the **referrer host** and the **device** (mobile/tablet/desktop). Tracked parameters are the organization's list from **Funnels → Settings** (utm_source, utm_medium, utm_campaign, utm_content, utm_term until an admin saves another list, custom keys allowed) with its first/last-touch attribution: one list for both apps, not a copy. A visitor keeps their values in the `mb_prm` cookie (90 days), so their later clicks carry them (`text_link_clicks.params`).
- **Time on page and scroll** (a post's own page only; the home page counts the view but not time or scroll, since it also shows the archive): the tracker counts time while the page is visible and the reader was active in the last 30 s, and the deepest scroll, and sends `POST /b/<site>/px` `{ p, ms, s }` (sendBeacon) when the reader hides or leaves the page. It is stored on that visitor's latest view of the post in the last 6 hours (`active_ms`, capped at 30 minutes; `scroll_pct`) with `GREATEST` in SQL, so a stored value never goes down. Beacons without an `Origin` header, from another origin, without a visitor cookie, or from a visitor with no view of the post in the last 6 hours are ignored.
- **Clicks**: per link clicks/unique/CTR typed **Ad** (custom-ad links and ad zones), **Button** (the action button) or **Content** (body). A click inside an ad zone (a link in the network's code, or focus moving into its iframe) is sent as `{ p, z: "<top|content|bottom>:<zone id>" }` and stored on a `text_links` row with url `adzone:<slot>:<zone id>` (kind `ad`, created on the first click; only a zone the post really shows is accepted; at most one per visitor, post and zone per minute; never a redirect target). Zone clicks are an **estimate**: the network owns its links and iframes, so an iframe click is counted when focus moves into the zone's iframe while the pointer is over that zone.
- Per post: views, unique views, **avg time on page**, **read to the end** (scrolled 90%+), clicks, unique clickers, CTR (unique clickers ÷ unique views), ad clicks, **what was clicked** (every link, the button, custom ads and ad zones), and **where readers came from**: a table per tracked parameter, referrer and device with views, unique, clicks and CTR per value (`loadPostTraffic`). The posts table and Stats tab show avg time; the post page shows everything.

**Reset stats** (post page → Stats, anyone with `miniblog.write`): sets `text_posts.stats_reset_at` to now, and every stats query leaves out that post's views and clicks from before it (`SINCE_RESET` in `features/miniblog/stats.ts`: the post stats, traffic tables, site totals, library ad and Calendar stats, and the Brain note's view count). No rows are deleted, so **Undo reset** clears the date and brings them back. Audited as `miniblog.post.stats_reset` / `miniblog.post.stats_reset_undone`.

Bots, link scanners, data-center clicks and previews are left out. Shown on the Posts and Stats tabs, the post page, and the Calendar (chip in the list and month views, full box on the issue page). Time, scroll, referrer, device and parameters are recorded from this release on; older views show "—".

## Public URLs (org host, no sign-in)

- `/b/<site>`, `/b/<site>/<post>`, `/b/<site>/subscribe` are canonical; `/b/<site>/px` is the view pixel (GET) and the engagement beacon (POST). Every link PubCommand builds uses `/b/`.
- `/t/<site>/…` (the old text-letter path) serves the same pages, so links already sent out keep working.
- `middleware.ts` rewrites both to `apps/web/src/app/sites/public/[slug]/{b,t}/…`; the `t/` route files only re-export the `b/` ones.
- Links inside the pages are built from the browser path (`publicBaseFor` in `paths.ts`), so a custom domain that maps its root to `/b/<site>` (Settings → Domains, group "Mini-Blogs") works unchanged.
- Links the admin shows (Preview, Public link, post links, the Calendar issue's link) use the Mini-Blog's custom domain when one is Active, the PubCommand address only when there is none; Preview links carry a signed token so drafts open on the domain too (`docs/DOMAINS.md`).

Admin preview: `?preview=1` shows drafts and scheduled posts. Previews never record views or opt-ins.

## Pure code (this folder, unit tested in `miniblog.test.ts`)

- `sms.ts`: email consent text and `captureEmailOptin` (refuses a form that showed stale consent text); phone formatting/masking only for showing SMS opt-ins collected before SMS sign-up was removed.
- `custom-ads.ts` (custom ad types, the ad library; tests in `custom-ads.test.ts`), `themes.ts`, `ads.ts`, `mediums.ts`, `stats.ts`, `post-fields.ts`: see above (tests in `tletter.test.ts`).
- `site.ts`: slugs, go-live checks, colours, CSV, excerpts, `postState`, the Brain note.
- `paths.ts`: canonical `/b/` paths and the link base for `/b/`, `/t/` and custom domains.
- `time.ts`: org time zone ↔ UTC (a copy of the Funnels helper so the apps stay independent).

## Data

Tables `text_sites`, `text_posts`, `text_optins`, `text_views`, `text_links`, `text_link_clicks`, `miniblog_settings` (models in `packages/db/prisma/schema/miniblog.prisma`). The names are kept from before the rename so no data moved. Uploaded logos still live in `funnel_assets` (owner = site id).

## Rules worth keeping

- Rich text is sanitized on save and again on render (`features/miniblog/sanitize.ts`).
- Phone numbers are PII: only the `miniblog.publish` CSV export carries them, and each export is audited. Elsewhere they are masked.
- The Brain gets post text and aggregates under `sourceRef` `tletter-post:<id>` (kept from before the rename, so existing notes update instead of duplicating).
- A post on a Mini-Blog with a Calendar code is one Calendar issue from the moment it is created, on its publish date, of type Issue (the medium is named in its notes): Drafting (draft, or waiting for approval) → Scheduled → Sent. Every save updates it (idempotent through `text_posts.calendar_issue_id`); deleting the post removes the issue unless it was Sent; restoring puts it back.

## Link-click tracking and the calendar job

- On save every http(s) link in a post (and its button) becomes a `text_links` row (`links.ts`). Public pages point links at `/b/<site>/go/<id>`, which records a `text_link_clicks` row (flagged when it looks automated) and 302s to the URL stored on that row only: no open redirect. Counts show per post in the editor and the posts table.
- Job `miniblog.calendar-status` (every 5 min) moves a post's Calendar issue from Scheduled to Sent once the post is live.
- Post images upload into `funnel_assets` (kind `post_image`) and are served at `/b/<site>/asset/<id>`.
