---
title: BrainChat works again with the iSpy tools
date: 2026-11-29
summary: BrainChat stopped answering with an "AI rejected the request" error. That is fixed, so BrainChat can read the iSpy feed again.
apps: [knowledge, ispy]
---

- **Cause:** BrainChat sends every tool to Claude with strict tool use (`strict: true` in `packages/ai/src/chat.ts`). Strict mode rejects JSON Schema value limits. The iSpy tools' `page` / `limit` properties carry `minimum` / `maximum` (`apps/web/src/features/agents/ispy-tools.ts`), so the request failed with `tools.4.custom: For 'integer' type, property 'minimum' is not supported` (`ispy_feed` is BrainChat's fifth tool).
- **Fix:** `strictSafeSchema()` (`packages/ai/src/strict-schema.ts`) runs on every tool inside `runChat`. It removes `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, `multipleOf`, `minLength`, `maxLength`, `maxItems`, `pattern` and `minItems` above 1, and writes each limit into the property's description (e.g. "1–100"). MCP clients still see the original schemas, and the tools still clamp their inputs in code.
- **Tests:** `packages/ai/src/strict-schema.test.ts`, plus a check in `ispy-tools.test.ts` that no iSpy tool sends a limit once made strict-safe.
