# 2026-11-29 — VidRipper: Rev AI, iSpy publishers, PubCommand Extension

## Shipped
- #33 (https://github.com/Agora-StealthWorks/pubcommand/pull/33): Rev AI transcribes every video (captions as fallback), the transcript is the promo (auto-sent to Promo Analyzer), 12 screenshots + zip, headline, one iSpy publisher list for videos and emails (publisher → brand → publication by pub code), "Publication" wording.
- #36: internal publishers via their publications' links; backfill publishers on older captures; preview-token test fix.
- #39: ported the original VidRipper (`stephenpriorhub/vidripper`): browser capture, headline block (eyebrow/headline/subhead/subhead2, its prompt), Vidalytics streams from `loader.min.js`.
- #41: **PubCommand Extension** (one Chrome extension, sign-in to PubCommand, all of a person's organizations, features as modules; VidRipper first). `docs/EXTENSION.md`.
- This PR: promo name (editable, top line) and creative code (extension, paste field, video page) → Promo Analyzer `promoCode` → promo stats on the video.

## Open
- The video picker's brands/publications come from the linked organization's Publication Setup; iSpy now also has its own brands (`ispy_brands`, #35). Decide whether the picker should follow iSpy's brand level.
- The extension is "Load unpacked"; publishing it to the Chrome Web Store would give automatic updates.
- Server-side full-page screenshots (the original used Playwright + uploaded cookies) are not ported; the extension's screenshot covers gated pages.

## Lesson
- The Rev AI token and every capture tool live on the `pubcommand` web service; check `get_environment` allowlists before fetching a publisher page (WebFetch cannot reach hosts the proxy allows).
- When a PR is squash-merged, the branch keeps the old commits: restart it from `main` and merge the old branch with `-s ours` (no force-push), or later pushes are rejected.
