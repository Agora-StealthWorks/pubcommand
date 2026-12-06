# 2026-12-06 — Promo record downloads

**Shipped:** [PR #192](https://github.com/Agora-StealthWorks/pubcommand/pull/192). Promo Analyzer record header (and More → Copy) now has
**Analysis (Word)**, **Original file** (uploaded `source`, else newest `draft_source`) and **Transcript (Word)**
(`/promo-studio/<id>/transcript`: headline block, registry publisher/publication, creative code, then the copy).
`parseVideoPromoText` (reverse of `videoPromoText`) lives in `modules/intel/video.ts`.

**Open:**
- Read-only views (market and shared promos from other organizations) do not get the buttons yet.
- The `files/[fileId]` route serves only `data`, not `storageKey` bytes. Nothing writes `storageKey` for promo files
  today, but if bucket storage is turned on that route needs the same `fileBytes` fallback as `pipeline.ts`.

**Lesson:** `pnpm` is not on PATH in this Mac's shell; `npx -y pnpm@10.33.4` works. Repo auto-merge is off, so
merge on green with `gh pr merge` after the checks finish.
