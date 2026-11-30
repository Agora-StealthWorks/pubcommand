---
title: Fill the promo record from existing data
date: 2026-11-30
summary: Staff can fill in every promo's copy versions, codes, front-end or back-end type and mail month from data PubCommand already has, with one button on the console's Promo model page. It only adds things and never moves or deletes a promo.
apps: [console, promo-studio]
---

- New job `promo-model.backfill` (manual only: **Fill promo record** on `/promo-model`, needs `platform.reporting.view` and job rights, logged as `promo_model.backfill_started`; or Usage → Jobs → Run now). Code: `apps/web/src/features/promo-model/backfill.ts`.
- Per organization (console workspace included, `tenantDb`): primary live `promo_versions` from `promos.source_text` (copy hash of the cleaned text), `promo_codes` split from `promos.promo_code` (first = `creative`, rest = `alias`) plus aliases from linked `PromoPerformance` rows, `promos.bucket` from the Analyzer type and `promos.mail_month` from the earliest `sales_records.mail_date` of the creative code, only where empty. Console copies (`copied_from_id`) and deleted promos are skipped and counted.
- Platform: the 158 testbed training readings (r1, r2, opening; `reader_model` `claude-testbed`) into `promo_readings` from `modules/promo-studio/model/artifacts/training-readings.json` (no results; written offline by `tools/promo-model/export_training_readings.ts`), and `promo_model_versions` `v1` as production with the artifact hash and backtest metrics when missing.
- Additive and idempotent: a second run creates nothing. Docs: `docs/PROMO-MODEL.md`, "The universal promo record today".
