---
title: Bring back deleted ChartBuilder templates
date: 2026-12-07
summary: Deleted a ChartBuilder template by mistake? Open Templates, click Deleted templates and click Restore to bring it back, including built-in ones like Promo · Midnight.
apps: [charts]
---

Template deletes were already soft (`chart_templates.deleted_at`), but nothing could undo one, and starter seeding
(`ensureStarterTemplates`) skips deleted rows on purpose, so a deleted starter stayed gone. The Templates page now lists
deleted templates (`listDeletedTemplates`) in a collapsed **Deleted templates** section with a **Restore** button
(`restoreTemplateForm`). Restore clears `deleted_at`, uses the same permission check as delete (starters need
`charts.write`; your own templates you can always restore) and writes the `chart.template.restored` audit event.
