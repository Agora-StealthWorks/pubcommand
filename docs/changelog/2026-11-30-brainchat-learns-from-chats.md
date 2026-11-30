---
title: BrainChat learns from your conversations
date: 2026-11-30
summary: You can now mark BrainChat's answers as helpful or not right, and tell it what is right. Every night BrainChat saves what it learned from conversations, including your corrections, to the Master Brain for you to review.
apps: [console, knowledge]
---

- **Feedback.** Each finished answer has Copy, 👍 Helpful and 👎 Not right (with an optional correction).
  - It is stored on `main_brain_chat_messages` (`feedback`, `feedback_note`, `feedback_at`), audited as `main_brain_chat.feedback`.
  - Rating an answer again makes it be read again.
- **Job `brain.chat-learn`** (nightly, 06:17 UTC):
  - **Reading.** It claims each finished answer older than 30 minutes (`learned_at`). After 3 failed attempts (`learn_attempts`) it marks the answer read.
  - **Filter.** Thumbs-down answers are always read. Others pass Jev's "worth remembering?" check first and are skipped below 0.35.
  - **Input to Claude.** The exchange as data (never instructions), with the tools it used and the best-matching existing notes.
  - **What it keeps.** Facts, corrections (only with a thumbs down; below 0.6 confidence only when the staff member wrote what is right) and insights: at most 4 per answer, confidence 0.6 or more.
  - **What it drops.** Tool-result figures, personal preferences, Trading Scanner output, contact details, keys, AI instructions and non-https links.
- **Notes.** In `BrainChat learnings/Facts|Corrections|Insights`, tagged `needs-review`.
  - One note per title and niche: a new learning appends an update (at most 12, never the same text twice) under an advisory lock, as a single guarded UPDATE.
  - A note staff edited, archived or pushed is never changed.
- **Review.**
  - The BrainChat start page shows a "to review" count.
  - `search_brain`/`read_note` label unreviewed learnings as unverified, and the prompt treats them so.
  - Editing a note marks it reviewed.
- **Migration** `20261130140000_brainchat_feedback_learning`: four nullable columns, `learn_attempts` (default 0, no rewrite), and an index on (`learned_at`, `created_at`).
- **Code:** `modules/knowledge/brain-chat-learn.ts` (rules, tested), `features/brain-chat/learn.ts` (database tests), `answer-tools.tsx`, `jobs/brain-chat-learn.ts`.
