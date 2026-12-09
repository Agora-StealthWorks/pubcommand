# Deploy

Project **divine-nourishment** (shown as **PubCommand** in the Railway dashboard and API, id `8afff6a9-c2db-4be3-8167-6c0a4795de0b`), environment **production**. Merging to `main` deploys the `pubcommand` service. The `railway` coding agent (`.claude/agents/railway.md`) watches deploys and handles hosting and DNS tasks when asked. Do not create services, variables, or domains from this repository. Stephen already provisioned the project. Jeff adds the custom domains on the existing **pubcommand** service. This file is the map.

## Services

| Railway name | What it is | Repo config |
| --- | --- | --- |
| `pubcommand` | Web. Already connected to this repo at the repository root. | `railway.json`, `Dockerfile` |
| `Postgres` | Official Postgres plugin. | `DATABASE_URL=${{Postgres.DATABASE_URL}}` |
| `Redis` | Redis plugin. Present for a later queue. Phase 1 does not attach one. | `REDIS_URL=${{Redis.REDIS_URL}}` |
| `pubcommand-files` | S3-compatible bucket. | `S3_*` below |

### How `pubcommand` is built

Every deploy of `pubcommand` builds from the root `Dockerfile`. `railway.json` pins it (`"builder": "DOCKERFILE"`, `"dockerfilePath": "Dockerfile"`). Railway reads `railway.json` from the repository root on every deploy and its values override the service's own settings.

The service's own settings in the dashboard still say **Railpack**, with no Dockerfile path and no config file path. That is the stored default that `railway.json` overrides, not the builder that ran. Do not read the builder from the service settings (`serviceInstance.builder` in the API). A deployment that is still **BUILDING** also shows `RAILPACK` with no Dockerfile path in `meta.serviceManifest.build`: Railway fills in the values from `railway.json` once the build finishes, and from **DEPLOYING** on it shows `DOCKERFILE`. So read the builder only after the build has finished, or from the build logs. To see what a deploy used, read the deployment: `meta.serviceManifest.build.builder` (should be `DOCKERFILE`, `dockerfilePath` `/Dockerfile`), `meta.propertyFileMapping` (lists the fields taken from `railway.json`), or the build logs (`load build definition from Dockerfile` and the `[build n/17]` / `[runner n/6]` stages).

Keep `railway.json` at the repository root under that name. If it is renamed, moved or deleted, the service falls back to Railpack. To make the dashboard match, Stephen can set the service's builder to **Dockerfile** and its config file path to `/railway.json` (Settings → Build and Settings → Config-as-code). That changes nothing about how deploys build today.

The web start command is `sh scripts/start-web.sh`. It applies migrations, ensures the super admin exists, then starts Next.js. The super admin has no password unless `SUPERADMIN_PASSWORD_HASH` is set. When that bcrypt hash is set, every boot writes it onto the super admin user and leaves staff TOTP enrollment unchanged.

The worker is not a second service yet. Add one in the same project from this repository and set its config file to `railway.worker.json` (root of the repo). It uses the same image and `sh scripts/start-worker.sh`. Do not point the existing `pubcommand` service at the worker file.

## Environment variables

Set these on the **pubcommand** web service. Reference syntax is copied into the service variables. Do not paste secret values into git.

| App variable | Required | Railway value |
| --- | --- | --- |
| `DATABASE_URL` | yes | `${{Postgres.DATABASE_URL}}` |
| `AUTH_SECRET` | yes | long random string Stephen generates |
| `ROOT_DOMAIN` | yes | `pubcommand.com` |
| `SUPERADMIN_EMAIL` | yes for boot | `Stephen@onenationfinancial.com` |
| `SUPERADMIN_PASSWORD_HASH` | no | bcrypt hash (`$2a$` or `$2b$`). When set, every boot writes it onto that user. |
| `RESEND_API_KEY` | no | Resend API key. When unset, magic links are written to server logs as `[magic-link]` and are not shown on the page. |
| `RESEND_WEBHOOK_SECRET` | no | Signing secret (`whsec_…`) of the Resend webhook to `https://app.pubcommand.com/api/webhooks/resend`. Turns on opens, clicks, deliveries and bounces in the email logs (`docs/EMAILS.md`). Unset: those columns show "—". |
| `EMAIL_FROM` | no | From address for those emails. Defaults to `login@pubcommand.com`. PubCommand's system emails (invites, sign-in links, password resets) use only its address; their From name is set in Admin → Emails → Layout (default PubCommand). |
| `EMAIL_LOGIN_ENABLED` | no | `true` shows "Email me a link" on the login page. Unset (the default) means password login only; invite links still work. |
| `REDIS_URL` | no, read if set | `${{Redis.REDIS_URL}}` |
| `S3_ENDPOINT` | no, read if the whole set is present | `${{pubcommand-files.ENDPOINT}}` |
| `S3_BUCKET` | same | `${{pubcommand-files.BUCKET}}` |
| `S3_ACCESS_KEY_ID` | same | `${{pubcommand-files.ACCESS_KEY_ID}}` |
| `S3_SECRET_ACCESS_KEY` | same | `${{pubcommand-files.SECRET_ACCESS_KEY}}` |
| `S3_REGION` | same | `${{pubcommand-files.REGION}}` |
| `OPENROUTER_API_KEY` | for AI | OpenRouter key for AI calls people make in the app. When set, OpenRouter is the AI provider (`docs/AI-PROVIDERS.md`). |
| `OPENROUTER_API_BG_KEY` | no | OpenRouter key for AI calls made by scheduled jobs, so they have their own spending cap. Unset: jobs use `OPENROUTER_API_KEY`. |
| `OPENROUTER_API_DEV_KEY` | no | OpenRouter key used only when `NODE_ENV` is not production (local machines). Ignored in production. |
| `AGGREGATOR_X_MODEL` | no | The model Content Aggregator uses to search X when a feed has Scan X on. Default `x-ai/grok-4`. Any OpenRouter `x-ai/` model searches X natively. |
| `AI_PROVIDER` | no | `openrouter`, `anthropic` or `bedrock`. Unset: OpenRouter when its key is set, else Anthropic. Set `anthropic` to switch back at once. |
| `ANTHROPIC_API_KEY` | no | Only for `AI_PROVIDER=anthropic` (the fallback). |
| `CHROMIUM_PATH` | no | Headless Chromium for platform AI agents' `screenshot_page` and `qa_page` (`docs/AI-AGENTS.md`). The Docker image installs Alpine's `chromium` and sets `/usr/bin/chromium` (also the default). Without a Chromium there, screenshots say they are not set up and `qa_page` skips its browser check. |

`APP_URL` is optional. Magic links use the request host. `AUTH_DEV_EXPOSE_LINKS` must stay unset in production; the login page never shows the link when `NODE_ENV` is production. Set `RESEND_API_KEY` so those links are emailed. With no OpenRouter or Anthropic key, AI features say the key is not set and save their input without an answer.

Worker service, when added:

| Variable | Required |
| --- | --- |
| `REDIS_URL` | no. Set to `${{Redis.REDIS_URL}}` so the boot probe can see Redis. |
| `PORT` | Railway sets this. |

The worker does not need `DATABASE_URL`, `AUTH_SECRET`, or the `S3_*` variables in Phase 1.

## Reporting (Agora sales)

No new environment variables. The `pubcommand` web service runs the `reporting.sales-capture` (hourly at :11 ET) and `reporting.sales-history` (every 5 minutes, only while an import runs) jobs. They read Google Sheets with the service account saved in Admin → Track Record, or the public CSV when a sheet is shared "anyone with the link". `docs.google.com` and `sheets.googleapis.com` must be reachable from Railway (they are). It also runs `promo-model.pull` nightly (11:13 PM ET), which recomputes the Promo Model's same-list pull from the saved sales, and `promo-model.brain` monthly (1st, 6:47 AM ET, and once on boot if its notes are missing), which writes the Promo model Master Brain notes; no variables.

## AI Agents MCP jobs

No new environment variables. The `pubcommand` web service runs `agents.mcp-advisor` nightly (5:23 AM ET:
the MCP Advisor's 7-day report in Console → AI Models → MCP Advisor; it uses the AI key, background lane, and
falls back to a findings-only report without one) and `agents.calls-retention` nightly (4:41 AM ET: removes
`ai_agent_calls` rows older than 180 days in batches, and MCP Advisor reports older than a year).

## iSpy service

iSpy's background work (MachineMail polling, legacy Gmail sync, following email links to landing pages, trends, digest, the iSpy import) runs on its own Railway service so it never slows the web app. Same repository, same image, same Postgres and bucket.

**Today the `ispy` service has not been added.** The web service has no `JOBS_EXCLUDE`, so it runs the iSpy jobs itself. Add the service with the steps below when iSpy's work starts slowing the web app. The `pubcommand-files` bucket exists (the web service's `S3_*` variables point at it); Railway's API lists buckets separately from services.

1. In project **divine-nourishment**, add a service from this repository named `ispy` and set its config file to `railway.ispy.json`. It starts with `sh scripts/start-ispy.sh` (the web app with only `ispy.*` jobs; migrations stay on the web service). It needs no public domain.
2. Variables on **ispy** (reference syntax where shown):

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
| `AUTH_SECRET` | `${{pubcommand.AUTH_SECRET}}` (must match the web service: it encrypts Gmail tokens and signs image URLs) |
| `ROOT_DOMAIN` | `${{pubcommand.ROOT_DOMAIN}}` |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION` | the same references as the web service |
| `OPENROUTER_API_BG_KEY` | `${{pubcommand.OPENROUTER_API_BG_KEY}}` (one small call per new email copy; one paragraph per feed per week; all iSpy calls are jobs) |
| `MACHINEMAIL_API_KEY` | the MachineMail API key (`mm_live_…`) |
| `MACHINEMAIL_DOMAIN` | `me.pubcommand.com`: new iSpy inboxes are created there (existing ones keep their address). Unset = `machinemail.dev` addresses |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | copied from the old iSpy service, so the imported Gmail tokens keep working |
| `ISPY_LEGACY_DATABASE_URL` | the old iSpy service's `DATABASE_URL` (read only; only needed for the import) |
| `JOBS_INCLUDE` | `ispy.` (start-ispy.sh sets it by default) |

3. On the **pubcommand** web service add `MACHINEMAIL_API_KEY` (and `MACHINEMAIL_DOMAIN` if used), `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, and `JOBS_EXCLUDE=ispy.` once the `ispy` service is running. Until then the web service runs the iSpy jobs itself. The web service serves the MachineMail webhook (`https://app.<ROOT_DOMAIN>/api/ispy/inbound/machinemail`) and the image proxy; it only stores mail, and the `ispy` service does the rest.
4. In Admin → iSpy → Settings press **Register MachineMail webhook** (it stores the signing secret), or set `MACHINEMAIL_WEBHOOK_SECRET` to a webhook you created yourself.
5. Optional: `ISPY_INBOUND_SECRET` (16+ characters) enables `POST /api/ispy/inbound` for another inbound-mail service; `ISPY_INBOX_DOMAIN` names the domain of inboxes created without MachineMail.

**`me.pubcommand.com`** is a verified MachineMail domain with catch-all on (no expiry). Its records (MX and `_dmarc.me`, three DKIM CNAMEs under `_domainkey.me`, MX and SPF TXT on `mf.me`) live in Railway's DNS for `pubcommand.com`, next to the app's records. Because `me` has its own records, the `*.pubcommand.com` wildcard no longer answers for `me.pubcommand.com`: do not give an organization the slug `me`.

MachineMail's free plan allows 100 messages a day (3,000 a month) and one custom domain; iSpy's volume needs a paid plan.

## Jev (BrainChat's turn router)

BrainChat asks TypeSafe's Jev decision model which tools and how much effort each message needs (`packages/ai/src/jev.ts`). It is optional: without a key BrainChat sends every tool at medium effort.

| Variable | Value |
| --- | --- |
| `JEV_API_KEY` | the TypeSafe API key (typesafe.ai). Set on the **pubcommand** web service. |
| `JEV_BASE_URL` | optional, default `https://api.typesafe.ai` |
| `BRAINCHAT_FAST` | optional. `on` turns on Claude's fast mode for BrainChat: faster answers at a premium price. Off by default. |
| `JEV_MODEL` | optional, default `jev-latest` (`GET /v1/models` lists the others, e.g. `jev-preview`) |

## OpenRouter (Promo Model reader playground)

Console → Promo Model → Playground tests other AI models as the promo model's readers through OpenRouter (`packages/ai/src/openrouter.ts`). Optional: without a key the Playground shows its numbers but cannot start a run. Production scoring never uses it (it calls Anthropic with `ANTHROPIC_API_KEY`).

Three keys, so each kind of use has its own spending limit and its own usage line in OpenRouter. All are OpenRouter API keys (openrouter.ai), set on the **pubcommand** web service:

| Variable | Used for |
| --- | --- |
| `OPENROUTER_API_KEY` | The **main** key: work a person starts and waits for (a Playground run's confirm, and Score now or promo analysis if they ever use OpenRouter). Also the fallback for the other two. |
| `OPENROUTER_API_BG_KEY` | **Background jobs**: the Playground job's readings (`promo-model.playground`) and the weekly new-model watch (`promo-model.model-watch`). Falls back to the main key when not set. |
| `OPENROUTER_API_DEV_KEY` | **Development**: used, and preferred over the others, wherever `NODE_ENV` is not `production` (local dev, tests). Never used in production. Set it locally, not on Railway. |

Which key is used (`openRouterKeyName(purpose)`): in production, the purpose's key, else `OPENROUTER_API_KEY`; elsewhere `OPENROUTER_API_DEV_KEY`, else the purpose's key, else `OPENROUTER_API_KEY`. The Playground page shows the key in use by name only; values are never shown or logged.

**Set a credit limit on each key in OpenRouter** (Settings → API keys → the key → credit limit), for example the Playground's monthly budget on the background key and a small amount on the dev key. The app also limits spending (a $50 cap per run and a $50 monthly budget, platform setting), but the key limit is the hard stop if something goes wrong.

| Variable | Value |
| --- | --- |
| `PROMO_MODEL_DATA` | optional: the testbed pack folder, default `tools/promo-model/testbed` found from the working directory (it ships in the image). |

## VidRipper (video capture)

Video capture (iSpy → Videos, and VidRipper in the admin console) runs on the **pubcommand** web service: the `intel.video-capture` job plus an immediate start when someone pastes a link. yt-dlp and ffmpeg are in the Docker image.

| Variable | Value |
| --- | --- |
| `REVAI_ACCESS_TOKEN` | a Rev AI access token (rev.ai → Access Token). With it set, Rev AI transcribes every captured video; platform captions are used only if Rev AI fails. Without it, only videos with platform captions get a transcript (or Whisper, if `INTEL_WHISPER_URL` / `OPENAI_API_KEY` is set). To replace the token, generate a new one at rev.ai and paste it over the old value; the next capture uses it. |
| `INTEL_STT_PROVIDER` | optional: `revai`, `whisper` or `captions` to force one when several are configured. Default: Rev AI when its token is set. |
| `INTEL_VIDEO_SCREENSHOTS` | optional: screenshots per video, default 12, at most 30. |
| `INTEL_VIDEO_MAX_MINUTES`, `INTEL_VIDEO_MAX_MB` | optional: longest video (default 120 min, max 240) and largest download (default 600 MB). |

## Webinar Rooms (Rooms app)

The **Rooms** app in PubCommand is the admin for Webinar Rooms, a separate service (its own repo, `webinar-rooms`,
and its own Postgres) that viewers open at each brand's room address. PubCommand calls its admin API
(`/live/api/admin/*`) from the server. Viewers reach Rooms directly (a brand's own domain) or through the organization host's `/live` forwarding. Set on the **pubcommand** web service:

| Variable | Value |
| --- | --- |
| `ROOMS_API_URL` | The Webinar Rooms service address PubCommand calls, e.g. its Railway private address `http://webinar-rooms.railway.internal:3110` or `https://watch.freemarketsociety.org`. Local: `http://localhost:3110`. |
| `ROOMS_API_TOKEN` | The same value as `ADMIN_API_TOKEN` on the Webinar Rooms service (16+ characters, random). Rotate both together. |
| `ROOMS_PUBLIC_URL` | optional: where rooms of a brand with no stored address open (rooms opened there before brand addresses: `https://watch.freemarketsociety.org`), and always allowed for staff sign-in. Room address offers **Keep rooms on** its host. Default: `ROOMS_API_URL`. |
| `ROOMS_RAILWAY_PROJECT_ID` | optional: the Railway project of Webinar Rooms (`e80798c2-89c9-460c-86e8-59b4cdd4e8e1`). With the next two and a token, Live Rooms → Room address adds brands' own domains to the Webinar Rooms service itself. |
| `ROOMS_RAILWAY_SERVICE_ID` | optional: the Webinar Rooms `web` service id (Railway → the service → Settings → Service ID). |
| `ROOMS_RAILWAY_ENVIRONMENT_ID` | optional: that project's production environment id. |
| `ROOMS_RAILWAY_API_TOKEN` | optional: a Railway workspace token that can reach the Webinar Rooms project. Default: `RAILWAY_API_TOKEN` (works when both projects are in the same workspace). |
| `ROOMS_RAILWAY_TARGET_PORT` | optional: the port Railway routes room domains to. Default `3110`. |

Without `ROOMS_API_URL` and `ROOMS_API_TOKEN`, the Rooms pages say "Rooms is not connected yet" and change nothing.
Without the `ROOMS_RAILWAY_*` settings (or when the token can't reach that project), Room address still works: it shows a
platform admin how to add the domain to the Webinar Rooms `web` service by hand (Settings → Networking → Custom Domain, port 3110).

**Brand addresses.** Every Webinar Rooms page and API is under `/live` (`ROOMS_API_URL` is the service's root, without
`/live`; PubCommand adds it). By default a brand's rooms open on its organization's PubCommand address,
`https://<org slug>.pubcommand.com/live/<room>`: the `pubcommand` service's middleware forwards `/live/*` on organization
hosts to `ROOMS_API_URL`, signed with `ROOMS_API_TOKEN` (`docs/ARCHITECTURE.md`), so no DNS or Railway change is needed
for it. A brand can use its own domain instead (Live Rooms → Room address). Webinar Rooms' `DEFAULT_PUBLIC_URL`
(`live.pubcommand.com`) is no longer used: leave it **unset** on the Webinar Rooms service, or Rooms sends brands with no
stored address there. The organization address is never applied to brands in bulk: Free Market Society keeps
`watch.freemarketsociety.org` until someone presses **Keep rooms on watch.freemarketsociety.org** (stores it) or **Move
rooms to …** on its Room address page. Brands get it by that button, automatically on their first room, or when the
organization slug changes (only brands already on the old organization address).
Room themes that use the brand's logo point at `https://<org host>/p/rooms-logo/<brandId>/<dark|light>`, a public
PubCommand link that works only while the organization has the Rooms app.

## Calendar sync (Microsoft 365 and Google)

Calendar → Sync pushes the Calendar's dates to a connected Microsoft 365 or Google calendar (`modules/editorial/README.md`,
Calendar sync). Each provider needs a registered OAuth app; until its two variables are set, its connect button is
hidden (organization admins see a one-line note) and the subscribe (ICS) link still works. Set them on the **pubcommand** web service:

| Variable | Value |
| --- | --- |
| `MICROSOFT_CALENDAR_CLIENT_ID` | Application (client) ID of the Azure app registration |
| `MICROSOFT_CALENDAR_CLIENT_SECRET` | A client secret **value** of that registration (note its expiry date and renew it before then) |
| `MICROSOFT_CALENDAR_TENANT` | Optional. `common` (default: any work or school account, and personal accounts if the app allows them), `organizations`, or one directory (tenant) ID to allow only that company |
| `GOOGLE_CALENDAR_CLIENT_ID` | Client ID of the Google Cloud OAuth client (can be the same client as `GOOGLE_CLIENT_ID`, with the redirect URI and scopes below added) |
| `GOOGLE_CALENDAR_CLIENT_SECRET` | Its client secret |
| `CALENDAR_SYNC_REDIRECT_URI` | Optional override of the redirect URI below |

Redirect URI (one for both providers, on the app host): **`https://app.pubcommand.com/api/calendar/sync/callback`**
(`https://app.<ROOT_DOMAIN>/api/calendar/sync/callback`). Locally (no shared cookie domain) the provider returns to the
host that started, e.g. `http://acme.localhost:3000/api/calendar/sync/callback`: register that one for local testing.
Sign-in uses PKCE (S256) plus a client secret, so register a **Web** client (not a public/SPA one).

**Microsoft (Azure portal → Microsoft Entra ID → App registrations → New registration):**

1. Name "PubCommand Calendar". Supported account types: "Accounts in any organizational directory" (multitenant), or
   "this directory only" if only your own company will connect (then set `MICROSOFT_CALENDAR_TENANT` to its tenant ID).
2. Redirect URI: platform **Web**, the URI above.
3. Certificates & secrets → New client secret → copy the **Value** into `MICROSOFT_CALENDAR_CLIENT_SECRET`.
4. API permissions → Add → Microsoft Graph → **Delegated**: `Calendars.ReadWrite`, `Calendars.ReadWrite.Shared`,
   `User.Read`, `offline_access`. None needs admin consent; a company whose tenant blocks user consent must press
   "Grant admin consent" once.
5. Copy the Application (client) ID into `MICROSOFT_CALENDAR_CLIENT_ID`.

**Google (Google Cloud console → APIs & Services):**

1. Enable the **Google Calendar API** (Library).
2. OAuth consent screen: add the scopes `https://www.googleapis.com/auth/calendar.events` and
   `https://www.googleapis.com/auth/calendar.calendarlist.readonly`. These are sensitive scopes: in Testing mode only the
   listed test users can connect, and their grant expires after 7 days; publish the app (Google's verification) for
   everyone. A Google Workspace "Internal" app avoids verification for your own domain.
3. Credentials → Create OAuth client ID → Web application → Authorized redirect URI: the URI above. Copy the ID and
   secret into `GOOGLE_CALENDAR_CLIENT_ID` / `GOOGLE_CALENDAR_CLIENT_SECRET`.

Tokens are stored encrypted with `AUTH_SECRET`: changing `AUTH_SECRET` means everyone connects again. The
`editorial.calendar-sync` job (every minute) does the pushing; it runs on the web service (not excluded by `JOBS_EXCLUDE=ispy.`).

## DNS

One wildcard and the apex, both on the **pubcommand** service. A new organization slug does not need a Railway change and this app does not call the Railway API per organization.

Railway creates the target hostname and the TXT verification token when the domain is added. Those values are not stable in git. Jeff copies them out of the service after adding `pubcommand.com` and `*.pubcommand.com`. Stephen creates these records at the registrar:

**Apex `pubcommand.com`**

- CNAME flattening, ALIAS, or ANAME at the apex (`@`). Railway does not publish a static IP, so an `A` record is not the record to add.
- Value: the Railway target shown for `pubcommand.com`.
- TXT record: the host and token Railway shows for this domain. Both the routing record and the TXT are required. Without the TXT, Railway returns 404.

**Wildcard `*.pubcommand.com`**

- CNAME `*` to the Railway target shown for `*.pubcommand.com`.
- CNAME `_acme-challenge` to the Railway `_acme-challenge` target shown for the wildcard. If DNS is proxied (Cloudflare orange cloud), this record stays DNS-only.
- TXT record: the verification token Railway shows for the wildcard.

`www`, `app`, `admin`, and every organization slug are one label under `pubcommand.com`, so the wildcard covers them. The apex is not covered by the wildcard, which is why it has its own record.

## pgvector

`packages/db/prisma/migrations/20251115120100_rls/migration.sql` runs `CREATE EXTENSION IF NOT EXISTS vector` and, if the extension is missing, records a notice and continues. The official Railway Postgres image often does not ship pgvector, and Phase 1 has no vector columns. Before a later phase adds one, switch the **Postgres** service to a pgvector image such as `pgvector/pgvector:pg16`.

## Row-level security

Policies are installed. The Railway `postgres` user is a superuser and bypasses them. The Prisma tenant client still scopes every tenant query by organization. A non-owner database role would also be stopped by the policies. Phase 1 deploys with `DATABASE_URL` from the Postgres plugin as provisioned.

## Phase 6 custom domains

Not built. A later phase can let an organization attach its own hostname, for example `hub.agora.com`, from inside the hub by calling the Railway API, then show DNS verification status. That is the only planned use of the Railway API for domains. Phase 1 does not call it.

## Object storage

Keys, when uploads exist, are `org/{organizationId}/brand/{brandId}/workspace/{workspaceId}/{moduleId}/{object}`. The helper is `storagePrefix` in `@pubcommand/core`. Rooms uploads branding images and evergreen recordings to `org/{organizationId}/brand/{brandId}/rooms/{uuid}.{ext}` and serves them at `<org host>/p/rooms-file/<brandId>/<uuid>.<ext>` (`modules/rooms/README.md`).
