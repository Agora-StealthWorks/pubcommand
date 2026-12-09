---
title: "Live Rooms: AI agents can post as a room bot"
date: 2026-12-09
summary: Save a bot's key under Live Rooms → Bots → Use with AI agents, and your AI agent can read a room's chat and post as that bot.
apps: [rooms, ai-agents]
---

- Live Rooms → Bots has a new **Use with AI agents** section. An organization admin (`rooms.manage`) pastes a bot key (checked with Webinar Rooms' `GET /api/bot/channels`, and the bot must be the brand's) or ticks **Use with AI agents** when adding a bot. One key per brand, in the new `rooms_bot_keys` table (row-level security), encrypted with `AUTH_SECRET` (AES-256-GCM, `@pubcommand/auth` secret-box, purpose `rooms-bot-key`). The page shows only "Key saved (wrb_…1234)". **Remove key** calls `assertAgentMay("delete", "rooms")`; deleting the bot removes its stored key.
- New PubCommand MCP tools for organization agents (`features/agents/rooms-bot-tools.ts`): `list_room_bot_channels` (read), `read_room_chat` (read, `channelId`, optional `since`) and `post_room_message` (write, `channelId`, `body`; needs `rooms.live`). They call `<rooms site>/api/bot/*` with the brand's stored key as the Bearer token. An optional `brand` picks the brand; otherwise the default brand when it has a key, else the only brand with one.
- The key is never logged, audited, returned or put in a URL; Webinar Rooms error text is not repeated. Audit: `rooms.bot.agent_key_saved`, `rooms.bot.agent_key_removed`, `rooms.bot.agent_posted` (no chat text).
