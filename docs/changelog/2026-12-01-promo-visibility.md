---
title: "Promo visibility, and every new promo needs a publisher and a guru"
date: 2026-12-01
summary: "Platform admins can now choose who sees each promo: only its organization, all organizations, or only platform admins, from an easy dropdown in each promo's settings. New promos can no longer be uploaded without a publisher and a guru; older promos show an \"Add publisher and guru\" reminder."
apps: [promo-studio, console]
---

- **Visibility replaces the "sent" rule.** Each promo is `organization` (Organization only), `all` (All organizations)
  or `platform` (Platform admins only). Migration `20261201200000_promo_visibility` adds `promos.visibility` (NULL
  until a platform admin chooses) and `promos.visibility_source` (`default` | `staff`, CHECK-constrained together),
  and the SQL function `promo_default_visibility(promo_id)`: external → all; any other console-workspace promo →
  platform (shared only by a staff "all"); a creative code → all; no publication and no publisher → organization; a
  linked publication or publisher that is hidden (RLS) or deleted → organization (fail closed); publication (else
  publisher) linked to a PubCommand organization → organization; otherwise → all. The function runs once per row
  (`OFFSET 0` lateral). The default is computed at read time (no cache to
  recompute when links, codes or a registry organization link change).
- **Reads.** `collection.ts#readCollection` joins the visibility: other organizations' shared list and profile need
  `all` (plus the platform switch and the owner's opt-out, unchanged; the sent rule and the console-workspace exclusion
  are gone); organization reads of their own promos leave out `platform` (directory, promo page and Word export,
  Analyzer list, wiki promos box, organization agents' promo tools); market reads by organizations need `all`
  (`market.ts`, `platform` option for the console). The console reads everything.
- **Console dropdown** (`ui/visibility-select.tsx`, `visibility-actions.ts#savePromoVisibility`): a Visibility column
  in the console Promo Directory and a box on the console's promo pages; saves on change; "(default)" next to a
  computed value and "Reset to default"; platform admins only (`hasFullPlatformAccess`, the Sharing switch's rule);
  audited `promo.visibility_set` (target `promo`) on the platform and the owning organization.
- **Publisher and guru required.** `registry-core.ts#checkNewPromoLinks`: the Upload form has cascading registry
  pickers (`ui/new-promo-registry.tsx`; a publication fills its publisher and only editor) and `createPromo` refuses
  without a publisher and a guru before saving anything, then saves the links as staff and audits them on
  `promo.created`. The agent tool `ispy_send_to_analyzer` requires `publisher_id` and `guru_ids`. System jobs (copy
  import, results records, backfill, imports) and iSpy/Intel "Send to Promo Analyzer" are exempt and documented.
  `autoLinksFromPublication` now also brings a publication's only editor among several gurus.
- **"Platform admins only" is hidden from the owner everywhere** (`visibility.ts#ownerWhere`, the console exempt):
  files and live routes, Package, Publishers & gurus / lessons / gallery / training (`brandPromoData`), Copy lab, the
  head-to-head group, promo actions, and organization agents (including `promo_results` IRIS rows).
- **Upload saves the promo and its links in one transaction.** `ispy_send_to_analyzer` needs no publisher or guru
  when the item was already sent (nothing new is created).
- The tab is now **Shared by other organizations**.
- **Older promos:** an "Add publisher and guru" box on the promo page, "Needs publisher and guru" in the console
  directory, and the console filter **Missing publisher or guru** (`?links=missing`).
- **Visibility moved into each promo's settings.** The dropdown is no longer a column in the console Promo Directory
  (table or phone cards). It is under **More → Details → Visibility** on the console's promo record and in a
  **Settings** section on `/promo-studio/shared/<id>` (`ui/visibility-setting.tsx`); the header shows a read-only
  "Visibility: … · Change in settings" line for platform admins. Same rules, "(default)", "Reset to default" and audits.
- Settings and the Sharing page now say "Share our promos" / "Organizations can see other organizations' promos".
