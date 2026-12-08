---
title: Mini-Blog keeps the link and header colors you pick
date: 2026-12-08
summary: Changing the link or header color in a Mini-Blog's Look now sticks after you save. Before, "Use the brand look" put the brand's colors back.
apps: [miniblog]
---

With **Use the brand look** ticked (the default for new Mini-Blogs), saving the settings copied the brand's header and link colors over the fields, so a new link color (also used by text ads and ad links) went back to the brand color after **Save Mini-Blog** with no warning.

The checkbox now lives in the Look editor (`features/miniblog/look-editor.tsx`). Changing the header or link color while it is ticked unticks it and shows a note, so the save keeps the chosen colors. Ticking it again goes back to the brand's colors on save. Button, border and page colors were never affected.
