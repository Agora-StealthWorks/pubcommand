---
title: "VidRipper links open captures in your other brands"
date: 2026-12-04
summary: "A VidRipper link from the Chrome extension no longer says \"Page not found\" when the capture was saved under another of your organization's brands. It switches you to that brand and opens the capture."
apps: [vidripper, intel]
---

The extension places a capture by its creative code (Reporting names the publication and so the organization and
brand), which can be a brand other than the one the person has open (e.g. Banyan Hill → Money and Markets). An
organization site loads only the current brand's videos, so the link 404'd.

- `/vidripper/<id>` (and `/intel/videos/<id>`): when the video is not in the current brand but is a live capture of
  the same organization, it redirects to the new `/vidripper/<id>/brand` route.
- `/vidripper/<id>/brand` makes the video page's own access check (`intelAccess("read", …, "vidripper")`), checks the
  brand is one of the organization's and the member is not limited to another brand, sets `pc_brand` (as the brand
  switcher does) and reopens the capture with `?switched=1`; otherwise it goes to `/vidripper`. After a switch the page
  never redirects again, so a brand that cannot change (an agent pass, a dropped cookie) shows "Page not found"
  instead of looping. Helpers and tests: `apps/web/src/features/intel/video-brand.ts`.
- Brand switching changes only which brand is shown, so no audit entry is written (same as the brand switcher).
