# 2026-12-09: every color picker takes a hex code

## Shipped
- PR #225 (https://github.com/Agora-StealthWorks/pubcommand/pull/225): shared `HexColorField` / `HexColorInput` / `HexError` in `apps/web/src/components/hex-color-input.tsx`; all bare `<input type="color">` outside Rooms now use it (rich text editor, ChartBuilder line colors, funnels Design/home/Links, Mini-Blog ad Style, Calendar stage colors). ChartBuilder design colors and Publication Setup branding show an inline error for bad codes.

## Open
- Rooms admin colors (`app/sites/org/[slug]/rooms/...`) still use bare color inputs; left to the Rooms PR (#223) owner.

## Lesson
- Do not run `npx prettier --write` here: the repo has no Prettier config and it reformats whole files (thousands of lines). Indent by hand.
- `pnpm` may not be on PATH in a fresh shell: `npx -y pnpm@10.33.4 …` works.
