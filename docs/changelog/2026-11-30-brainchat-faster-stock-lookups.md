---
title: BrainChat answers faster, and finds who recommended a stock in one step
date: 2026-11-30
summary: BrainChat now answers questions like "Which editors recommended NVIDIA?" in one quick step. It checks every publication's track record, the editors' bios and promo claims together. It also answers faster overall and says what it is checking right away.
apps: [console, knowledge, performance]
---

- **Why it was slow.** "What editors have recommended NVIDA?" took 43 s:
  - the Jev router left out the Track Record group (scored 0.18);
  - no tool searched a ticker across publications;
  - the model ran 3 searches and 8 note reads over about 12 sequential rounds before writing.
- **`ticker_lookup`** (`features/agents/insight-tools.ts`, also an MCP tool) returns three things in one call:
  - the Track Record trades of a ticker across every tracked publication (and every organization for platform callers), grouped by publication with editors and a summary;
  - the editors whose bios, credentials or track-record text mention the company or ticker;
  - Master Brain notes that mention it, as unverified claims.
  
  It is always sent in BrainChat.
- **Router.** The Track Record question now covers stock picks and recommendations.
- **Prompt.** Use the most direct tool first, call independent tools together, stop when the question is answerable (two or three steps, at most three note reads), and write one short line about what is being checked first.
- **Fast mode, off by default.** `runChat` takes `speed: "fast"` and retries the step at standard speed on a fast-mode rate limit. BrainChat uses standard speed; fast mode only runs with `BRAINCHAT_FAST=on`.
