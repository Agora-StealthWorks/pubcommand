---
title: "Linking an organization brings its publisher's publications into Publication Setup"
date: 2026-12-02
summary: When you link an organization to its publisher, the publisher's publications that are already in Publications now get their Publication Setup record and show in the organization's wiki. Each one needs a pub code and a brand; the message lists any that are missing one.
apps: [publications, pubsetup, wiki]
---

- `linkOrganizationToPublisher` runs `ensureSetupRecord` for every live registry publication of the publisher with no record (any age). Before, only Setup records went into the registry on link, and registry publications got a record only on save or in the nightly 14-day catch-up.
- Skipped publications (no pub code, no brand when the organization has several) are returned in `setupRecords.skipped` and listed in the Link notice; add the missing value and click Link and sync again.
- Found with Paradigm Press: linked, its 3 brands came over, but none of its 18 publications reached Publication Setup.
