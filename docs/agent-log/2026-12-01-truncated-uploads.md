# 2026-12-01: Truncated uploads audit (route handlers and server actions)

## What shipped

- `withBufferedBody()` (`apps/web/src/lib/buffered-body.ts`) wraps every `POST`/`PUT`/`PATCH`/`DELETE` route handler (41 route files). It reads the whole body first, with a per-route size cap (413 above it; 400 on a dropped upload). `features/request-body/buffered-body.test.ts` fails on an unwrapped export or a re-export of an unchecked file.
- AGENTS.md rule updated, `docs/ARCHITECTURE.md`, changelog `2026-12-01-uploads-arrive-whole.md`.
- PR: see the `claude/kind-pascal-4lery7` pull request.

## Findings (production build, `next build && next start`, 64 KB chunks)

- Route handler, body read straight away: 8 and 20 MB intact.
- After `await params` or `await Promise.resolve()` (microtasks only): intact.
- After any event-loop await (1 ms, 5 ms, 20 ms, 50 ms, 200 ms timer): 130 KB–1.3 MB missing. Multipart fails with "Failed to parse body as FormData".
- With the wrapper: 8 MB after 200 ms and 20 MB multipart after 500 ms both arrived byte-exact.
- Server actions: 5, 8 and 20 MB slow multipart uploads all byte-exact. Next's `handleAction` pipes `req.body` into busboy before any I/O. Promo files, vault zips, Book Library, funnel images use server actions: no change needed.

## Also shipped this session

- [Agora-StealthWorks/pubcommand#107](https://github.com/Agora-StealthWorks/pubcommand/pull/107): the upload fix above (merged, deployed).
- [Agora-StealthWorks/pubcommand#108](https://github.com/Agora-StealthWorks/pubcommand/pull/108): Console publications get a Publication Setup record on save, so new ones (IMC) reach VidRipper's picker and the org Wiki. There is also a nightly 14-day catch-up. The Editor column replaces the Gurus count, and "also …" aliases are gone from the list.
- [Agora-StealthWorks/pubcommand#111](https://github.com/Agora-StealthWorks/pubcommand/pull/111): the VidRipper video page reads Reporting stats (codes matched ignoring case and spaces: "IMCBLACK26 - 1"). The Promo Analyzer notice says why and where to fix it. Reporting shows a ◆ promo mark per creative code. The console VidRipper list shows every organization's videos.

## Still open

- Banyan Hill has Promo Analyzer (`promo-studio`) **Blocked** in Console → Organizations → Apps, set 2026-11-30 by Stephen's account. Stephen must set it to Allowed for VidRipper → Promo Analyzer to work there.
- The nightly `copyVideosIntoConsole` job still makes console copies of videos. The console list now hides them, so the job could be retired (one record per real thing).
- Three registry publications have no pub code, so they get no Setup record: Oxford Club Live, Oxford Club Special Opportunities, Monument Traders Alliance Alerts.

## Lesson

- To call a server action by raw HTTP for a test, encode with React's `encodeReply`: a `FormData` argument becomes field `0` = `["$K1"]` plus fields prefixed `_1_`. The file parts must come **before** field `0`, or the action receives an empty FormData.
- Never `git add -A` while an agent worktree sits under `.claude/worktrees/`: it gets committed as an embedded repo. That folder is now in `.gitignore`.
- Messages for several topics can arrive in one chat by mistake. Keep each topic on its own branch and PR from the start (agents in worktrees), so dropping or shipping one doesn't need history surgery.
