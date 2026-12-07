---
title: VidRipper transcripts say who is talking, and spot the host
date: 2026-12-07
summary: When several people speak in a captured video, the transcript now starts each part with the speaker's name. The host (someone who only introduces or interviews the guru) is listed apart from the gurus, so the promo shows under the real guru.
apps: [vidripper, promo-studio]
---

- Rev AI now runs with speaker detection (`skip_diarization` dropped). `labelRevTranscript` (modules/intel/video.ts)
  labels paragraphs "Speaker N: …" when there are two or more voices (consecutive paragraphs of one speaker joined;
  each 20-minute part's speakers numbered after the previous part's), and leaves a one-voice transcript unlabelled.
- The AI read (`EXTRACTION_SCHEMA`) gains `hosts` (people who only host, introduce, interview or moderate; removed from
  `experts`) and `speakers` (label → name, role host / expert / other). The video prompt adds each label's first words
  (`speakerSamples`). After the read, `nameSpeakers` writes the names into the stored transcript, before the promo is
  made from it.
- Emails share the read: an email's hosts are left out of its `experts` too.
- A one-voice video is unlabelled even when longer than one 20-minute part.
- Hosts are never `experts`, so the Promo Analyzer hand-off never links a host as the promo's guru and opens no guru
  review for one. The extraction view and the Brain note show **Host**.
- Older reads have no `hosts`/`speakers` (`hostsOf` reads them as none). Older transcripts have no labels.

Tests: `modules/intel/capture.test.ts` (labels, naming, samples), `modules/intel/intel.test.ts` (host kept out of
experts, speaker labels checked).
