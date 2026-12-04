---
title: "Emergency off switch for AI agents"
date: 2026-12-04
summary: "Admins can now switch off every AI agent in their organization with one button, in AI Agents MCP → Settings. Agents stop straight away, and switching back on brings everything back with nothing to reconnect."
apps: [ai-agents, console]
---

An emergency stop for the PubCommand MCP at two levels (`features/agents/kill-switch.ts`):

- **Organization**: admins with `agents.manage` use **Emergency off** in AI Agents MCP → Settings. Stored on
  `ai_agent_settings` (`agents_off_at`, `agents_off_by_id`, `agents_off_reason`; migration
  `20261204120000_agents_emergency_off`).
- **Platform**: super admins use **Emergency off** on Console → AI Agents MCP → Agents. Stored in the platform
  setting `mcp_emergency_off`. It wins over every organization's switch; organizations see "Switched off by PubCommand".

While off, every agent call is refused: MCP calls on every host get 503 (`authenticateAgent`), agent passes are
refused (`readAgentFromRequest`: page bridge and `/agent-api`), each tool call in a batch re-checks the switch,
the token endpoint answers 503 `temporarily_unavailable` (with `Retry-After: 300`, never `invalid_grant`, so
clients keep their tokens) for code and refresh grants without using them up, the consent pages show no Approve
button, and new API keys cannot be made. Both switches are read on every request, so a flip takes effect at once.

Nothing is deleted: agents, keys and connections stay. Switching needs a reason and a confirm box, is refused
for agents, and is audited (`agents.switched_off` / `agents.switched_on` on the organization log;
`agents.mcp.switched_off` / `agents.mcp.switched_on` on the platform log). The MCP Advisor raises a high finding
while a switch is off and counts calls refused while off. Tests: `features/agents/kill-switch.test.ts`.
