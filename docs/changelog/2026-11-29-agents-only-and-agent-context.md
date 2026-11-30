---
title: Guides only the support assistant reads, and a place to brief each assistant
date: 2026-11-29
summary: Some guides, like the one explaining PubCommand's links, are now for the support assistant only and no longer appear on the Support pages. Staff can also give each assistant its own briefing, called Agent context, such as its tone or when to hand over to a person.
apps: [support, console]
---

- New audience **Agents only** (`agents-only`, migration `20261129230000_support_agents_only_and_context`, added to every existing profile). `visibleAudiences()` never returns it, so the reader (`app.<root>/support`) hides it from everyone, staff included; `agentReadAudiences()` lets an agent read it for any person when its profile allows it (read API with a user token, ElevenLabs push, MCP tools for organization agents).
- The generated **How PubCommand links work** article moved to Agents only. Generated articles now hash their placement too, so a move is written on the next sync.
- **Agent context** (`platform_support_profiles.agent_context`): a text box per access profile in the console, rendered into the agent's prompt under "Context from PubCommand" before the fixed rules, on every push and in the bundle's `guide.md`.
