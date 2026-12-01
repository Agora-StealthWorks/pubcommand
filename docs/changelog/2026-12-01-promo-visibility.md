---
title: "Promo visibility, and every new promo needs a publisher and a guru"
date: 2026-12-01
summary: "Platform admins can now choose who sees each promo: only its organization, all organizations, or only platform admins, from an easy dropdown. New promos can no longer be uploaded without a publisher and a guru; older promos show an \"Add publisher and guru\" reminder."
apps: [promo-studio, console]
---

- **Visibility replaces the "sent" rule.** Each promo is `organization` (Organization only), `all` (All organizations)
  or `platform` (Platform admins only). Migration `20261201200000_promo_visibility` adds `promos.visibility` (NULL
  until a platform admin chooses) and `promos.visibility_source` (`default` | `staff`, CHECK-constrained together),
  and the SQL function `promo_default_visibility(promo_id)`: external → all; a creative code → all; no publication and
  no publisher → platform in the console workspace, organization elsewhere; publication (else publisher) linked to a
  PubCommand organization → organization; otherwise → all. The default is computed at read time (no cache to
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
- **Older promos:** an "Add publisher and guru" box on the promo page, "Needs publisher and guru" in the console
  directory, and the console filter **Missing publisher or guru** (`?links=missing`).
- Settings and the Sharing page now say "Share our promos" / "Organizations can see other organizations' promos".
