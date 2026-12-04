# 2026-12-04: IMCBLACK26-1 in Reporting, VidRipper links to another brand

**Asked:** (1) why IMCBLACK26 - 1 still had no ◆ (analyzed) in Reporting; (2) why a VidRipper link from the Chrome
extension (`banyan-hill.pubcommand.com/vidripper/<id>`) said "Page not found".

**(1) Cause and fix:** the promo (Banyan Hill, creative code IMCBLACK26-1, not a draft) was captured before PR #150,
so it had no `promo_codes` rows. The open item from 2026-12-02 (run Fill promo record) had never been done. Ran
Console → Promo model → **Fill promo record** on 2026-12-04; the Reporting row now shows the ◆ linking to the promo.
No code change.

**(2) Cause:** the extension places a capture by its creative code (here SFTIMPERIUM2-1 → Banyan Hill · Money and
Markets) and links to the org site, which loads only the current brand's videos (`pc_brand`, else the first brand).
**Shipped:** `/vidripper/<id>` redirects a capture of another brand of the same organization through the new
`/vidripper/<id>/brand` route, which switches the brand (as the promo page's `/promo-studio/<id>/brand` does) and
reopens it. Limited members are never switched. Helpers and tests: `features/intel/video-brand.ts`.

**Open:** none.

**Lesson:** a follow-up step left in an agent log ("run X after deploy") is easy to lose; if it is a one-click,
additive console action, do it in the same session once the deploy is green. Production data reads: Postgres has no
public URL from this machine and the read-only query was blocked; reading the record pages in the person's own
Chrome (Claude in Chrome) was the quickest way to check.
