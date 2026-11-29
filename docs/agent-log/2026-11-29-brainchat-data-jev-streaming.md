# 2026-11-29 · BrainChat: fix, live app data, Jev router, streaming

## What shipped
- [#59](https://github.com/Agora-StealthWorks/pubcommand/pull/59): fixed BrainChat's "AI rejected the request" error (`tools.4.custom: For 'integer' type, property 'minimum' is not supported`). `strictSafeSchema()` (`packages/ai/src/strict-schema.ts`) strips value limits from every tool schema in `runChat` and moves them into the descriptions.
- [#61](https://github.com/Agora-StealthWorks/pubcommand/pull/61):
  - **Shared tools.** BrainChat uses the shared agent tools through `features/agents/chat-tools.ts`: a read-only staff context plus an allowlist.
  - **New read-only tools** in `features/agents/insight-tools.ts`, also available to MCP agents:
    - Track Record: `track_record_*`.
    - Promo Analyzer: `promo_*`.
    - Agora sales: `sales_*`, for platform callers and Reporting staff only.
  - **Jev turn router** (`features/brain-chat/router.ts`, `packages/ai/src/jev.ts`): it picks the effort and the tool groups for each turn.
  - **Prompt** rewritten for conversation and for using the data.
  - **Streaming answers:** an SSE live route plus an in-process hub (`features/brain-chat/live-bus.ts`), with a polling fallback.
  - **Sales rule.** Agora sales may teach the Brain (Stephen, 2026-11-29). Recorded in `docs/REPORTING.md`, and in the `brain` repo's `CLAUDE.md` on branch `claude/nice-davinci-07walz` (not merged).
- Plan for the remaining phases: org BrainChat app, learning from chats, Jev in the Promo Analyzer, and the Book Library. They are in this session's plan, summarized under Open below.

## Open
- **`JEV_API_KEY` is not set on Railway.** Stephen sets it on the `pubcommand` service.
  - The key saved through the session's credential form lives only in the cloud environment's proxy, for `api.typesafe.ai`. Agents cannot read it or copy it to Railway.
  - Until it is set, BrainChat sends every permitted tool at medium effort.
- **Next phases:**
  1. BrainChat as an org app: module, permissions, org tables with RLS, per-org data switches.
  2. Learning from chats: a nightly job that auto-saves flagged notes to "BrainChat learnings", with Jev as the filter and thumbs feedback.
  3. Jev in the Promo Analyzer: framework checklist, second scorer, predicted tier, and weight fitting against real results.
  4. Book Library: upload marketing and copy books; the AI writes chapter lessons, a summary and frameworks. The 24 PDFs in the brain repo's `Resources/Books/` come first.
  5. Nightly brain-repo sync.
- **Not yet checked:** a live BrainChat turn with every tool (about 30) on production. The shared tools go non-strict to stay under strict mode's per-request limits; confirm on the first real turn.

## Lessons
- `strict: true` tools reject `minimum`, `maximum`, `maxLength` and similar value limits. Many strict tools or nullable properties in one request may also hit per-request limits, so send big shared tool sets with `strict: false` and check inputs in code (`schemaProblem`).
- **Local tests.** The web tests need `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/pubcommand` exported, which matches CI. Without it, turbo runs fail with "Environment variable not found: DATABASE_URL".
- **Proxy.** Node's built-in `fetch` does not go through the cloud sandbox's HTTPS proxy, so live API checks from scripts fail there; use `curl`. Production has no proxy.
- **apps/web test location.** Vitest only picks up `src/features/**/*.test.ts`, so route tests go under `src/features` and import the route by its `@/app/...` path.
- **Flaky tamper test.** `modules/forms/forms-more.test.ts` ("refuses tampered ciphertext") failed about 1 run in 250. It rewrote the last two base64 characters to "AA", and the last character carries padding bits, so sometimes the bytes did not change. It now flips a bit in the decoded ciphertext. When you tamper with base64 in a test, change the bytes, not the text.
