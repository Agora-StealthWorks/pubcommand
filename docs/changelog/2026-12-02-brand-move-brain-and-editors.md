---
title: "Moved publications take their editors and Brain notes to the new brand"
date: 2026-12-02
summary: "When a publication moves to another brand with its Publication Setup record, its editors and its notes in the brand's Brain now move with it, so nothing is left behind in the old brand."
apps: [console, pubsetup, knowledge]
---

- `moveSetupRecordToBrand` (`features/publications/setup-record-move.ts`) also moves `pub_editors` linked only to the
  moved record (slug suffixed on a clash) and the brand-Brain notes with `source_ref` `pub:<id>`,
  `trackrecord-publication:<id>` and `editor:<id>` of the moved editors; `repointMasterNotes` files their Master Brain
  copies under the new brand (same organization, same key). The audit gains `editors`.
