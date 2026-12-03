# 2026-12-03: Reporting Sales gets a Financial / Health market filter

## Shipped

- Reporting → Sales has **Market** buttons: All, Financial, Health (`?mkt=`). A row's market is read at query time from
  its affiliate's Publications publisher (feed `HEALTH`, or anywhere under a live `HEALTH` group); unmatched affiliates
  count as Financial. Console opens on All; an organization opens on its brand niche (Stephen: "Financial orgs should by
  default see reporting of financial (with option to expand)... and health vice versa").
- Health brands can now open Reporting (app card niches and `reportingAccess()`), which includes Live Boards and Pub Size.
- AI sales tools take `market`.

## Open

- **Agora Health in Publications.** For health sales to count as Health, Agora Health needs to be a GROUP publisher with
  feed Health, its companies under it, and each company's exact sales-sheet affiliate spelling as a name or alias. The
  production check could not run (Postgres has no public URL; `railway ssh` was not allowed). A ready read-only query
  is in the session scratchpad notes: list HEALTH publishers and which sales affiliates resolve to them.
- **One daily sheet only.** The daily capture replaces whole days, so Agora Health's sales must come through the same
  daily sheet. A second daily sheet would wipe the first; supporting one needs per-source replacement.
- Health organizations need the `reporting` entitlement and role grants switched on.

## Lessons

- `pnpm` is not on PATH in this Mac's agent shell; `npx -y pnpm@10.33.4 …` works.
- Database package tests need `DATABASE_URL` exported; without it `turbo test` reports false failures.
