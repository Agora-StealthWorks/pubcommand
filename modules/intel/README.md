# iSpy: My captures (Intel)

The app is called **iSpy** in the product and lives at `/ispy` (old `/intel` links redirect). Its code, route folders and permissions (`intel.*`) keep the name Intel.

The `intel` module is shown as **iSpy**: its main screens are the shared iSpy feed (see `modules/ispy/README.md`). This file covers **My captures**, the part that stays private to one brand: publication mail and videos an organization uploads or syncs itself. The product calls the publishers a brand watches **Publications** (the code and tables still say `competitor`, e.g. `IntelCompetitor`, `/ispy/competitors`). Permissions `intel.read` (view) and `intel.write` (change). Plan entitlement `intel`. Data belongs to the current brand and never reaches other organizations.

## Screens
- **Inbox** (`/ispy/captures`): publication emails with filters (publication, type, date range, search, and list / expert / topic), plus **Export CSV** of exactly what is filtered.
- **Email** (`/ispy/emails/<id>`): sanitized HTML in a sandboxed iframe (remote images blocked unless turned on), plain text, links, the AI extraction, its list/experts/topics, the captured **landing page** (text only, "Fetch page" re-runs extraction with it), manual publication assignment, raw `.eml` download, Send to Promo Analyzer.
- **Promo Radar** (`/ispy/radar?week=YYYY-MM-DD`): one week grouped by publication, promos merged across re-sends, new promos flagged, recurring angles, and an AI read when a key is set.
- **Videos** (`/ispy/videos`, `/ispy/videos/<id>`; in the admin console this is **VidRipper** at `/intel/videos`, matching OxfordHub's VidRipper): paste a sales page, webinar replay, YouTube, Vimeo or Wistia link. A background capture finds the player on the page, downloads it (yt-dlp, max 480p) and:
  - **Transcript**: with `REVAI_ACCESS_TOKEN` set, **Rev AI** transcribes every video automatically (audio uploaded in 20-minute parts, plain text, no speaker labels); the platform's captions are only the fallback when Rev AI fails. Without a Rev AI token: platform captions first, else Whisper if configured. `INTEL_STT_PROVIDER` forces one.
  - **The transcript is the promo.** When the organization has Promo Analyzer (`promo-studio`), every capture with a usable transcript (200+ characters) is sent there automatically as a text promo and analyzed at once (audited `promo.created`, source `intel-video:<id>`). The "Send transcript to Promo Analyzer" button stays for older captures; a video is only ever sent once.
  - **Screenshots**: 12 evenly spaced JPEGs (up to 1280 px wide; `INTEL_VIDEO_SCREENSHOTS`, max 30), each opens full size, and **Download all (.zip)** (`/ispy/videos/<id>/screenshots`).
  - The page text is kept as its landing page, then the same AI extraction as emails runs. The video file is deleted. Transcript download, re-capture, publication assignment.
- **Publications** (`/ispy/competitors`): name, brands/products, websites, sender addresses and domains, notes, tags; one-click publication from an unmatched sender domain; CSV export per publication (column `publication`).
- **Registry** (`/ispy/experts`, `/ispy/lists`, `/ispy/topics`, `/ispy/registry/<id>`): experts/gurus, sender lists/newsletters (with a category: free, paid, hotlist, marketing) and topics, with counts, filters, aliases, ignore, merge and "Rebuild links".
- **Add emails**: `.eml` / `.mbox` upload (up to 50 MB) or paste.
- **Gmail**: Google OAuth (read-only), Sync now, a Gmail search filter, Disconnect.
- **Settings**: weekly digest (Slack incoming webhook stored encrypted, and/or team emails), "send last week's now", and whether landing pages are fetched automatically.

## Code
- Pure, unit-tested (`intel.test.ts`, `capture.test.ts`):
  - `mime.ts`, `ingest.ts`, `match.ts`, `links.ts`, `extraction.ts` (email and video prompts), `radar.ts`, `gmail.ts` as before.
  - `url-guard.ts`: the SSRF guard (scheme, port, private names, every resolved address public incl. IPv4-in-IPv6) and a redirect loop that re-checks each hop.
  - `landing.ts`: landing-page parsing (title, description, h1–h3, text, links) and the prompt block.
  - `video.ts`: platform detection, embed discovery, captions to text, screenshot times, the speech-to-text clients (Rev AI, Whisper-compatible), which one runs first (`sttFirst`: Rev AI before captions) and the capture pipeline with injected tools.
  - `registry.ts`: name keys, resolving names and senders to entries, merge plans.
  - `digest.ts`: the Slack/email/text digest. `csv.ts`: exports (formula-safe cells).
- Server side (`apps/web/src/features/intel/`): `server.ts` (store, match, extract, radar, Promo Analyzer), `gmail.ts`, `net.ts` (guarded HTTP with connect-time address checks), `landing.ts`, `registry.ts`, `video.ts` (queue, one capture at a time, extraction, the automatic Promo Analyzer send), `video-tools.ts` (yt-dlp/ffmpeg), `scheduled.ts` (shared by jobs and the cron route), `settings.ts`.
- Jobs (`apps/web/src/jobs/intel-*.ts`): `intel.gmail-sync` (every 3 h), `intel.radar` (Mon 6:10 ET), `intel.digest` (Mon 8:05 ET), `intel.video-capture` (every 5 min; a paste also starts the capture at once).
- Routes: `/api/intel/gmail/callback`; `/api/intel/cron?job=sync|radar|all` (kept for external schedulers, `Authorization: Bearer $INTEL_CRON_SECRET`); `/ispy/export?kind=emails|videos&…` (CSV).

## Rules
- The AI never supplies facts. Prices are as the email, page or transcript states them; the landing page must be one of the parsed links.
- Everything fetched for a user (landing pages, video pages, media) passes the URL guard first; the HTTP client re-checks the address it actually connects to. yt-dlp gets only guarded URLs (its own follow-up requests to the platform CDN are outside our guard).
- Commercial emails teach the brand Brain (`intel-email:<id>`), videos (`intel-video:<id>`), the radar (`intel-radar:<brandId>:<week>`).
- Without `ANTHROPIC_API_KEY`, emails and videos are still stored, matched and linked, and the UI says why there is no extraction.
