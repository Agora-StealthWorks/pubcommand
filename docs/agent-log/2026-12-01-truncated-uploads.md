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

## Still open

- The publications work requested mid-session (IMC missing from VidRipper/wiki, Editor column, dropping the "also …" names) was meant for another chat and was **not** shipped here. It is kept unpushed on local branch `backup/kind-pascal-with-pubs` (commit `5870797`). QA notes for it: the Editor column falls back to a contributor; a name-only match can re-code a Setup record; auto-map bypasses the 14-day guard.

## Lesson

- To call a server action by raw HTTP for a test, encode with React's `encodeReply`: a `FormData` argument becomes field `0` = `["$K1"]` plus fields prefixed `_1_`. The file parts must come **before** field `0`, or the action receives an empty FormData.
- Never `git add -A` while an agent worktree sits under `.claude/worktrees/`: it gets committed as an embedded repo. That folder is now in `.gitignore`.
