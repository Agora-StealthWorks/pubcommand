---
title: "Type a hex code into any color picker"
date: 2026-12-09
summary: "Every color picker now has a box where you can type a hex code, like #1D4ED8. If the code isn't a real color, you see a red message right under the box."
apps: [charts, funnels, miniblog, pubsetup, calendar, settings]
---

Every color field now pairs the browser's color picker with a hex text box.

- Shared component `apps/web/src/components/hex-color-input.tsx`: new controlled `HexColorField` (swatch + hex box, `value` may be null with an `emptyLabel`, `size` sm/md, `onChange(hex, source)`), and `HexColorInput` (form field with a hidden `#rrggbb` input) now built on it. Accepts 3 or 6 digits with or without `#` (`normalizeHex` from `modules/pubsetup/fields`), always emits `#rrggbb`. Anything else keeps the typed text, outlines the box and shows an inline `role="alert"` message (`HexError`); the last valid color stays.
- Switched to it: rich text editor **Custom** colour and highlight (typing applies to the selection without stealing focus), ChartBuilder compare line colors, funnel Design colours and home-page colours (optional colours keep **Clear**/none), funnel Links **Button colour**, Mini-Blog ad **Style** colors, and Calendar settings promo project stage colors.
- ChartBuilder design color boxes (hex or rgba) now accept hex without `#`, save 3-digit hex as `#rrggbb`, and show an inline error instead of silently ignoring a bad value.
- Publication Setup branding colors show the same inline error under an invalid code.
- Live Rooms admin colors are handled separately.
