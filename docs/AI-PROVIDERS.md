# AI providers and keys

Every AI feature in PubCommand (Promo Analyzer, Packager, BrainChat, Brain and Knowledge Ask, iSpy, Intel, Research, Forms summaries and the rest) goes through one shared package, `@pubcommand/ai` (`packages/ai`). It has four ways to ask the AI: `runStructured` (a JSON answer), `runText` (prose), `streamText` (a long answer shown as it is written) and `runChat` (BrainChat, with tools). Features never call a provider directly.

## Which provider answers

The package speaks the Claude Messages API through the Anthropic SDK and only changes the address, key and model names per provider (`packages/ai/src/provider.ts`):

- **OpenRouter** (the default when `OPENROUTER_API_KEY` is set). Calls go to `https://openrouter.ai/api`. Claude model names are turned into OpenRouter ids (`claude-opus-5-5` becomes `anthropic/claude-opus-5.5`), and any other OpenRouter model id, such as `google/gemini-4-hydrogen`, can be used as is. OpenRouter moves a call between Claude's hosts (Anthropic, AWS, Google) on its own when one is down.
- **Anthropic** (`AI_PROVIDER=anthropic`): calls go straight to Anthropic with `ANTHROPIC_API_KEY`, with Anthropic's server-side fallback model. This is the instant way back if OpenRouter has a problem.
- **Amazon Bedrock** (`AI_PROVIDER=bedrock`): reserved. It is not set up yet, so AI features say so instead of answering. Adding it means a Bedrock client in `aiClient()`; no feature changes.

`AI_PROVIDER` chooses. Unset, PubCommand uses OpenRouter when its key is set, otherwise Anthropic.

## The three OpenRouter keys

Keys are split by risk, not by feature. The model is chosen per feature in code.

| Key | Used for |
| --- | --- |
| `OPENROUTER_API_KEY` | Calls people make in the app (analyze a promo, ask the Brain, BrainChat). |
| `OPENROUTER_API_BG_KEY` | Calls made by scheduled jobs (iSpy extraction and trends, Intel, nightly Brain learning). The job runner (`apps/web/src/lib/jobs/runner.ts`) runs every job inside `inBackgroundLane()`, so a runaway job hits this key's spending cap, not the app's. Unset: jobs use the main key. |
| `OPENROUTER_API_DEV_KEY` | Local machines and anything else where `NODE_ENV` is not production. Ignored in production. |

The Promo Model Playground (`docs/PROMO-MODEL.md`) has its own OpenRouter path, `runStructuredOpenRouter` in `packages/ai/src/openrouter.ts`, which calls OpenRouter's chat completions API to compare many models. Both paths pick keys with the same `openRouterKeyName()` rule.

## What is measured

Every answer reports its model, input and output tokens, cached tokens and, on OpenRouter, the dollar cost (`usage.costUsd`, read from the last stream event because the SDK drops it).

## Console → AI Models (every request recorded, models per feature)

**Admin Settings → AI Models** (`admin.<root>/ai-models`, staff who can manage apps) shows how fast, how costly and how reliable each AI feature is, lets an admin change a feature's model, and has a test bench.

- **Every request is recorded.** `runStructured`, `runText`, `streamText` and `runChat` hand a record to the recorder the web app registers on boot (`apps/web/src/features/ai-models/telemetry.ts`, `setAiCallRecorder`): feature, kind, provider, key lane, the model asked for and the model used, time taken, tokens, cost, status, error, a replayable copy of the request (text only; PDFs and images are kept as placeholders) and the answer (cut at 20,000 characters). Rows go to the platform table `ai_calls` (row-level security: platform only). Recording never slows or breaks a call.
- **Features.** Every AI call passes `feature: "<area>.<what>"` (or runs inside `withAiFeature`). The list with plain names is `AI_FEATURES` in `apps/web/src/features/ai-models/features.ts`; a test fails when a call has no feature id or one not in the list. Unnamed calls show as "Other".
- **Picking a model.** Every model picker lists all text models on OpenRouter (batch and router entries left out; `apps/web/src/features/ai-models/catalog.ts`), searchable by name or maker, with its price per million tokens. Claude models are saved under PubCommand's short names (`claude-sonnet-5-5`), others under their OpenRouter id.
- **Compare models** (each feature's page): pick up to three models. The page shows each one's price, estimated cost per request (the feature's real average tokens over 30 days at the model's list price) and per month (at the feature's real volume), next to the current model's actual average. **Run comparison** re-sends the feature's 1, 3 or 5 latest re-sendable requests to the picked models (`runComparison`); the runs are grouped by `bench_id`, and **Latest comparisons** shows per model how many answered, the average time and real cost, the cost per month, and the answers side by side with the original.
- **Changing a model.** An admin's model for a feature (`ai_model_settings`) replaces the model the code asks for, in every later call of that feature (cached in memory, refreshed every minute and at once in the server that saved it). Models are checked against OpenRouter's model list; Claude short ids (`claude-sonnet-5-5`) and any OpenRouter id (`google/…`, `openai/…`) work. **Reset** goes back to the code's model. The Promo Model readers are **locked** (they are calibrated on their model; try others in Promo Model → Playground). Features that send PDFs or images or search the web accept only Claude models (`claudeOnly`). A non-Claude model is ignored while the provider is not OpenRouter. **Safety net:** when an admin's model fails before anything was shown, the call runs again once on the code's own model (both attempts are recorded), so one bad choice never takes a feature down.
- **Test bench (one request).** Open a recorded request and send it again to up to three models (`replayAiCall`, inside `withAiTestRun`): it always uses the model named, is saved as a test run of that request (`test_run`, `replay_of_id`) and is left out of the feature's numbers. Chat turns are re-sent without their tools (fast mode is kept). Test runs cannot be re-tested. Single-request tests and comparisons are logged before any model call starts and together allow 60 model calls per person per hour (one model on one request is one call); one run may cost at most about $5, estimated from list prices and the feature's average request. Comparisons are grouped by the model that was picked (`requested_model`).
- **Size.** A request copy over 256,000 characters is cut down (long texts cut, the last 10 chat turns kept) and can then not be re-sent.
- **Privacy.** `ai_calls` holds organizations' prompts and answers in a platform-only table (staff who can manage apps). Features whose requests hold people's contact details (testimonials, form results, Intel and iSpy emails: `noCopy`) keep only the numbers, never the request or answer. Deleting an organization does not remove the other copies early; they follow the retention below. NUL characters are stripped before saving.
- **Retention.** The request copy and answer are cleared after 30 days and rows removed after 180 (`ai.calls-cleanup`, nightly).
- **Audit.** `ai_models.model_set` and `ai_models.model_reset` on `ai_model_setting`; `ai_models.test_run` and `ai_models.comparison_run` on `ai_call`.
- **Shared state.** The recorder, the model chooser, the feature scope, the key lane and the job runner's running-jobs list live on `globalThis` (`Symbol.for("pubcommand.ai.*")`): Next.js bundles `instrumentation.ts` apart from the pages, so module variables set on boot are not seen by the pages' AI calls.
- Not recorded: the Promo Model Playground's own OpenRouter path (`runStructuredOpenRouter`), which tracks its runs on the Playground page.
- `ai_usage_logs` (per organization and app, for the Usage page) is unchanged; `ai_calls` is the per-request technical record.

## Known limits

- Claude Haiku 5.5 on OpenRouter does not keep to the JSON format after a web search; Sonnet 5.5 and Opus 5.5 do. Features that use web search (Packager research) use the default model, Opus 5.5.
- Anthropic's `fallbacks: "default"` field is sent only to Anthropic; OpenRouter rejects it.
