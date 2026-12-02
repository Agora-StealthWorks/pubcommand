---
title: iSpy in the console has an Inbox, Lists and Settings
date: 2026-12-02
summary: Staff can now read every iSpy email from the console's menu under iSpy → Inbox, with one tab for publications' own emails and one for affiliate lists. iSpy → Lists and iSpy → Settings are right next to it.
apps: [intel, console]
---

- The console sidebar's single **iSpy** link is now a group (`features/navigation/admin-nav.ts`, id `ispy`):
  **Inbox** `/ispy/inbox`, **Lists** `/ispy/lists`, **Settings** `/ispy`. A saved console menu order that had the
  old `/ispy` link keeps its place (`parseAdminMenuLayout` maps it to `group:ispy`).
- **Inbox** (`app/sites/admin/ispy/inbox/page.tsx`) reuses the organization feed's reads (`features/ispy/read.ts`)
  with a platform viewer (no organization: nothing hidden). New query kind `PUBS` = every send that is not
  `AFFILIATE`; `countFeed()` counts any query. Rows open the console email page `/ispy/mail/<id>`.
- The Settings tab bar no longer has Lists (it is its own menu item), and its old "Settings" tab is now called
  **Providers & alerts**. Inbox and Lists show without the Settings tabs.
