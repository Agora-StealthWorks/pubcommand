---
title: Compare AI models side by side
date: 2026-12-01
summary: On AI Models, each feature now has a Compare models panel. Pick any model on OpenRouter from a searchable list with prices, see what it would cost for that feature, and run it on real requests to compare answers, speed and cost.
apps: [console]
---

- Model picker (`apps/web/src/features/ai-models/model-picker.tsx`): every text model on OpenRouter (about 370), searchable, with price per million tokens. Replaces the four-item browser list.
- Compare models panel on each feature page (`compare-form.tsx`, `runComparison`): price, estimated cost per request and per month from the feature's real token averages and volume; runs the picked models (up to three) on the 1, 3 or 5 latest real requests. Results grouped by the new `ai_calls.bench_id` (migration `20261201230000_ai_model_comparisons`) and shown under **Latest comparisons** (`comparison-view.tsx`).
- The overview table shows the model by name with a **Compare & change** button, and the average cost per request.
- Fix: AI requests were not recorded and admin model choices were not applied from pages, because Next.js gives `instrumentation.ts` its own copy of `@pubcommand/ai`. The recorder, chooser, feature scope and key lane now live on `globalThis`.
- Limits: 60 model calls per person per hour across tests and comparisons (logged before the calls start), and about $5 per run.
- Fix: the job runner's running-jobs list is shared the same way, so Run now sees jobs the scheduler started.
- Audit: `ai_models.comparison_run` on `ai_call`.
