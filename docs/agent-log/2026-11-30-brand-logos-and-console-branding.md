# 2026-11-30: brand logos not showing, console Branding

**Shipped:** [Agora-StealthWorks/pubcommand#66](https://github.com/Agora-StealthWorks/pubcommand/pull/66)

- Org image routes (`publication-setup/image`, `wiki/image`, `brand-logo`) scoped brand images to the
  brand picked in the switcher, so a second brand's logo (Grey Swan in Banyan Hill) 404'd. They now
  serve any brand the person may see (`imageBrandId()` + `visibleBrandIds()` in `features/pubsetup/read.ts`).
- Home org cards load logos from the app host (`/org-logo/<orgId>/<brandId>`), not the org host.
- Console → Organizations → an organization → **Branding**: per-brand light/dark logos and main color.

**Open:** Stephen also said the "Agora StealthWorks logo" breaks. The static
`/brand/agora-stealthworks-*.svg` files serve fine in production; the most likely cause was the Home
org card logo (fixed above). If it still breaks, ask which page.

**Lesson:** Railway `httpLogs` with `filter` (for example `@httpStatus:404`) is the quickest way to find
a broken image in production; unfiltered queries return only one row. Reading production Postgres from a
session is blocked by the auto-mode classifier, so plan to diagnose from logs and code.

## Later: organization logo

**Shipped:** [Agora-StealthWorks/pubcommand#67](https://github.com/Agora-StealthWorks/pubcommand/pull/67). Stephen wanted the
organization's own logo (The Oxford Group), separate from brand logos (MTA, The Oxford Club), on the Home
cards and the sign-in page. New table `organization_branding`, set in Settings → General or the console.

**Open:** Home runs a few queries per organization card (already N+1 before); batch them if Home gets slow.
