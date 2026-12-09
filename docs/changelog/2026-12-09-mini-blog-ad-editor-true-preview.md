---
title: A full text editor for space ads, and previews that match the live page
date: 2026-12-09
summary: The text of a Mini-Blog space ad now has the same editor as posts (bold, italic, colors, alignment, lists, links). Previews now show the page at its real width, with a Phone view, so they look like the live site. Ads can be moved between the top, content and bottom spots with Swap with, space ads can show a small “Sponsored” label above the headline, and their button can be wider and larger.
apps: [miniblog]
---

**Space ad text editor.** A space ad's "Short text" box is replaced by the shared rich-text editor (`components/rich-text-editor`, with images, embeds, headings, quotes, dividers and the HTML view off). The ad JSON gains `html` (max 8,000 characters). It is cleaned with the rich-text sanitizer on save and again before rendering or editing (`features/miniblog/ad-html.ts`). Links in it are tracked as ad links (`customAdLinks`) and rendered through `/go/` with `rel="nofollow sponsored noopener"`. Older ads keep their plain `text` and open in the editor converted (`adTextToHtml`). Stack items keep the short plain text with light markup.

**True-width previews.** The post editor's live preview, the ad library form and Settings → Look used to draw the page in a 360–440px panel, while the live page's column is 680px wide, so wrapping and line breaks differed. They now draw at the real width (712px with padding, or 375px for **Phone**) and scale down to fit (`features/miniblog/site-preview.tsx`). The page's phone rules (space ad images stack above the text, floated body images go full width) each gained an `@container` twin, and the preview box is the container, so they apply in the Phone preview as well as on phones. The ad text sanitizer keeps only what the ad editor offers (paragraphs, bold, italic, underline, strike, links, lists, colors), and the editor warns when the text is over 8,000 characters with its formatting.

**Swap ads between slots.** Each ad slot in the post editor has **Swap with** buttons (the other two slots). A swap trades the two slots' current ads (`SlotState`: choice and custom content) and remounts both slot editors (`post-editor.tsx`). Before, moving an ad meant rebuilding it in the other slot.

**Small label above the headline.** Space ads have an optional `eyebrow` (max 40 characters): a small grey uppercase label above the headline, aligned with it (`.mb-space-eyebrow`). The editor offers **+ Add “Sponsored”**.

**Button width and size.** A space ad's button can be **Normal**, **Wide** (about two thirds of the ad) or **Full width** (`buttonWidth`), and **Normal** or **Large** (`buttonSize`: 20px text, more padding). Wide becomes full width on phones.
