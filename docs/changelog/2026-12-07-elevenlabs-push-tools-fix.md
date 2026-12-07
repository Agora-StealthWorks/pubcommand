---
title: "Pushing an agent to ElevenLabs works again when it already has tools"
date: 2026-12-07
summary: "Push to ElevenLabs no longer fails with \"Cannot specify both tools and tool IDs\". Agents that already have tools attached can be pushed again."
apps: [support]
---

ElevenLabs returns an agent's tools twice when it is read: expanded under `prompt.tools` and by id under
`prompt.tool_ids`. The push copied the agent's current prompt settings back, so it sent both, and ElevenLabs refused the
update with a 400. The push now drops the expanded `tools` copy and sends `tool_ids` only (our tools plus any tools
attached by hand, which are kept).
