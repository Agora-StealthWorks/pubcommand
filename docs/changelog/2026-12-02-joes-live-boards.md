---
title: "Joe's Live Boards: today's sales, live, for every Agora group"
date: 2026-12-02
summary: "Reporting has a new Joe's Live Boards tab. It shows today's revenue for every group as it comes in, with revenue by hour and a card for each group, and a full live board for groups like Oxford Group: top publications, top offers and every promo code. Super admins connect each group's feed on Reporting → Sources and can lock a board to its own organization."
apps: [reporting]
---

- **Pages.** `/reporting/live` (all groups: grand total, hourly chart, one card per group) and
  `/reporting/live/<group>` (one group's board: revenue, orders, hourly chart, top 10 publications, top 10 offers and
  campaigns, top 50 promo codes, sortable). Same pages in the console and in every organization's Reporting app.
  Client polls a server action once a minute (`features/live-reporting/actions.ts`).
- **Feeds.** New platform tables `live_report_sources` and `live_order_snapshots` (migration
  `20261202220000_live_reporting`, platform_only RLS; each group links to its registry publisher), seeded with MAHA, Banyan Hill, Paradigm Press, Oxford Group,
  Crowdability and Validea, all not connected. Adapters for Joe's Sandlot JSON (board and totals endpoints) and for
  Keen order streams; Trackasaurus is a placeholder until API access exists. Keys are encrypted with AUTH_SECRET.
- **Access.** Everyone with Reporting sees every board. A locked board (Sources) shows only its top-line numbers to
  people outside its linked organization.
- **Sources.** Reporting → Sources has a Joe's Live Boards section per group: how orders are read, feed address or
  Keen project ID, access key, card label, publisher (from Publications; its name is shown), organization, Show, Lock,
  and Advanced (key header, totals group name, Keen field names). **Save and test** saves and reads the feed once (audited).
- **Snapshot job** `reporting.live-snapshot` at 11:55 PM Eastern keeps each day's boards in `live_order_snapshots`.
  Teaching them to the Brain is still to do.
