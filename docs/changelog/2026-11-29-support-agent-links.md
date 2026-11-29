---
title: The support chat can send you straight to the right page
date: 2026-11-29
summary: The support assistant now knows how PubCommand's web addresses work and the link to every app page. When you ask how to do something, it gives you the steps and a direct link to the page that does it.
apps: [getting-help, support]
---

- New generated Platform Support article **How PubCommand links work** (`pubcommand-links`, audience Platform Wide, read-only): addresses on `app.<root>` (home `?home=1`, `/account`, `/downloads`, `/support`, `/whats-new`), sign-in on the root, each organization at `https://<organization>.<root>` (custom domains use the same paths), the dashboard and `/agents`, and every app's pages from its manifest `nav`. Built by `linksArticle()` (`modules/support/platform-kb.ts`) and `regenerateLinksArticle()` (`features/platform-support/org-apps.ts`), rebuilt on every sync, before every ElevenLabs push and after app access changes; pushed to ElevenLabs as a knowledge document like every tutorial.
- The "Which apps each organization has" article lists each organization's address.
- `get_user_context` (and the widget's `user_organizations` variable) include each organization's `address`.
- The agent guide has a **Links** section: give the direct link with the steps, built from the person's organization address and the links article; ask which organization when there is more than one; never invent a link.
- Fix: the pushed ElevenLabs webhook tools now give the `token` parameter only `dynamic_variable` (no `description`); ElevenLabs refused both together with a 422 ("Can only set one of: description, dynamic_variable").
