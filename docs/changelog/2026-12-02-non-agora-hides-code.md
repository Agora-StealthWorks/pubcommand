---
title: "Non-Agora hides the creative code box"
date: 2026-12-02
summary: "In VidRipper, ticking Non-Agora now hides the creative code box, and unticking it brings the box back."
apps: [vidripper]
---

The creative code field and its **Non-Agora** checkbox on a capture's page and on the Videos paste form are one small
client component (`apps/web/src/features/intel/creative-code-field.tsx`): when Non-Agora is ticked the `creativeCode`
input is not rendered (the server already ignored a code for Non-Agora promos), and unticking it shows the field again.
