---
title: "AI Agents MCP: levels, access requests and easy connecting"
date: 2026-12-03
summary: "AI Agents is now AI Agents MCP. Anyone can connect Claude, ChatGPT or GrokBot from the new Connect page; a new assistant starts by only reading, and its owner can ask for more. Admins approve requests, set each assistant's level (Viewer, Editor, Admin or Custom) and see it in Settings → Users."
apps: [ai-agents, settings, console]
---

- **Name and branding.** Navigation, ⌘K, Menu & icons, page headings and agent messages say **AI Agents MCP**. The
  server is the **PubCommand MCP** by Agora StealthWorks (`features/agents/mcp-brand.ts` `MCP_NAME`): `serverInfo`
  `title`, `websiteUrl` and `icons`, OAuth `resource_name`, `service_documentation` (`<root>/mcp`) and `op_policy_uri`
  (`<root>/privacy`), the Cursor deeplink name, and the PubCommand logo plus "by Agora StealthWorks" on the consent
  screens. New public pages on the marketing host: `/mcp` and `/privacy`. Code identifiers are unchanged.
- **Levels.** One definition in `packages/core/src/agent-levels.ts` (`AGENT_LEVELS`): Org Viewer, Org Editor, Org Admin
  and Custom. Every MCP tool declares an `effect` (`read`, `write`, `delete`, `admin`); the level check is made once in
  `toolOffered()` (`features/agents/tools.ts`). `delete` and `admin` tools require a `reason` and name an undo path; a
  Custom agent's deletes and admin changes also need Manage on that tool's own app. `tools/list` now sends `title`,
  `readOnlyHint`, `destructiveHint` and `openWorldHint` from the effect. The agent's subject is built in one place,
  `loadAgentSubject()` (`packages/db/src/access.ts`), used by MCP and the page bridge; no agent ever gets the people,
  roles, agents or domains permissions, even one kept from an Owner role. The page bridge keeps agents off Settings →
  Users, Roles and Groups, and below Admin refuses buttons that delete, remove, discard, archive, merge, clear, reset,
  unlink, retire or revoke (icon-only buttons are read by their label). `assertAgentMay(effect, app)` (`lib/auth.ts`)
  guards destructive server actions across the apps (forms, funnels, calendar, charts, websites, Mini-Blog, research,
  testimonials, Track Record, Promo Packager, the Brain, iSpy, VidRipper, Publication Setup, Promos, Support); a refusal
  comes back to the agent as a plain message.
- **Data.** Migrations `20261203150000_agent_levels` (+ follow-ups): `ai_agents.level`, `custom_access` (JSON),
  `access_from_role`; new `ai_agent_level_requests` (RLS, one pending request per agent by partial unique index);
  `mcp_advisor_reports`; `ai_agent_calls` indexes. Backfill: org agents → Custom with `access_from_role = true` (exact
  previous role access, minus people, roles, agents and domains, shown as "Custom (kept from role …)").
- **Organizations.** Any member can add an agent for themselves, always at Org Viewer (key form and OAuth consent).
  Org admins (`agents.manage`) pick the owner and starting level, change levels on the agent page, set Custom access per
  app (`/agents/<id>/access`), and decide requests on the new **Requests** tab. Owners request the next level up
  (**Request Org Editor access**, then Org Admin). Tabs: Agents · Requests · Approvals · Settings · Connect. Settings →
  Users shows an agent's level and links to AI Agents MCP; the role and app-access actions refuse agent users.
- **Connect page** (`/agents/setup`, `features/agents/connect-cards.tsx`): Claude, ChatGPT and GrokBot cards, each
  with a one-click button when a directory listing is set and the custom connector steps always; API keys, Claude Code
  and other MCP clients under Advanced. One address for every organization: `app.<root>/api/mcp`.
- **Console** (super admins): AI Agents MCP tabs Agents · Requests · Permissions · Connectors. Any organization agent's
  level and any organization's requests can be set or decided from the console (audited on both logs, `via: console`). Permissions shows the level × tool matrix from `catalog.ts`
  (snapshot-tested). Connectors stores the Claude / ChatGPT directory listing links (`mcp_listings` platform setting,
  `features/agents/mcp-listings.ts`); the listing kit is `docs/MCP-CONNECTOR-LISTING.md`.
- **MCP Advisor** (Console → AI Models → MCP Advisor, super admins; `features/agents/advisor.ts`): findings from
  `ai_agent_calls`, agents, keys and connectors; **Ask the advisor** writes an AI report (`agents.mcp-advisor` in
  `AI_FEATURES`) in the background; nightly job `agents.mcp-advisor`.
- **Retention.** Nightly job `agents.calls-retention` deletes agent call records older than 180 days and advisor reports
  older than a year.
- **Audit.** `agents.level.changed`, `agents.level.requested`, `agents.level.request_approved`,
  `agents.level.request_denied`, `agents.mcp_advisor.asked`.
- Full description: `docs/AI-AGENTS.md`.
