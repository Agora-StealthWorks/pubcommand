# 2026-12-03: Mailings teach the Brain (Send results notes, iSpy copy results, BrainChat tools)

## Shipped

- PR https://github.com/Agora-StealthWorks/pubcommand/pull/164.
- Job `mailings.teach` (Mondays 6:40 AM ET) writes Master Brain notes in the "Send results" folder:
  - one note per list and one per publication, covering a 90-day window that ends on the last Sunday at least 4 days back;
  - "what good looks like" benchmark notes for Financial and Health.
  Staff-edited notes are kept. A list or publication with fewer than 3 sends gets a short undated note. The conflict
  check skips these notes. Each run is audited as `reporting.mailings.taught`, with counts only.
- iSpy copy notes in the Master Brain get an "Agora send results" table once the matched send is final, 7 days after the
  mail date. Brand Brains get the copy without results, because those numbers need Reporting access.
- BrainChat tools `mailings_report` and `mailing_send` are gated like the Sales tools.
- The first daily read writes the first notes (`ensureMailingsNotes`) and refreshes every copy matched to a final send.

## Open

- The notes only appear after the first production sheet read (see `2026-12-03-reporting-mailings.md`).
- Senders not linked to a registry publisher count as Financial.

## Lesson

- Main changed the agent `Tool` contract mid-session: `readOnly: true` became `effect: "read"`. The
  `agents/catalog.test.ts` snapshot lists every tool for each level, so adding a tool means updating that snapshot
  (`vitest -u`). Check the diff to make sure it only adds the new tool names.
- A `git merge origin/main` fails while there are uncommitted changes, and in a `&&` chain that ends in `| tail` the
  failure is hidden. Commit before merging.
