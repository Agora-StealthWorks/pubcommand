# Module contract

Other PRs build against this file. The foundation loads manifests and renders nav. It does not implement product features.

A module is `modules/<id>/manifest.ts` plus `README.md`. `id`, `slug`, and `planEntitlement` are the same string. The organization host serves `https://{org}.{ROOT_DOMAIN}/{slug}`.

Register the manifest in `modules/src/index.ts`. The registry rejects duplicate ids, slugs, and permission keys. The sidebar links the first `nav` item; further items are the app's sub-menu, shown under it while you are inside the app (closed elsewhere; clicking the app's name opens or closes it). The shell shows `nav` only when `can()` allows the item's permission and the plan entitles `planEntitlement`.

## Stable manifests

| id / slug | Nav href | Permissions | Plan entitlement |
| --- | --- | --- | --- |
| `knowledge` | `/knowledge` | `knowledge.read`, `knowledge.write` | `knowledge` |
| `editorial` | `/editorial` | `editorial.read`, `editorial.write`, `editorial.publish`, `editorial.drafts.view_all` | `editorial` |
| `performance` | `/performance` | `performance.read` | `performance` |
| `reporting` | `/reporting` (Sales, `/reporting/pub-size`) | `reporting.read` | `reporting` |
| `promo-studio` | `/promo-studio` | `promo.read`, `promo.write`, `promo.approve` | `promo-studio` |
| `copy-tools` | `/copy-tools` (Big Ideas, Copy platforms; Research Extractor `/research` as a sub-item) | `copy-tools.read`, `copy-tools.write`, `copy-tools.settings` | `copy-tools` |
| `intel` | `/ispy` (iSpy; `/intel` redirects) | `intel.read` | `intel` |
| `vidripper` | `/vidripper` (iSpy's video pages; `/ispy/videos` redirects) | `vidripper.read`, `vidripper.write` | `vidripper` |
| `forms` | `/forms` | `forms.read`, `forms.write`, `forms.export` | `forms` |
| `charts` | `/charts` | `charts.read` | `charts` |
| `websites` | `/websites` (+ sub-menu) | `websites.read`, `websites.write`, `websites.publish`, `websites.members` | `websites` |
| `rooms` | `/rooms`, `/rooms/streams`, `/rooms/<id>` (+ `/live`, `/ctas`, `/theme`) | `rooms.read`, `rooms.write`, `rooms.live`, `rooms.manage` (admin) | `rooms` |
| `aggregator` | `/aggregator` (Content Aggregator: feeds, organization settings) | `aggregator.read`, `aggregator.write` | `aggregator` |

Each manifest also declares `routes`, `events`, `jobs`, and `settingsSchema`. Those arrays are placeholders.

`settings` is the shell (`/settings`), not one of the modules above. `example` is the copy-me stub (`example.view`).

## TODO

Do not implement knowledge, editorial, performance, promo-studio, intel, forms, or charts in the foundation. Later PRs own the pages, jobs, and events. PubCommand has no Billing app: there are no plans to charge in the product, so there is no billing page, checkout or invoices.

## Entitlement, roles and app access

- **Which apps an org has** is decided in one place: `packages/db/src/entitlements.ts` (rules in `packages/core/src/entitlements.ts`). Allowed = staff override (`organization_app_access`, Admin → Organization → Apps) ?? plan. Entitled = allowed AND the org's own switch (Settings → Apps). `settings` is always on. Pages use `ctx.subject.entitledModuleIds`; public pages, APIs and jobs use `organizationHasModule()` / `organizationsWithModule()`. Never re-derive it from `plan.modules`.
- **Read vs write**: each manifest permission may set `access: "read" | "write" | "admin"`. Without it, `.read`/`.view` keys are read and everything else is write (`permissionAccess()` in `packages/core/src/member-access.ts`). Set it when a name would mislead.
- **Built-in roles**: User (all read permissions, the default for new members) and Editor (User + `websites.write`). Created create-only per organization (`ensure-roles` on boot).
- **Per-member app access** (Settings → Users → a member): Role default / No access / View / Edit, stored in `member_app_access` and turned into grants and exclusions in `loadAccessSubject`, so `can()` stays the only check.
- **Deleted organizations** (`deleted_at`) do not resolve, do not serve custom domains, and are skipped by jobs; `platform.org-purge` erases them 30 days later.
