---
title: "Upload drafts, score them and Go Live from a promo project"
date: 2026-12-04
summary: "You can now upload each draft of a promo (Word, PDF or pasted text) to its promo project, get a score for it and see how it changed since the last draft. When it is ready, Go Live makes the chosen draft the live promo."
apps: [editorial]
---

The promo project page has a **Drafts** card (it used to say "Draft copy (coming next)").

- **Uploads**: a .docx or .pdf file (text read on upload; scanned PDFs are refused) or pasted copy, with an optional
  note. Drafts are numbered per project, with the uploader and date, and open on their own page (copy, analysis,
  file download). Removal is a soft delete. Audited `promo_draft.created`, `promo_draft.deleted`; new table
  `promo_draft_files` for the file bytes; migration `20261206150000_promo_drafts`.
- **Who reads drafts**: the owner, the people on the project, View promo drafts (`editorial.drafts.view_all`) and
  platform admins, and everyone once the copy-opening stage (CUB) is reached. Enforced on the server in the project
  page, the draft page, the download route, the agent tools and the console. Others see only the draft count.
- **Analyze**: the Promo Analyzer's readers and copy score (`scorePromo`, copy only) run on the draft. The score out of
  100, group scores (Big idea, Lead, Proof, Close, Flow), strengths and what to work on are stored only on the draft
  (`promo_drafts.analysis`), never in readings, predictions, promo versions or the Brain. Each draft shows the change
  since the previous analyzed one. `PROMO_DRAFTS_ENABLED` is on: stages set to analyze automatically queue the newest
  draft once, and the job `editorial.draft-analysis` (every 5 minutes) runs the queue.
- **Go Live**: one audited transaction makes the promo live with the default visibility, writes the chosen draft as its
  live primary promo version, stamps the launch and moves the project to the launch stage; the Brain then learns the
  promo. Moving to the launch stage does the same with the newest draft. Refused without a draft. Leaving the launch
  stage keeps the promo live and says so.
- **Agents**: new tools `promo_drafts_list`, `promo_draft_get`, `promo_draft_analyze` and `promo_go_live`;
  `calendar_update` no longer launches a draft promo.
- **Privacy**: draft text, notes, scores and analyses stay out of the project history, the audit metadata, usage
  capture (`promo_draft`, `promo_draft_file` are skipped) and the AI calls log (feature `promo-drafts.reader`, numbers
  only). Only a draft reader can launch; Go Live also queues the Promo Analyzer's analysis of the live promo.
- **Stage settings**: Settings → Calendar never leaves a promo that isn't live yet on the launch stage: removing a stage
  refuses the launch stage as their target, another stage cannot become the launch stage while they sit on it, and
  switching between the organization's list and a brand's own puts them on the stage before the launch stage.
