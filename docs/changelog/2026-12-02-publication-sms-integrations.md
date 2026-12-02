---
title: "Each publication has its own SMS signup account"
date: 2026-12-02
summary: Publication Setup has a new Integrations tab where each publication connects its own SMS list. Funnel SMS forms pick a publication and send their sign-ups straight to that list, with a retry if any don't get through.
apps: [pubsetup, funnels]
---

- New **Publication Setup → Integrations** tab (`/settings/publication-setup/integrations`, admins only): a list of publications with SMS signup status, and a per-publication page (`/integrations/<id>`) for the SMS signup API address, system, default list code(s), source code, campaign name and consent defaults. Stored on the publication (`calendar_publications.sms_*`); nothing organization- or platform-wide, and no pre-filled values: a publication with nothing entered shows **Not set up**.
- The Oxford Group's publications get the account PLF used (Oxford Group SMS signup API, `system: iterablev2`, texts from The Oxford Club, MTA privacy and SMS terms links) from migration `20261202170100_oxford_group_sms_account`. No list codes, source codes or campaigns were set: they show **Incomplete** until staff enter a list code and switch SMS signup on.
- Funnel SMS forms gain **Send sign-ups to** (a publication of the funnel's brand, `funnel_sms_forms.publication_id`) and optional per-form list code(s), source code and campaign name.
- New sign-ups are posted to the publication's API with the Oxford Group SMS plugin contract (the same as OxfordHub PLF), from the server, https only, private addresses refused, no redirects. `?sourcecode=` / `?campaignname=` on the page win.
- Each opt-in records `delivery_status` / `delivery_message` / `delivered_at`; the SMS forms tab counts failures and has **Retry failed sign-ups**; the CSV adds `sms_delivery` columns. A phone number the system refuses is shown to the visitor and not stored.
- Migration `20261202170000_publication_sms_signup` (additive columns, FK `ON DELETE SET NULL`).
