# 2026-12-04: Promo drafts, draft scores and Go Live (step 4 of the Calendar redo)

**Shipped:** the `calendar-step4-drafts` pull request (not merged by the builder). Migration
`20261206150000_promo_drafts`.

- Drafts card on the promo project page: Word, PDF or pasted uploads (`promo_drafts`, file bytes in
  `promo_draft_files`), numbered, soft removal, own draft page and download route.
- Visibility (`features/promo-projects/draft-access.ts`) checked on the server in every reader; teammates see the count.
- Analyze reuses the Promo Analyzer readers (`runReading`, not saved) and `scorePromo` copy-only; stored only on the
  draft. `PROMO_DRAFTS_ENABLED` is on; job `editorial.draft-analysis` drains the queue.
- Go Live (`go-live.ts`) in one transaction; the launch stage runs it with the newest draft.
- Agent tools `promo_drafts_list`, `promo_draft_get`, `promo_draft_analyze`, `promo_go_live`.

**Open:** agents cannot upload drafts; the console shows draft text but no file download; each analysis costs six
reader calls; the card groups Proof and Close into one score (the mockup had them apart).

**Lesson:** main squashed the step 3 branch this work was built on, so `git merge origin/main` conflicted in every
shared file although the trees were the same. Check `git diff <base> origin/main` first: when it is empty, keep your
side for every conflicted file, and grep for `<<<<<<<` before committing (paths with `[brackets]` were easy to miss).
