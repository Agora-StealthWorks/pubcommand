---
title: "Promo drafts: steadier scores and safer launches"
date: 2026-12-05
summary: "A draft keeps its last score while you analyze it again, and if the new run fails. A promo project started from Copy tools never begins in the launch stage."
apps: [editorial, copy-tools]
---

- **Last score stays.** The Drafts card, the draft page and the `promo_drafts_list` agent tool show a draft's last
  finished analysis while a new run is queued or running, and after it fails; the status says which.
- **Go Live and removal at the same time.** Go Live marks the draft live only while it is still there and not live
  already (`deleted_at IS NULL AND promo_version_id IS NULL`); a draft removed meanwhile is refused and the whole
  Go Live rolls back.
- **Copy tools start stage.** Sending a copy platform for the first time never starts the project in the launch stage
  (`startStage` skips it), the same rule as adding a project on the Calendar.
- Moving a project to the launch stage no longer stamps `copy_opened_at` a second time (Go Live already does).
