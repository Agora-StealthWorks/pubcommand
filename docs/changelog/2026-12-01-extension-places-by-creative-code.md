---
title: VidRipper captures go to the right organization from the creative code
date: 2026-12-01
summary: When you type a creative code in the PubCommand Extension, the capture now goes to that promo's organization and brand automatically, using Reporting. You no longer get "Pick the organization and brand" errors.
apps: [intel, vidripper]
---

`POST /api/extension/vidripper/capture` resolves the creative code through Reporting's sales rows (product code and
seller → registry publication and publisher → linked organization and brand, `promo-model/code-placement.ts`) and
uses that workspace when the person may capture there; platform staff (who have the console workspace) may capture
into any organization. Without a code that places it, the popup's pick is used; with no valid pick, the person's first
VidRipper workspace (the console for staff). No extension update is needed.
