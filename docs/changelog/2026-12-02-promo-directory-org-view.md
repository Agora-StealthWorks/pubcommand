---
title: "Promo Directory: a lock on promos only your organization sees"
date: 2026-12-02
summary: In your Promo Directory, a small lock now marks the promos only your organization can see. The Organization and Brand column and filters are gone from organizations' lists; other organizations' promos show their name under the title.
apps: [promo-studio]
---

- Organization view of the Promo Directory: no Organization · Brand column, no Organization or Brand filter (console keeps both). **Ours only** stays.
- `DirectoryRow.orgOnly`: own promo not seen by any other organization (visibility in effect not "all", or platform sharing / the organization's sharing off for a promo of ours). Computed in `listDirectory`; `readCollection` gains `withDefault` to compute the default visibility for an organization's own promos.
- Shared rows show "Brand · Organization · read-only" under the title.
- Test: `visibility.test.ts` "the only-your-organization mark".
