---
title: "ChartBuilder: edit templates"
date: 2026-12-02
summary: You can now change a chart template. On the Templates page, click the pencil (Edit) on a template, change the look, and click Save template.
apps: [charts]
---

- **Templates page** (`charts/templates/page.tsx`): an **Edit** button with a pencil icon on each template the person may edit. It opens `/charts?editTemplate=<id>`.
- **Template mode** in the editor (`editor.tsx`, `editingTemplate` prop): the save panel becomes "Editing a template" with Template name, Type (Promo / Publication), Description, **Save template** (overwrites the template's look, name, type and description), **Save as new template**, and **Back to templates**. The template opens at the size it was designed at; the ticker and dates are only for the preview.
- **Server action** `updateTemplateAction` (`actions.ts`): saves `styleOf(spec)` (design units) over the row and records `chart.template.updated` (`targetType: chart_template`) in the audit log.
- **Who may edit** (`context.ts` `canEditTemplate`): anyone who uses ChartBuilder can edit the team's own templates; starter templates (locked, including the imported OxfordHub ones) need charts.write. Deleting is unchanged. Charts already made from a template keep their look.
