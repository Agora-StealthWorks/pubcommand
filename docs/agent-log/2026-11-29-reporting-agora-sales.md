# 2026-11-29 Reporting: Agora daily sales

## Shipped
- [Agora-StealthWorks/pubcommand#53](https://github.com/Agora-StealthWorks/pubcommand/pull/53), merged as b22fd01. New console tab **Reporting**:
  - **Access:** super admins and Ops (`platform.reporting.view`); **Sources** is super admin only (`platform.reporting.manage`).
  - **Sales report:** grouped by creative code or pub, with filters (date, affiliate, item code, creative code, channel type, channel, vendor), server-side sorting, and expandable breakdowns.
  - **Daily capture:** an hourly job reads the daily sheet. A day read again replaces itself, days that drop off the sheet stay saved, and rows more than 7 days old are ignored.
  - **History import:** a re-runnable import in 25k-row blocks.
  - **Tables:** `report_sources`, `sales_captures`, `sales_records`, all platform-only RLS.
  - **Docs:** `docs/REPORTING.md`, `docs/tutorials/console-reporting.md`, and a changelog entry.
- Clickable mockup used for sign-off: https://claude.ai/artifact/EesBG1P7nEmZCp9NeLeedL. Stephen cut Channel category as a filter; its column is still stored.

## Open
- **Stephen** (Reporting → Sources):
  1. Paste both sheet links.
  2. Share the sheets with the Google service account. Its key goes in Track Record, and none was saved yet; the other option is "anyone with the link".
  3. Read the headers and check the mapping.
  4. Click **Read now**, then **Import history**.
- **Not run against the real sheets yet.** The cloud container can't reach Google. Check the first real read and one month's totals against the sheet.
- **UI proposals waiting on Stephen:**
  - a single "Filters" button on phones;
  - applying a dropdown's filters when it closes rather than on every tick.
- **Later:** a retention job that nulls `sales_captures.raw` after N days. Cache `filterOptions` if wide date ranges get slow.

## Lessons
- Composed `Prisma.sql` / `Prisma.raw` fragments arrive as values in the Next.js bundle; the query errors with a syntax error at `$5`. Tests pass, the page fails. For dynamic SQL use `$queryRawUnsafe` with numbered `$n` parameters and allow-listed column names (as `features/usage/stats.ts` warns).
- The shared CSV readers (`modules/performance/positions.ts parseCsv`) drop blank rows. Any import that counts sheet rows needs its own reader (`features/reporting/csv.ts`).
- The reporting DB tests empty `sales_records` / `sales_captures`. Locally they wipe sample data, so re-seed before a browser check.
- A push containing private Google Sheet ids in a migration seed was blocked as possible sensitive data. Keep external document ids out of the repo and let staff paste them.
- To see console pages locally, insert a staff user, a `platform_staff` row with `totp_confirmed_at`, and a `sessions` row with `mfa_verified = true`. Then set the `pc_session` cookie on `admin.localhost:3000`.
