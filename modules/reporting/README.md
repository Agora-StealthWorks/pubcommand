# Reporting (module `reporting`)

The organization side of Reporting: **Joe's Live Boards** (`/reporting/live`), **Sales** (`/reporting`), **Mailings** (`/reporting/mailings`) and **Pub Size** (`/reporting/pub-size`). Finance and
health brands (the app card is finance and health, and `reportingAccess()` refuses general brands), so health brands get
Joe's Live Boards and Pub Size too. Permission `reporting.read`; plan
entitlement `reporting`. It is on wherever Track Record is (the migration that added it copied Track Record's plans,
switches and role grants); admins change it per role and per person like any app.

- **Joe's Live Boards: today's live orders for every group** (Agora companies: MAHA, Banyan Hill, Paradigm Press,
  Oxford Group, Crowdability, Validea), rebuilt from Joe's Sandlot dashboards. The main page shows today's grand total,
  revenue by Eastern hour and one card per group; a group with a full feed opens its own board
  (`/reporting/live/<group>`): revenue and orders today, revenue by hour, top 10 publications, top 10 offers and
  campaigns, and the top 50 promo codes (campaign, code, promo link, source, method, orders, revenue, sortable). Promo
  codes that are in Promo Analyzer link to the promo. Pages refresh once a minute. **Everyone with Reporting sees every
  board** by default; a board that is **locked** (Sources) shows its top-line numbers to everyone and its full board only
  to members of its linked organization. Code: `features/live-reporting`; how feeds are read: `docs/REPORTING.md`.
- **Sales: every organization's sales**, like the console (Stephen, 2026-12-02): the same report (filters, Market and
  Pub type buttons, Group by Creative code / Pub / Affiliate, totals, sortable columns, row breakdowns). The ◆ Promo Analyzer
  mark shows for every launched promo the organization can open (Stephen, 2026-12-10): its own open the promo record,
  other organizations' open the read-only shared page, staff captures the market page. Drafts never show.
- **The Pub column shows the primary pub** (Stephen, 2026-12-10): grouped by creative code, the Pub shown is the pub with
  the most revenue in that row (then most orders, then code), with "+N more" for the others. Sorting by Pub uses it too.
- **Sales opens on the organization's market** (Stephen, 2026-12-03): a finance brand on **Financial**, a health brand on
  **Health** (`reportingAccess()` returns it from the brand's niche), with **All** and the other market one click away.
  The console opens on All. How a row's market is decided: `docs/REPORTING.md`.
- **The ◆ Promo Analyzer mark reads the promo's code records** (`promo_codes`, creative or alias; `features/reporting/promo-links.ts`),
  never the free-text `promos.promo_code`. Every way a promo gets a creative code writes those records: the upload and
  Details form (`setCreativeCode`), and VidRipper/Intel captures, Intel emails, iSpy hand-offs and the OxfordHub import
  (`syncCodesFromPromoCode`, `features/promo-model/codes.ts`: first code creative, the rest aliases, source `promo_code`).
  Promos captured before 2026-12-02 get theirs from Console → Promo model → Fill promo record.
- **Mailings: Agora's results for every email send, in the organization's own market** (Stephen, 2026-12-03): every
  sender's sends (Oxford, Paradigm, Banyan Hill…) for a finance brand's Financial market or a health brand's Health
  market, with no market switch. Same report as the console: tiles (Sends, Mailed, Open rate, Click rate, Revenue,
  Revenue per 1,000 mailed), filters, Group by send / list / publication / sender / offer / day, offer lines, and the
  send page (`/reporting/mailings/<id>`) with ▲/▼ against the list's last 30 days and the iSpy copies that caught it.
  How it is read, linked and matched: `docs/REPORTING.md` (Mailings). Code: `features/mailings`.
  The Calendar reads the same sends for its issues' send stats, Analytics and What's Working, only for the brand's own
  publications and with the same access rules (`modules/editorial/README.md`, "Editorial stats: Analytics, What's Working and issue stats").
- **Pub Size: Org only (default) or All.** A toggle above the table: **Org only** shows the pub codes of registry
  publications of a publisher, or a publication, linked to the organization (Console → Publications); **All**
  (`?scope=all`) shows every code. No registry links and no "Not in the registry" list (console only).
- **Same components as the console**: `features/reporting/sales-view.tsx` (`SalesReport`) and `pub-size-view.tsx`
  (`PubSizeReport`).
- **No sources here.** Which sheets feed Reporting, column mapping and the history import stay in the admin console
  (Reporting → Sources). How the data is captured: `docs/REPORTING.md`.
- Read-only here: nothing to audit (feed changes on Sources are audited in the console).
- Code: `apps/web/src/app/sites/org/[slug]/reporting`, `features/reporting/org-access.ts`, `org-actions.ts`.
