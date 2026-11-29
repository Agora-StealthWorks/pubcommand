---
title: PubCommand Support guides, What's new and the support chat
date: 2026-11-29
summary: Everyone can now read simple how-to guides for every app on the Support page, and see what changed in PubCommand on the What's new page. Where it is turned on, a support chat answers questions in plain words.
apps: [getting-help, support, console]
---

- **PubCommand Support** (platform level, separate from each organization's Support Knowledge): tutorials in `docs/tutorials/*.md` synced into `platform_support_articles` on boot and nightly; console edits are kept and a changed file is flagged "Repo updated, review". Reader at `app.<root>/support`; editor at console `/support`.
- Audiences are editable (`platform_support_audiences`: Platform Wide, Org Admin, Platform Admin). Access profiles (`platform_support_profiles`) carry an audience allow-list, a `pcs_` key and an optional ElevenLabs agent.
- ElevenLabs push per profile (documents by content hash, webhook tools `get_user_context`, `search_tutorials`, `get_tutorial`, the support guide); hand-upload bundle; read API `/api/v1/platform-support/*`.
- Chat widget snippet (PlatformSetting `support_chat_widget`) on signed-in pages, with the person's context as ElevenLabs dynamic variables and a signed user context token so answers are limited to that person.
- Generated "Which apps each organization has" article.
- **Changelog**: `docs/changelog/*.md` synced into `platform_changelog_entries`; console `/changelog`; `app.<root>/whats-new` for everyone (filter `?app=`); MCP tool `changelog_list`; "What's new" in the Operations Brain reference.
- Migration `20261129200000_platform_support_kb_changelog`. See `docs/SUPPORT-KB.md`.
