# 2026-12-01: OpenRouter for all AI calls, console menu order

## Shipped
- [Agora-StealthWorks/pubcommand#93](https://github.com/Agora-StealthWorks/pubcommand/pull/93): Admin Settings moved to the bottom of the console menu, with a small "Admin Panel:" label at the top. The deploy succeeded (Railway `bce5ab87`).
- [Agora-StealthWorks/pubcommand#94](https://github.com/Agora-StealthWorks/pubcommand/pull/94): every AI call goes through OpenRouter (`packages/ai/src/provider.ts`, `docs/AI-PROVIDERS.md`). Three keys: `OPENROUTER_API_KEY` (app), `OPENROUTER_API_BG_KEY` (jobs, through `inBackgroundLane()` in the job runner) and `OPENROUTER_API_DEV_KEY` (outside production). Setting `AI_PROVIDER=anthropic` switches back; Bedrock is reserved. Each answer now carries `usage.costUsd`.

## Open
- AI Models dashboard (mockup approved by Stephen): cost, speed and failure rate per feature and model; a model picker per feature saved in the database; a test bench that replays saved requests against another model. It needs `ai_usage_logs` to gain latency, cost, status and (for replays) a capped, 30-day store of request inputs, which means a migration and a `database` review.
- Prompt-cache reads show on OpenRouter for long prompts. Watch cached tokens on the Usage page after the switch.

## Lessons
- OpenRouter's `/api/v1/messages` speaks the Claude Messages API, so the Anthropic SDK works with only `baseURL` and `authToken` changed. It rejects Anthropic's `fallbacks: "default"`. The cost is only in the stream's last `message_delta` usage (the SDK's final message drops it).
- Claude Haiku 5.5 through OpenRouter ignores the JSON format after a web search; Sonnet and Opus keep it.
- The promo-model readers' firewall test allow-lists every package `@pubcommand/ai` imports; a new Node built-in there must be added to `ALLOWED_PACKAGES`.
- Another session switched the shared checkout to its branch mid-task, and `git add -A` committed its unsaved work. Check `git status -sb` before committing, and use a worktree when sessions share a repository.
