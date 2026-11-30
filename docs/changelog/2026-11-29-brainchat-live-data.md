---
title: BrainChat can now read Track Record, promos, sales and publications
date: 2026-11-29
summary: BrainChat can now answer questions with live numbers from Track Record, the Promo Analyzer, Agora sales and Publication Setup, not just the Brain and iSpy. It also answers more like a colleague, and it picks the data each question needs so simple questions are quicker.
apps: [console, knowledge]
---

- **Strict mode.** The shared tools go with `strict: false` (`ChatTool.strict`, `packages/ai/src/chat.ts`), so one request never hits strict mode's per-request limits; inputs are still checked against each schema before a tool runs. BrainChat's own four Brain tools stay strict.
- **Shared tools.** BrainChat now uses the agent tools (`features/agents`) through `features/agents/chat-tools.ts`. `staffChatContext()` builds a read-only platform context for the staff member, and `toChatTool()` adapts tools to strict schemas. The allowlist `BRAINCHAT_AGENT_TOOLS` covers organizations, Publication Setup reads, iSpy, Support, and the new insight tools. The old `ispyChatTools()` is gone.
- **New insight tools** (`features/agents/insight-tools.ts`, read-only, also available to MCP agents):
  - `track_record_publications` and `track_record_trades`;
  - `promo_search`, `promo_get`, `promo_results`, `promo_best_performers` and `promo_lessons`;
  - `sales_report` and `sales_breakdown`, for platform callers only. In BrainChat they also need `platform.reporting.view`.
- **Jev turn router** (`features/brain-chat/router.ts`, `packages/ai/src/jev.ts`). One TypeSafe Jev call per message, about 0.2 s:
  - It picks the effort: quick, normal or deep, mapped to low, medium or high.
  - It picks the tool groups, keeping each group at a probability of 0.35 or more.
  - The decision is shown as the first activity line.
  - Without `JEV_API_KEY` (`DEPLOY.md`), or when Jev fails, every permitted tool is sent at medium effort.
- **Prompt.** `BRAINCHAT_SYSTEM` now covers:
  - how to use the data tools;
  - suggestions only when asked, labelled, with their basis;
  - a conversational style: answer first, then detail.
- **Sales rule.** Agora sales may now teach the Master Brain (`docs/REPORTING.md`).
- **Tutorial:** `docs/tutorials/console-brainchat.md`.
