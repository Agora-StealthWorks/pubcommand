# 2026-12-01: AI Models dashboard

## Shipped

- PR #99 (https://github.com/Agora-StealthWorks/pubcommand/pull/99): **Console → Admin Settings → AI Models**.
  - `@pubcommand/ai` records every `runStructured` / `runText` / `streamText` / `runChat` call into `ai_calls` (feature, model, time, tokens, cost, status, a capped replayable copy).
  - Per-feature admin models (`ai_model_settings`) with a fallback to the code's model when the chosen model fails.
  - A test bench that re-sends a real request to up to three models.
  - Every AI call site names its feature (`AI_FEATURES`), enforced by `apps/web/src/features/ai-models/ai-models.test.ts`.
  - Reviewed by qa, database and ui; their fixes are in the PR.

## Open

- **Organization ids.** `ai_calls` has no `organization_id`. Features with contact details keep no copy, but other organization prompts stay for up to 30 days after an organization is deleted. Adding the id needs an org scope (`withAiOrg`) at call sites.
- **Two naming schemes.** `ai_usage_logs` (`logAiUsage`) names the same calls under other ids (`promo.analyze` vs `promos.analyze`, `calendar.issue.assist` vs `editorial.writing-assist`). Unify on the `AI_FEATURES` ids.
- **UI proposals not done:**
  - change models only on the feature page;
  - reuse Usage's `RangePicker` and `DailyBars`;
  - hide the token column on phones.
- **Playground path not recorded.** `runStructuredOpenRouter` (the Promo Model Playground) is not recorded in `ai_calls`.

## Lessons

- **Test the call sites, not just the code.** A grep for AI calls missed two sites: generics like `Parameters<typeof x>[0]` broke the pattern. The enforcing test caught them. Keep a test whenever every call site must follow a rule.
- **Cache clients by every connection setting.** The OpenRouter client cache was keyed by API key only, so changing `OPENROUTER_BASE_URL` in tests or ops was ignored. It is now keyed by base URL and key.
- **Watch the shell when writing files.** zsh rejected `mkdir` of `[feature]` route paths inside a long heredoc command (Claude Code's safety parser). Use the Write tool for files under bracketed folders.

## Follow-up: compare models (PR #101)

- Stephen could not find how to compare models per feature, saw only 4 models, and found the dropdown odd. PR #101 (https://github.com/Agora-StealthWorks/pubcommand/pull/101) adds:
  - a **Compare models** panel on each feature, with prices, estimated cost per request and per month, and real runs on the latest requests;
  - a searchable picker of every OpenRouter text model.
- **Bug found by running it:** nothing was being recorded. `instrumentation.ts` registered the recorder in its own bundle's copy of `@pubcommand/ai`. The state now lives on `globalThis`.
- **Lesson (lasting):** module-level state set in `instrumentation.ts` is invisible to pages and server actions, because Next.js bundles them separately. Keep shared singletons on `globalThis` under `Symbol.for(...)`. Unit tests can't catch this; run the real page.
- **Lesson:** a local Postgres works here: `initdb` and `pg_ctl` from Homebrew, `LC_ALL=en_US.UTF-8`, and a short socket dir (`-k /tmp/...`, since paths over 103 bytes fail). Then run the app with `JOBS_ENABLED=false` and only `OPENROUTER_API_DEV_KEY` passed through `railway run ... env -i`.
