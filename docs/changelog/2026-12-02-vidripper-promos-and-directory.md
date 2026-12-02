---
title: "VidRipper promos are shared, named by their creative code, and the Promo Directory is easier to read"
date: 2026-12-02
summary: "Promos captured with VidRipper, Intel and iSpy are now shown to all organizations and are named by their creative code (or a name you give them), never by their headline. The Promo Directory shows each promo's publication type, its brand under the title, Pending for promos with no sales yet, and only the first mail date."
apps: [promo-studio, vidripper, intel, ispy]
---

- **Default visibility of captured promos** (migration `20261202180000_capture_promo_default_visibility`,
  `CREATE OR REPLACE FUNCTION promo_default_visibility`): a promo whose `source` starts with `intel-video:`,
  `intel-email:` or `ispy-` defaults to "All organizations", even when its publication belongs to a PubCommand
  organization. The fail-closed rule runs first (a linked publication or publisher the reader cannot see keeps it
  "Organization only"); a platform admin's stored choice still wins. Other promos are unchanged.
- **Captured promo names** (`features/promo-model/capture-title.ts`): the promo title is the creative code, else a
  promo name a person typed (a name equal to the headline does not count), never the headline or subject line. With
  neither, nothing is created and the capture page says "Name this promo (or add its creative code) to send it to the
  Promo Analyzer." VidRipper no longer fills the video's promo name with its headline; saving a name or a creative code
  on a waiting video sends it. The Intel email page and iSpy's Send to Promo Analyzer have **Creative code** and
  **Promo name** fields; the agent tool `ispy_send_to_analyzer` takes `creative_code` / `promo_name`.
- **New manual job** `promo-model.retitle-captures` (dry run supported): renames VidRipper / Intel video and Intel
  email promos still titled by their headline to their creative code; audited `promo.updated` per organization.
- **Promo type**: the Directory's **Publication type** column, the promo record's type badge and the shared profile
  show the linked publication's type (publication_types, e.g. "Back-end"), else the bucket. The analyzer's offer
  format ("Mega-Bundle VSL") is shown only as a small **Format** detail.
- **Promo Directory**: a muted **Pending** Tier (tooltip "Tier comes from the first 30 days of sales in Reporting")
  for promos with no result yet; only the first mail date (no "again …" line); an eye icon after the title of other
  organizations' promos instead of "read-only" text; the line under the title is **Brand: <brand>** (no publisher or
  organization), in the table and the phone cards.
