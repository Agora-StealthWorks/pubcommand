---
title: "Reporting: Mailings, Agora's results for every email send"
date: 2026-12-03
summary: "Reporting has a new Mailings tab that shows how every Agora email send did: how many were mailed, the open and click rates, and the revenue. Click a send to see its offers and how it compares with the list's last 30 days. In iSpy, an email that is a copy of an Agora send now shows that send's results."
apps: [reporting, ispy]
---

- **Source.** Agora's daily mailing data sheet, read every morning at 6:15 AM ET by the `reporting.mailings` job
  (`apps/web/src/jobs/reporting-mailings.ts`): `captureMailings` → `relinkMailings` → `matchMailingsToIspy` for the last
  10 days (emails can arrive after the sheet). Each mail date in the sheet replaces what was saved for that day, so a
  re-read never counts twice. Parsing: `features/mailings/parse.ts`; saving: `features/mailings/sync.ts`.
- **Tables** (`packages/db/prisma/schema/mailings.prisma`, new migration): the sends, their offer lines, and
  `mailing_ispy_matches` (send ↔ iSpy email, status `auto` / `review` / `confirmed` / `rejected`). A send links to its
  list or publication in the Publications registry by id; names are read from the registry at read time (no copied names).
- **Reporting → Mailings** tab (between Sales and Pub Size), console `admin/reporting/mailings` and organizations
  `org/[slug]/reporting/mailings`. Tiles: Sends, Mailed, Open rate, Click rate, Revenue, Per 1,000 mailed.
  Filters: date (default the 7 days to yesterday), Sender, List, Publication, Campaign type, List type, Offer, Offer
  owner, iSpy (All / Seen / Not seen). Group by Send, List, Publication, Sender, Offer, Day. Sortable columns.
  Code: `features/mailings/mailings-view.tsx`, `queries.ts`, `filter-bar.tsx` (reuses the Sales filter bar pieces,
  `features/reporting/filter-bar.tsx`, now exported).
- **Market.** Same rule as Sales: a send is Health when its sender's publisher has the Health feed in Publications (or is under a Health group), otherwise
  Financial. Organizations see every sender's sends in their own market only (`reportingAccess().market`, locked); the
  console sees all, with the All / Financial / Health buttons. Access is the same as the rest of Reporting.
- **Rates are weighted**: total opens or clickers ÷ total mailed, never an average of percentages. "Link clicks" on an
  offer are raw link clicks (repeat clicks and link scanners included) and are not used in any rate.
- **Send page** `/reporting/mailings/[sendId]` (`send-view.tsx`, `send.ts`): Results tiles with ▲/▼ against the same
  list's other sends in the 30 days before; Offers in this send with the ◆ Promo Analyzer mark (`promosForCreativeCodes`,
  limited to promos the viewer can open); Seen in iSpy (matched / possible match / confirmed); From the mailing sheet.
- **iSpy "Send results (Agora)" card** (`results-card.tsx`) on the console and organization iSpy email pages; in an organization only for
  people with Reporting, and only when the email's market is the organization's Reporting market. Matching (`ispy-match.ts`): an iSpy email received from the day before the mail date to two days after, on the same list, publication or publisher, with subject
  similarity deciding; thresholds per method (`THRESHOLDS`). Unsure pairs are saved as `review` and shown as
  "possible match". iSpy or Reporting staff (`manageIspy` or `manageReporting`) can press **Right send** / **Wrong send**
  (`reviewMailingMatchAction`, audited as `reporting.mailings.match_confirmed|rejected|restored` on `mailing_ispy_match`).
  A rejected pair is never made again; **Put back** on the send page returns it as a possible match.
- **Console → Reporting → Sources** has a Mailings card: sheet link and tab, Read automatically, **Read now**,
  **Link lists again**, counts (saved, linked, seen in iSpy, matches to review) and **Lists not in the registry** (codes the
  sheet uses that match no list, or more than one). Fix by adding the code as a synonym on the right list (or setting its
  editorial or dedicated pub code) in Publications, then **Link lists again**.
- Tests: `features/mailings/parse.test.ts`, `features/mailings/sync.test.ts`.
