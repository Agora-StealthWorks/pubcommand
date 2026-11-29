---
title: BrainChat answers appear as they are written
date: 2026-11-29
summary: BrainChat's answers now appear word by word, as they are written, instead of in jumps. While it works, it shows one short line saying what it is doing right now.
apps: [console, knowledge]
---

- **Live hub.** `features/brain-chat/live-bus.ts` holds the answers being written in this process. `runBrainChatTurn` publishes every text update and every tool step there, plus the final status.
- **Live route.** `app/sites/admin/brain/chat/[chatId]/live/route.ts` streams those updates as Server-Sent Events when it is asked for `text/event-stream`:
  - an `answer` event with the HTML and activity, throttled to one every 120 ms, and a `done` event at the end;
  - a ping every 15 s, and the stream reopens after 10 minutes;
  - it reads the database every 700 ms when the turn runs in another process, and to notice Stop.
  
  Without that header it still returns one JSON snapshot.
- **Page.** `features/brain-chat/live-answer.tsx` uses `EventSource`. After 3 failed connections it falls back to polling every 600 ms. While the answer runs it shows only the latest step; the full step list shows when the answer is done.
- **Labels.** One shared set of activity labels (`features/brain-chat/activity-labels.ts`) for the live and saved views.
