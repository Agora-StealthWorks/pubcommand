# Reporting (module `reporting`)

The organization side of Reporting: **Sales** (`/reporting`) and **Pub Size** (`/reporting/pub-size`). Finance brands
only (the app card is finance-only and `reportingAccess()` refuses other brands). Permission `reporting.read`; plan
entitlement `reporting`. It is on wherever Track Record is (the migration that added it copied Track Record's plans,
switches and role grants); admins change it per role and per person like any app.

- **Sales: every organization's sales**, like the console (Stephen, 2026-12-02): the same report (filters, Pub type
  buttons, Group by Creative code / Pub / Affiliate, totals, sortable columns, row breakdowns). The ◆ Promo Analyzer
  mark links only the organization's own promos (the ones it can open).
- **Pub Size: Org only (default) or All.** A toggle above the table: **Org only** shows the pub codes of registry
  publications of a publisher, or a publication, linked to the organization (Console → Publications); **All**
  (`?scope=all`) shows every code. No registry links and no "Not in the registry" list (console only).
- **Same components as the console**: `features/reporting/sales-view.tsx` (`SalesReport`) and `pub-size-view.tsx`
  (`PubSizeReport`).
- **No sources here.** Which sheets feed Reporting, column mapping and the history import stay in the admin console
  (Reporting → Sources). How the data is captured: `docs/REPORTING.md`.
- Read-only: nothing to audit.
- Code: `apps/web/src/app/sites/org/[slug]/reporting`, `features/reporting/org-access.ts`, `org-actions.ts`.
