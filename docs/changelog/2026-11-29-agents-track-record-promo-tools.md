---
title: AI agents can read Track Record and Promo Analyzer data
date: 2026-11-29
summary: Your organization's AI agents (Claude, GrokBot and others connected to PubCommand) can now look up your publications' track records and your promos, their reviews, results and copy lessons. They only see the brands and apps their access allows.
apps: [ai-agents, performance, promo-studio]
---

- New read-only MCP tools (`apps/web/src/features/agents/insight-tools.ts`):
  - Track Record (`performance.read`): `track_record_publications` and `track_record_trades`.
  - Promo Analyzer (`promo.read`): `promo_search`, `promo_get`, `promo_results`, `promo_best_performers` and `promo_lessons`.
- **Access.**
  - Organization agents read their own organization only. Passing another `organization` is refused.
  - With no `brand`, a tool uses the first brand the agent may read in that app.
  - Tools are listed only when the agent can read the app in some brand.
- **Platform agents** pass `organization` and get the same tools, plus `sales_report` and `sales_breakdown` (Agora sales).
- Documented in `docs/AI-AGENTS.md` and `docs/tutorials/ai-agents.md`.
