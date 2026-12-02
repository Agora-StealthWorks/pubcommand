---
title: "Page tabs now highlight the page you are on"
date: 2026-12-02
summary: "The tabs at the top of a page now always highlight the page you are looking at. Before, clicking a tab (like Pub Size in Reporting) could leave the first tab (Sales) highlighted."
apps: [reporting, settings, pubsetup, editorial, testimonials, agents, wiki, support, knowledge, websites, console]
---

- **Cause.** Tab bars drawn by a Next.js layout worked out the active tab on the server from the request path. A layout
  is not re-rendered when someone moves between its pages, so the highlight stayed on whichever tab was loaded first.
- **Fix.** A shared client component, `TabLink` (`apps/web/src/components/tab-link.tsx`), highlights itself from the
  browser's address (`usePathname`, `useSearchParams`). The matching rules live in
  `apps/web/src/features/navigation/tab-active.ts`: in a tab bar the tab with the longest matching path wins (the same
  rule the sidebar uses), with optional extra prefixes, exact-only tabs and query rules (Brain Home and folders).
- **Converted:** organization Reporting, Settings, Publication Setup, Calendar, Testimonials, AI Agents, Wiki, Support
  Knowledge, Brain (tabs and folder tree), Websites; console VidRipper, Reporting, Publications, Usage, Promo Model.
