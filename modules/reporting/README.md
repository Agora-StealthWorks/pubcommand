# Reporting (module `reporting`)

The organization side of Reporting: **Sales** (`/reporting`) and **Pub Size** (`/reporting/pub-size`) for the
organization's own publications. Finance brands only (the app card is finance-only and `reportingAccess()` refuses
other brands). Permission `reporting.read`; plan entitlement `reporting`. It is on wherever Track Record is (the
migration that added it copied Track Record's plans, switches and role grants); admins change it per role and per
person like any app.

- **Whose rows.** Only sales rows and list sizes whose pub code (`item_code`) belongs to a registry publication of a
  publisher, or a publication, linked to the organization (Console → Publications). Nothing else is ever read for an
  organization: the queries take `orgId` (`SalesFilters.orgId`, `pubSizeReport({ orgId })`), never from the URL.
- **Same report as the console.** The Sales report (filters, Pub type buttons, Group by Creative code / Pub /
  Affiliate, totals, sortable columns, row breakdowns, the ◆ Promo Analyzer mark for the organization's own promos)
  and the Pub Size table (list size, growth over 1, 7, 30 and 365 days) are the console's components
  (`features/reporting/sales-view.tsx`, `pub-size-view.tsx`). The organization view has no registry links and no
  "Not in the registry" list.
- **No sources here.** Which sheets feed Reporting, column mapping and the history import stay in the admin console
  (Reporting → Sources). How the data is captured: `docs/REPORTING.md`.
- Read-only: nothing to audit.
- Code: `apps/web/src/app/sites/org/[slug]/reporting`, `features/reporting/org-access.ts`, `org-actions.ts`.
