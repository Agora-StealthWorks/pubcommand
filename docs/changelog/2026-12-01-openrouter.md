---
title: AI now runs through OpenRouter
date: 2026-12-01
summary: PubCommand's AI features now run through OpenRouter instead of calling Anthropic directly. They work the same way, and scheduled jobs use their own key with its own spending limit.
apps: [console]
---

- `packages/ai/src/provider.ts` picks the provider (`AI_PROVIDER`: `openrouter`, `anthropic`, `bedrock`; default OpenRouter when `OPENROUTER_API_KEY` is set) and maps Claude model names to OpenRouter ids.
- Jobs run inside `inBackgroundLane()` and use `OPENROUTER_API_BG_KEY`; `OPENROUTER_API_DEV_KEY` is used outside production.
- Answers report the OpenRouter dollar cost as `usage.costUsd`.
- `AI_PROVIDER=anthropic` switches back to Anthropic with `ANTHROPIC_API_KEY`. Bedrock is reserved and reports "not set up yet".
- See `docs/AI-PROVIDERS.md`.
