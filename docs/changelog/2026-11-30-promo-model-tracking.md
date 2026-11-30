---
title: Promo model tracking page and Brain notes
date: 2026-11-30
summary: Staff who can see Reporting now have a Promo model page in the console that shows how well the promo model's predictions match real results, which alarms are on, and which copy rules held up. The Master Brain gets a Promo model folder with the model card, one note per rule and a monthly tracking report.
apps: [console, knowledge]
---

- New console page `/promo-model` (sidebar **Promo model**, permission `platform.reporting.view`) with two tabs:
  - **Tracking**: rolling Spearman over the latest 50 measured promos with a seeded bootstrap 95% range (overall, front-end, back-end, within product), each part on its own, band averages with counts, coverage for the month, the five biggest misses each way, and the alarms from the tracking instructions. Below 30 measured promos it shows "Not enough yet (n of 30)". Late predictions and re-runs are never judged; re-scores keep the first prediction.
  - **Rules**: the held / not held / reversed / unproven list from the model testbed (`features/promo-model/rules.ts`), with scope, r, n, status and the live check on promos scored before mailing. A rule near zero for two quarters is retired.
- New job `promo-model.brain` (1st of each month, 6:47 AM Eastern; also on boot when the model card is missing, Run now, and **Update Brain notes** on the page, which needs Master Brain access and is logged as `promo_model.brain_notes_updated` on `main_brain_note`). It writes keyed notes in the Master Brain folder "Promo model": model card, one note per rule, corrections of record and `Promo model tracking: <month>`. Reruns update in place; notes staff edited are kept; no revenue figures.
- Pure code: `tracking.ts` (report and alarms), `brain-notes.ts` (note text); database code: `run-brain.ts`. Docs: `docs/PROMO-MODEL.md`.
