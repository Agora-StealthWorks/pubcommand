---
title: "Each publication has its own SMS signup account"
date: 2026-12-02
summary: Publication Setup has a new Integrations tab where each publication connects its own SMS list. Funnel SMS forms pick a publication and send their sign-ups straight to that list, with a retry if any don't get through.
apps: [pubsetup, funnels]
---

- New **Publication Setup → Integrations** tab (`/settings/publication-setup/integrations`, admins only): a list of publications with SMS signup status, and a per-publication page (`/integrations/<id>`) for the SMS signup API address, system (`iterablev2`), default list code(s), source code, campaign name and consent defaults. Stored on the publication (`calendar_publications.sms_*`); nothing organization- or platform-wide.
- Funnel SMS forms gain **Send sign-ups to** (a publication of the funnel's brand, `funnel_sms_forms.publication_id`) and optional per-form list code(s), source code and campaign name.
- New sign-ups are posted to the publication's API with the Oxford Group SMS plugin contract (the same as OxfordHub PLF), from the server, https only, private addresses refused, no redirects. `?sourcecode=` / `?campaignname=` on the page win.
- Each opt-in records `delivery_status` / `delivery_message` / `delivered_at`; the SMS forms tab counts failures and has **Retry failed sign-ups**; the CSV adds `sms_delivery` columns. A phone number the system refuses is shown to the visitor and not stored.
- Migration `20261202150000_publication_sms_signup` (additive columns, FK `ON DELETE SET NULL`).
