# Funnels

Route `/funnels`, per brand. Rebuilt to work like the old OxfordHub **Launch Funnels** app (PLF): same rules, same flows, same public layout. (Text-letter sites live in **Mini-Blog**: `modules/miniblog`, route `/mini-blog`.)

- **Launch funnels**: a **waitlist** page with a big countdown and the agenda before the start → day-by-day **modules** (video or text) with thumbnail navigation, resources and a timed call to action → a close page or redirect. **Evergreen** (pre-recorded) or **Live** (a module sends people to the livestream room while live, then becomes its replay page).
- **Microsites**: a block-built home page is the front door, with the modules and pages around it.

Permissions: `funnels.read` (see everything, stats, previews), `funnels.write` (build and edit), `funnels.publish` (publish/unpublish, opt-in exports, header code, delegates, delete). A per-funnel **delegate** may edit one funnel without `funnels.write`. This replaces the old app's "hub admins + Delegate rows" gate.

## Builder (grouped tabs, presets, advanced options)

**New funnel presets**: Live challenge · Evergreen launch · Docuseries (expiring episodes) · Microsite (`presets.ts`). A preset only fills starting values for existing settings; everything stays editable.

The builder's tabs are gathered into nine groups (each tab keeps its `?tab=` key, so links and saves land where they did; a group with several tabs shows them as a second row): **Setup & publish** (Setup, Publish) · **Design** · **Schedule & access** (Mode & schedule, Progression & messages) · **Modules** · **Pages** (Home page or Waitlist page, Pages & links, Hosts, Close page) · **Countdowns & bars** (countdowns, locked video box + deadline bar) · **Offer section** · **Links** · **SMS forms** · **Advanced** (Advanced, Delegates). A **Show advanced options** switch (remembered per browser) hides rarely used settings (calendar invite details, join early / today's session, lock-first-module, force-unlock, hide passed, build mode, page messages, bar spacing and dismiss, locked-box colours, what happens at zero). Hidden fields still submit, so saving never loses a value.

The tabs themselves: Setup (publish checklist, name, link, custom domain) · Mode & schedule (type, evergreen/live, add-to-calendar, between sessions, session-day countdown, "join today's session", join early, timing, close behaviour) · Progression & messages (A–D, lock the first module, email force-unlock, lock passed modules / hide them from the nav, release countdown, build mode, every page message) · Modules (list + editor: type, live session, video, unlocking, agenda box, CTA, SMS form, calendar buttons, resources) · Pages & links · Waitlist page / Home page (+ agenda settings) · Hosts · Deadline bar · Design · Close page · Links · SMS forms · Advanced (code, favicon, unpublish/delete) · Delegates · Publish. The header has Stats, Preview, **Preview as of** (time travel as a first-time visitor), Duplicate and Publish. **Duplicate** makes a draft copy with new unlock links, and copies every uploaded image the funnel uses (logos, thumbnails, block, package and badge images, host photos) to the copy, pointing the copy at them: a funnel only shows its own uploaded images (`modules/funnels/asset-copy.ts`). Opt-ins and stats are not copied. Old tab links (`?tab=branding`, `?tab=emails` → Links) still work. The funnel type is shown as “Launch funnel” or “Microsite”, never “waitlist”.

## Docuseries episode pages

A docuseries (the preset sets all of this up) is an evergreen, per-viewer funnel where each episode opens on its day and **expires** after its access window:

- **Access window**: Progression & messages → “Each module stays open for (hours)” (`Funnel.accessHours`, per-module override `FunnelDay.accessHours`). A module that has opened locks again as `expired` that many hours later (“Access expired” + the `lockedExpiredMsg`, with a Get full access button to `#offer`). Open time = the start (first module, or all-open funnels) or the module's scheduled unlock; watch % and link-key modules have no fixed open time and never expire; live modules never expire. The front door goes to the open episode, between episodes to the next one's countdown, and once every episode has expired the funnel is closed for that viewer. Tests: `docuseries.test.ts`.
- **Design tab → Episode list** (`Funnel.navLayout`): thumbnail strip above the video (`strip`), the **strip with titles and status** (`strip_status`: each tile shows the episode title and its status line, scrolls sideways on phones), or an **episode list beside the video** (`sidebar`, stacks under it on phones). Status lines: Access expired / Expires in 22 hrs 51 mins / Available in 2 days. Locked thumbnails can be blurred (strip with status and list). Microsites have no episode list.
- **Countdowns & bars tab**: countdown style **boxes or flip clock** (every countdown), what happens at zero (reload into the page / stay), countdown tile colours; the **locked video box** (minimal = headline + countdown, box/text colours; e.g. black with “Episode 2 starts in…”, title token `{day}`).
- **Deadline bar** additions: position **In the header** (logo · message + flip clock · button in one sticky bar; phones show the message, clock and button, without the logo) and target **When the episode on screen expires**. Buttons may point to `#offer`.
- **Offer section tab**: the home page block builder, saved as `Funnel.offerBlocks` and shown under every module (anchor `#offer`; turn it off per module with “Show the offer section under this module”). New block types (also on home pages): **Pricing** (1–3 packages: optional package image, price, crossed-out price, badge, features, bonus value stack `Name | $value`, order link that can open in a new tab, highlight, and a colour: accent, second accent or highlight; a features or bonus line starting with `~` shows crossed off with a ✕, for what a package leaves out), **Testimonials** (quote, name, stars, optional photo), **Logo strip** (upload each logo or give an https link), **FAQ** (opens on click), **Episode grid** (every module as a card with its **short description**, `FunnelDay.summary`, set in Modules → Short description, and an Unlock button), **Star rating** (an overall score such as “4.9 out of 5” with partly filled stars, review count and source; only for real ratings). Headline accent parts and Button blocks can use any of the three design colours; buttons can open in a new tab. The Countdown block can count to the episode's expiry; Meet your hosts shows six, then **Load more**.
- **Locked teasers**: a module resource with the style “Locked teaser” shows a lock (e.g. Download transcript / audio / video) and links to `#offer` or a URL. Clicks on offer buttons, teasers and the episode grid count as the click kind `offer` (and as offer clicks in the parameter breakdown).

## Design: fonts, colours, layout

On the Design tab (`design.ts`, stored in `Funnel.design`; agents set the same fields with `save_funnel_editor`):

- **Partial saves**: `save_funnel_editor` part `design` merges what it is sent into the saved design section by section, so sending only `{ page: { font } }` or only the logo leaves everything else as it was.
- **Fonts**: a body font and a separate **heading font** (titles, block headings, prices; “Same as body” by default). Both Google Fonts load in one stylesheet. Choices: System, Classic serif, Inter, Montserrat, Lato, Merriweather, Playfair Display, Instrument Serif, Instrument Sans, DM Serif Display, Source Serif 4, Oswald, Roboto, Open Sans (`FONTS` in `design.ts`; agents get the keys in `get_funnel_editor` → `choices.fonts`). Instrument Serif and DM Serif Display come in one weight, so bold headings in them are drawn by the browser.
- **Colours**: accent, plus a **second accent** (e.g. gold for a premium package) and a **highlight** (e.g. red: “was” prices, crossed-off lines, urgency). Unset, both follow the accent. Blocks pick one through their colour setting.
- **Buttons**: hover colour, size (medium / large / extra large ≈ 16 × 64 px padding), CAPITAL LETTERS, and a focus ring for keyboard users. Button blocks and pricing packages can override colour, size and corner radius.
- **Header**: colour strength (below 100 % the page shows through, with a light blur; also applied to the deadline bar when it sits in the header, which replaces the header on module pages), stay at the top while scrolling, and a separate **phone logo** (under 768 px; also shown in the header bar on phones, where the main logo is hidden).
- **Episode list and countdowns**: row, hover / current row and divider colours, the “Expires in…” text colour, size and weight (automatic = the open episode in bold, normal, or bold), play circle colour, how strongly locked thumbnails are blurred; countdown size, message font (body or heading), and whether to show the HOURS / MINUTES / SECONDS captions and the colons.
- **Sharing**: a share image (1200 × 630) and text used as the link preview (`og:image`, `og:description`, Twitter card) on every page of the funnel.
- **Layout**: page column width (600–1600 px, default 960), video + episode list width (default 1440), episode list width (default 440), video corner radius (0–40 px) and the frame around the video (0 = no frame, edge to edge).

## Block backgrounds

Every block's Style has a background colour and, under **Gradient and background image**, a second colour for a **linear gradient** (Background → Gradient to, at an angle) or a **radial glow** (the glow colour in the middle, top or bottom, fading to the background), plus an optional **background image** (upload or https) with the colour laid over it at a set strength (`BlockStyle.bg2`, `gradient`, `angle`, `radialAt`, `imageAssetId`, `imageSrc`, `imageDim`; CSS from `blockBackground` in `blocks.ts`). For a **radial glow, `bg2` is the centre (glow) colour and `bg` the outer colour**; for a linear gradient it runs `bg` → `bg2`. **Share this background with the next block** (`groupWithNext`) joins consecutive blocks into one band painted with the first block's background, so a glow or gradient runs across a whole hero without seams (each block keeps its padding and alignment; `blockGroups`).

## Block options (offer section and home page)

- **Pricing**: card width for the block, or **per card** (e.g. Basic 384 px beside Gold 448 px), a small letter-spaced **line above the features** per card (“HERE'S WHAT YOU'LL GET:”), features as bullets or **check marks** (with their own colour), a **card shadow**, prices in the heading font at a set **price size** (0 = automatic 36–48 px) and a **name size** (0 = 24 px), package names and prices **left or centred**, the **“was” / “Normally” price** in the highlight colour or faded card text, crossed out or not, beside the price or above it, the package image at the **top of the card or under the price**, and **fold on phones** (only the highlighted package starts open; the open one shows a “name | price” row or its full name and price as on wide screens). Blocks saved before these settings keep the red “was” price beside the amount. Per package: its own **price size and name size** (0 = the block’s, e.g. Basic 60 px beside Gold 72 px), card and text colours, button colour / text colour / corner radius / capitals, a **badge image** above the card, **push down** (a shorter card beside a taller one on wide screens), and passing the visitor's tracking values to the order link.
- **Button**: colour, size, corner radius, capitals, full width, new tab, and **pass the visitor's tracking values** (`utm_…`, first or last touch per the org's Funnels settings) to a web address, so the order system sees the source. Such buttons count as offer clicks.
- **Bonus stack** (check mark colour of its own): cards with a cover image (left; covers can alternate sides on wide screens, or each bonus picks left / right; cover width 120–480 px; stacked on phones), a value label (“Value: $36”), a title in the heading font and check-mark bullets.
- **Meet your hosts**: columns (automatic or 1–4), photo shape (circle, rounded, square), card colour and how many show before **Load more** (0 = all). Large photos and heading-font names with three or four columns. Hosts themselves are added on the Hosts tab (the block links there).
- **Testimonials**: 1–3 columns and **Read more** for long quotes.
- **Episode grid**: 2–4 columns, card colour, a play circle on open modules, and a different button text and look for modules not open yet (e.g. “Unlock Now” as a dark outlined button with a padlock).
- Headings and titles keep up to 400 characters (`MAX_TITLE`); anything longer is cut, and the saved blocks are returned to agents so they can see it.
- Builder hints that mention another tab link to it; the link opens in a new browser tab, so nothing unsaved is lost.

## Episode page order

Title, video, then the module's **locked teasers**. With Design → Layout → Module title **Below the video**, the label (“Episode 3”) and title sit under the video with the download buttons on their right (stacked on phones). Otherwise: (Download transcript / audio / video) right under it. With the episode list beside the video, only the video and the teasers sit next to the list (on phones the list follows straight after them); the notes, calendar, SMS form, previous / next, agenda, call to action and other resources come below. In the header bar, the clock tiles use the countdown tile colour and the digits the bar's digit colour, switched to black or white if they would be unreadable on the tile.

## Images

**Draft images on preview links**: images, thumbnails and logos of a draft funnel are served to a signed preview page too. They are fetched without the page's query, so the image routes read the preview token from the page that asked for them (the Referer, same host only); the token still has to be valid for that funnel. Treat preview links as secrets: anyone with one can view the draft until it expires (about a week).

Every image slot in the block builders has **Upload** (PNG, JPG, WebP or GIF up to 3 MB; SVG is refused because it can carry script) or an https link: image blocks, logo strip logos, package images and testimonial photos (plus the Design tab's logo and backgrounds). Uploads are stored as funnel assets (`funnel_assets`, audited `funnels.asset.uploaded`) and served from `/l/<funnel>/asset/<id>`. Agents upload with `add_funnel_image`, from an https address or the file itself (base64).

## Links (no funnel emails)

PubCommand does **not** send funnel invites, confirmations or reminders. There is no reminder job and
an email opt-in triggers no email. Instead the builder's **Links** tab (`?tab=links`,
`features/funnels/links-tab.tsx`) lists the links a team pastes into its own email tool (Gmail,
Iterable, Mailchimp…): the funnel's main link, every module (`/day-<n>`), and for live funnels
"add every session to your calendar" (`/ics?series=1`). The org's tracked URL parameters appear
as fields, pre-filled with `utm_source=email`, `utm_medium=email`, `utm_campaign=<funnel link>`, and
are added to every link, so Stats can break visitors down by email. When link keys unlock modules
(progression D, or force-unlock), module links can carry the module's key. Each link copies as a
plain URL, a formatted text link, a formatted button (button text and colour, default the funnel's
accent) or the button's HTML. Nothing is saved, so nothing is audited.

Email opt-ins are still collected (waitlist / opt-in blocks) and exported as CSV for the team's
own email tool. The old email templates and send log stay in the database (`funnel_emails`,
`funnel_email_sends`) but nothing reads or sends them, and a duplicated funnel no longer copies
them. Unsubscribe links in emails sent earlier still work (`/l/<funnel>/unsubscribe`).

Every module also shows its **force-unlock link** (`/day-<n>?k=<key>`, opens that module early for whoever clicks it), with the same copy options. It only works once force-unlock links are on (Progression & messages) or with link-key progression; the tab says so.

## SMS forms: where sign-ups go

An SMS form (SMS forms tab) collects a mobile number, optionally an email, and the exact consent text shown.
Every sign-up is stored in `funnel_sms_optins` and in the SMS CSV. To send sign-ups to a texting list, the form picks a
**publication** under **Send sign-ups to** (`funnel_sms_forms.publication_id`, one of the funnel brand's publications).
That publication's own SMS account is set in **Publication Setup → Integrations** (`calendar_publications.sms_*`).
There is no organization-wide or platform-wide SMS account: each publication has its own.

- **Contract**: the Oxford Group "OG SMS Signup" WordPress plugin's API, the same one OxfordHub PLF uses
  (`POST <api> { system, phoneNumber: "1"+10 digits, emailAddress, sourceUrl, consentText, sourceCode, campaignName,
  ipAddress, userAgent, listCode | listCodes[] }` → `{ status: "success" | "failed", message }`). With `system: iterablev2`
  the sign-up lands in Iterable. Pure code in `modules/funnels/sms.ts` (`effectiveSmsTarget`, `smsSignupPayload`,
  `readSmsSignupAnswer`, tested in `sms-signup.test.ts`); sending in `apps/web/src/features/funnels/sms-deliver.ts`.
- **What a form sends**: the form's list code(s), source code and campaign name when filled, else the publication's
  defaults. `?sourcecode=` and `?campaignname=` on the page's address win, as on the plugin.
- **When it is sent**: only when the publication's SMS signup is switched on and complete (API address, system, a list
  code). Otherwise the sign-up is kept in PubCommand only. Previews send nothing.
- **Delivery status**: each opt-in stores `delivery_status` (`sent`, `failed`, or empty = not sent anywhere) and the
  system's message. If the system refuses the phone number, the visitor sees its message and nothing is stored. Other
  failures still show the visitor the thank-you, are kept, and are counted on the SMS forms tab with **Retry failed
  sign-ups** (`funnels.publish`, audited `funnels.sms_optins.retried`). The CSV has `sms_delivery` columns.
- **Safety**: the API address must be public `https://`; the server refuses private network addresses at connect time
  and never follows redirects.
- **Consent defaults**: when a form picks a publication, its blank company, program, privacy and terms fields take the
  publication's SMS consent defaults on save.

## Public URLs (org host, no sign-in)

`/l/<funnel>`, `/l/<funnel>/day-<n>`, `/l/<funnel>/p/<page>`. `middleware.ts` rewrites `/l/*` to `apps/web/src/app/sites/public/[slug]/l/…`. **Custom domains** come from Settings → Domains: a domain whose target is `/l/<funnel>` serves the front door at `/` and modules at `/day-<n>`; `publicBase` returns `""` for that host so every link stays on the domain.
Links the builder shows (header link, Preview, Preview as of, Day 1 and unlock-key links, the Links tab's email links, module and page previews) use that domain when it is Active, the PubCommand address only without one (`funnelLinks` in `features/funnels/guard.ts`); previews carry a signed token so they open on the domain (`docs/DOMAINS.md`).

Preview: `?preview=1` shows drafts; `&as_of=YYYY-MM-DDTHH:mm` (org time zone) time-travels; `&fresh=1` ignores the viewer cookie (as_of or fresh alone also start a preview for signed-in members). Previews never write cookies or stats, but they DO follow the close redirect and the live redirect, so "preview as of" shows the real behaviour.

## Pure code (this folder, unit tested)

- `state.ts`: the ONE state engine. Precedence per module: closed → live now → live upcoming (its own session time, even before the funnel start) → not started → progression lock → video/content → replay pending → coming soon. A live session that already happened opens whatever the funnel start says. Module 1 is never progression-locked unless `lockFirstModule`; live modules follow their session times. With `keyForceUnlock` (B and C) a module's `?k=` link also opens it early. With `lockPassedModules` (B, C and D) a module whose video is open locks again (reason `passed`, pointing at the newest open module) once a later non-live module's video is open; the front door then goes to that newest module, and the funnel's `hidePassedModules` drops passed modules from the navigation strip. `entryDecision` is the front door: closed → home (microsite) → live now → waitlist (unless a live session already happened) → live funnels pick a module by **between sessions** (hybrid / recent / next, calendar day in the org time zone) → module 1. `earlierPendingSession` drives "join today's session". Default live length 3 h. Tests: `state-parity.test.ts` (the old app's scenarios, written fresh), `funnels.test.ts`, `microsite.test.ts`.
- `viewer.ts`: one HMAC-signed cookie per funnel (`pcf_<id>`): visitor id, per-viewer start, watched %, key unlocks, tracked URL parameters. Key = `FUNNELS_COOKIE_SECRET`, else derived from `AUTH_SECRET`.
- `time.ts`: org time zone (`org_settings.timezone`, default America/New_York) ↔ UTC, DST-aware. The old app was Eastern only.
- `video.ts`: **the one place that knows providers**: Wistia (default), YouTube, Vidalytics. Parses links, ids and embed snippets (provider override), strict id patterns, embed/oEmbed addresses, allowed player hosts, progress source per provider. Tests: `video.test.ts`.
- `calendar.ts`: `.ics` + Google links, invite title/description tokens (`{agenda} {topics} {room_url} {page_url} {day} {title} {date} {time} {funnel}`), reminders (`parseReminders`), series invites.
- `links.ts`: resource / homework link lists (button, text link or locked teaser; new tab).
- `presets.ts`: new-funnel presets (type, mode and starting settings; the docuseries offer blocks and locked teasers). Tests: `docuseries-blocks.test.ts`.
- `layout-css.ts`: the public layout (one 960px column shared by header, nav and content; framed 16:9 video; prev/next rows; agenda list/cards; waitlist hero). `design.ts` colours it.
- `checks.ts` (publish checks, incl. text modules, CTA and calendar), `stats.ts` (`funnelReport`: pages, devices, clicks, daily), `traffic.ts` (bot flags, click kinds, devices), `deadline.ts`, `nav.ts`, `blocks.ts`, `emails.ts`, `sms.ts`, `code.ts`, `delegates.ts`.

## Tracking parameters

- **Set once per organization** at **Funnels → Settings** (`/funnels/settings`, `funnels.publish`; linked from the funnel list). Every funnel and microsite in the org, in every brand, inherits it. Stored in `funnels_settings` (one row per org). Each save is audited (`funnels.settings.updated`, target `funnels_settings`).
- **Tracked URL parameters**: a list of query parameter names (chips you add and remove). Until someone saves, it is `utm_source, utm_medium, utm_campaign, utm_content, utm_term`. Names are lowercase `a–z 0–9 _`, up to 40 characters, at most 20. Saving an empty list turns tracking off.
- **Attribution**: *first touch* (default) keeps the first set of values a visitor arrived with; *last touch* replaces it with the newest link that carries any tracked parameter. Sets are never mixed.
- **How it is captured**: the page's `/sync` call reads the tracked parameters from the address of the page it came from (its Referer), keeps them in the visitor's signed cookie (`p` in `pcf_<id>`, size-capped; older cookies without it still work) and stores them on every page view and click (`funnel_events.params`). The front door keeps them when it redirects to a module. Email opt-ins and SMS sign-ups store the visitor's values too (`params` on `funnel_optins` / `funnel_sms_optins`), merged with the form page's address. Values are trimmed and cut to 200 characters. Previews record nothing. Bot flagging is unchanged.
- **Stats**: the funnel's Stats page has **By URL parameter → Break down by** over the org's tracked parameters: per value, visitors, opt-ins, views, offer clicks (CTA, deadline bar, close page and home page buttons) and click rate (visitors who made an offer click ÷ visitors). Each visitor counts once, under their first or latest value (the org's attribution); visitors without it are "(none)". It follows the page's date range and bot filter.
- **Exports**: the email and SMS opt-in CSVs have one column per tracked parameter (plus any older key a row carries).
- Totals per tracked parameter value (visitors and opt-ins, never the visitors themselves) go to the Operations Brain with the rest of the funnel traffic (see Rules). Pure code: `tracking.ts` (key list, picking, first/last touch, cookie budget, CSV columns) and `paramBreakdown` in `stats.ts`. Tests: `tracking.test.ts`.

## Videos

- Wistia: oEmbed (no token) on save fills title, length and a 640×360 thumbnail whenever the video changes; a manual thumbnail always wins. If Wistia can't be reached the save still works and says so (retried after the response).
- YouTube: oEmbed title/thumbnail; `img.youtube.com` thumbnail fallback; progress via the IFrame Player API.
- Vidalytics: no public metadata, so title, length and thumbnail are set by hand. The player loads from `fast.vidalytics.com/embeds/<account>/<embed>/`; progress is read from the `<video>` it renders, else time on the page (the builder says so).
- Watch % from every provider goes through the same `/sync` route, which accepts it only for a module the state engine says is open. Locked modules never render any provider's id; a Wistia poster (no id in it) may still show on the nav tile, as in the old app.

## AI agents

Agents use the builder's ordinary tabs through the page tools (`open_page`, `submit_form`). The
Design, Home page and Offer section editors save structured data from the browser, so agents
edit those with `get_funnel_editor` (the current JSON, the choices and every block type),
`save_funnel_editor` (part `design`, `home` or `offer`) and `add_funnel_image` (an image from a
public https address, or the file itself as base64 with a filename). These go through `/agent-api/funnels/<id>`, which only accepts a valid
agent pass and calls the editors' own save actions, so permissions, validation, sanitizing and the
audit log are the same as for a person. See `docs/AI-AGENTS.md`.

## Rules worth keeping

- Rich text is sanitized on save and on render (`features/funnels/sanitize.ts`); calendar-button embeds (`sanitizeEmbed`) lose scripts, handlers and iframes. Images are Postgres `bytea` (`FunnelAsset`).
- Publishing is blocked by check errors; a published funnel stays live while you edit.
- Countdowns use the server clock (skew-corrected) and only reload when they run out on an open page, never twice in 15 s (`guardedReload`). Locked pages reload themselves when they unlock (`UnlockRefresh`).
- **Funnel traffic teaches the Operations Brain, in aggregate only.** Every night the Master Brain's Operations Brain gets per-funnel totals across all organizations: visitors, views, opt-ins and opt-in rate, offer clickers, device mix, reach per module / episode, and visitors and opt-ins per tracked parameter value (`brain-traffic.ts`, `docs/USAGE.md`). Bots are left out. No visitor ids, emails, IPs, page URLs or person-like parameter values are passed on. The brand Brain still only gets the funnel's structure and agenda (`funnel:<id>`), never traffic.
- Opt-in emails/phones are PII: only `funnels.publish` CSV exports carry them, each export audited.

## Beyond the old app

Microsites and the block home page, the Design tab, email opt-ins (collected for your own email tool; PubCommand sends no funnel emails), SMS forms, Forms embeds, YouTube and Vidalytics videos, notes under a video, bot filtering, delegates per funnel.
