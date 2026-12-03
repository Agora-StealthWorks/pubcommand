---
title: "Add to GrokBot opens reliably"
date: 2026-12-03
summary: "Add to GrokBot now opens a page that asks to open GrokBot, instead of sometimes doing nothing. If GrokBot still doesn't open, the card shows a direct link and three steps to add it by hand."
apps: [ai-agents]
---

**Add to GrokBot** (AI Agents MCP → Connect, the help page and the console) now opens Cursor's web install page
(`https://cursor.com/en/install-mcp?name=…&config=…`, `cursorWebInstallLink`) in a new tab. That page asks to open
GrokBot and installs the PubCommand MCP. Before, the button was a bare `cursor://` deeplink, which browsers can drop
without any prompt.

The deeplink stays as **Or open GrokBot directly**. Both links share `cursorConfigParam` (`features/agents/cursor.ts`).
The card also has "If GrokBot doesn't open" steps (Settings → MCP → add a custom MCP server → paste → Connect).
User-facing text says GrokBot, never Cursor.
