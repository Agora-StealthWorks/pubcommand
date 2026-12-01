---
title: Contributors no longer appear in guru menus
date: 2026-12-01
summary: Guru pickers and filters now list only editors, the main guru of a publication. Contributors (support staff sometimes used in emails) are left out, and stay hidden in the Gurus list unless you show them.
apps: [promo-studio, publications]
---

The Publications registry index keeps contributor-only gurus but flags them (`contributorOnly`): `cascadeOptions`, `pickerOptions` and `resolveGurus` skip them, and a publication's gurus in menus are its editors. Existing links to contributors are kept. The upload form's guru list also no longer overlaps its hint text.
