---
title: "AI agents: more apps, page checks and a Permissions list"
date: 2026-12-02
summary: "AI assistants connected to PubCommand can now look after your own publications and lists, show list sizes, and work in the calendar, ChartBuilder, Forms and Research. Staff can have them check pages, take screenshots, arrange menus and logos, and write help guides, and see every agent's abilities on a new Permissions tab."
apps: [ai-agents, ispy, pubsetup, performance, editorial, charts, forms, research, console]
---

All through the MCP server (`/api/mcp`); full rules in `docs/AI-AGENTS.md`.

**Organization agents**
- Publications registry (`features/agents/org-registry-tools.ts`): `list_registry_publications`, `get_registry_publication`, `create_registry_publication`, `update_registry_publication`, `create_registry_list`, `update_registry_list`. Only the organization's own publications (publisher linked to the organization, publication not linked elsewhere, brand one of the organization's). Needs `pubsetup.manage` in the brand. No delete, archive, merge or move. Saves go through the registry's own code (`features/ispy/registry-save.ts`), with the same duplicate checks. Audit `ispy.publication.*` / `ispy.list.*` on the platform and organization logs.
- `pub_sizes` (read-only): list sizes and 1/7/30/365-day growth from Reporting → Pub Size. Organization agents need `performance.read` and see only their own registry pub codes; platform agents see all or one `organization`.
- Editorial calendar (`features/agents/calendar-tools.ts`): `calendar_options`, `calendar_list`, `calendar_get`, `calendar_create`, `calendar_update`, `calendar_move`, `calendar_delete`, `calendar_trash`, `calendar_restore` for events, issues and promos. `editorial.read` / `editorial.write`. Calendar saves were moved into `features/calendar/records.ts` so people and agents share validation, audit, promo history and Brain notes.
- ChartBuilder (`features/agents/chart-tools.ts`): `chart_options`, `list_charts`, `get_chart`, `create_chart`, `update_chart`, through `saveChart` (`charts.read` / `charts.write`).
- Forms builder and Research Extractor (`features/agents/builder-tools.ts`, endpoints `/agent-api/forms/<id>` and `/agent-api/research/<id>`): `get_form_builder`, `save_form_builder` (`modules/forms/agent-save.ts`), `get_form_responses` (`forms.export`); `get_research_project`, `add_research_source`, `edit_research_outline`.

**Platform agents**
- Read-only browsing (`features/agents/browse-tools.ts`, `browser.ts`): `browse_page`, `screenshot_page`, `qa_page`, and `as_role` on `open_page` (view as a role; `features/agents/view-as.ts` can only narrow access). Headless Chromium through `playwright-core` (`CHROMIUM_PATH`, installed in the Dockerfile; `DEPLOY.md`). Every non-GET request is cancelled; read-only passes are refused on server actions. The admin console is not browsable.
- With "Can make admin changes" (`features/agents/console-tools.ts`): `menu_get`, `menu_set_order` (organization sidebar, console sidebar, app cards), `app_image_set`, `app_card_update`, `organization_branding_get`, `organization_logo_set`. Same save functions as the console (`features/app-cards/menu-admin.ts`, `features/org-branding/staff.ts`), audited with the agent and reason.
- `support_tutorial_create`: publish a new Platform Support tutorial, audited `platform_support.article.created`.

**Console**
- AI Agents → **Permissions** tab (`/agents/permissions`), built from the tool registry (`features/agents/catalog.ts` `toolCatalog()`), so new tools appear on their own.
- Platform Support → **New tutorial** (`/support/articles/new`, super admins): a guide written in the console, with `source_path` `(console)`, kept by the repository sync (`docs/SUPPORT-KB.md`).
