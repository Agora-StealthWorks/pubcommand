---
title: The complete promo collection
date: 2026-12-01
summary: The Promo Directory now shows every promo of your organization, from all its brands, and a new "Sent by other organizations" tab shows promos other organizations have already sent (never their revenue). Admins can turn sharing off. Every promo with results now has its own page, with a "Copy needed" button to add the copy.
apps: [promo-studio, settings, console]
---

- **Console Promo Directory = the complete collection.** In the console workspace, `/promo-studio` lists every live,
  unmerged promo of every organization and brand plus the market library (**All promos** and **Market**), with
  Organization and Brand filters, an Organization · Brand column (and line on phone cards), and the existing cascade.
  Another organization's promo opens read-only at `/promo-studio/shared/<id>` (platform admins get **Open in …**).
- **Faster reads.** `features/promo-model/collection.ts`: one platform SQL read per view with explicit filters (creative
  code, registry ids, prediction band, sharing and has-copy joined in Postgres), one pull read and, only for codes still
  undated, one Reporting read; registry names from the cached index. No per-row queries; counts are the filtered length.
- **Our promos = the whole organization**, every brand, with a Brand filter and a Brand column when there is more than
  one; a member limited to one brand sees only that brand. A promo of another brand opens through
  `/promo-studio/<id>/brand`, which switches the brand.
- **Copy filter** (`copy=has|missing`) on every scope; rows without copy show "Copy needed".
- **Sent by other organizations** (`?scope=shared`): other organizations' sent promos, read-only, no money, no owner
  name. Sent = Reporting has a first sale for the creative code, or the mail month is before this month. Shared only
  when the platform switch (console → Promo Model → **Sharing**, `platform_settings` `promo_model.share_sent_promos`,
  platform admins, audited `promo_model.sharing_set`) and the owner's **Settings → General → Promo sharing**
  (`org_settings.share_sent_promos` / `share_sent_promo_copy`, migration `20261201190000_promo_sharing_settings`,
  audited `org_settings.promo_sharing_set`) are on. Both default on. External promos, console-workspace promos and
  publishers hidden from the viewer are left out. Reads go through `platformTx` with the rules in SQL; RLS is unchanged.
- **Job `promo-model.results-records`** (manual, dry run): one promo per creative code with a `promo_pulls` row and no
  record, in the organization and brand its pub code maps to (else the console workspace, external for a competitor or
  affiliate publisher). Title "<code> · <publication>", creative code row, registry links and gurus, type from the
  pull, mail month from the pull or first sale, no versions, never scored. Advisory lock, idempotent, `promo.created`
  audits (source `results_records`) and a platform summary.
- **Copy needed** box on a promo with no copy: the real result and **+ Add new draft**.
