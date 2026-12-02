# 2026-12-02: page tabs highlight the current page

**Shipped:** `TabLink` client component (`apps/web/src/components/tab-link.tsx`) + `tab-active.ts` rules; all 15
layouts with tab bars converted (Reporting showed "Sales" highlighted on Pub Size). Brain folder tree highlight and
expansion now read the address in the browser too. Websites shows one highlight per bar.

**Open:**
- AI Agents layout still hides its tab bar for `/agents/connect` from the server request (pre-existing; harmless
  while the consent screen is always a fresh page load).
- Console Brain folder highlight now compares the raw `?folder=` value, not `normalizeFolder()` of it.

**Lesson:** a Next.js layout is not re-rendered when someone moves between its pages, so anything it computes from
`currentRequest()` (active tab, open folder) goes stale. The sidebar hit this earlier and was fixed alone; the page
tabs copied the old pattern. Rule added to `AGENTS.md`: tabs in a layout use `TabLink`.
Another session was editing `modules/charts` in the same checkout at the same time: commit by path, never `git add -A`.
