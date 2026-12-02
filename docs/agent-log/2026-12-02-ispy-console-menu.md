# 2026-12-02: iSpy console menu (Inbox, Lists, Settings)

## Shipped
- [PR #121](https://github.com/Agora-StealthWorks/pubcommand/pull/121): the console sidebar's iSpy link is a group:
  **Inbox** (`/ispy/inbox`: the organizations' feed for staff, tabs **From pubs** = internal + external, and
  **Affiliate lists**), **Lists** (`/ispy/lists`) and **Settings** (`/ispy` with its tabs; Lists tab removed, the
  inner Settings tab renamed **Providers & alerts**). Saved menu orders keep iSpy's place (`/ispy` → `group:ispy`).
  `read.ts` gains query kind `PUBS` and `countFeed()`.

## Open
- Stephen pasted an org copy page link as "iSpy Settings"; Settings was taken to mean the rest of the iSpy console.
  If he wanted the copy page in the console, the console has no `/ispy/copies/<id>` page yet (Inbox rows open the
  email page, which has the type fix).

## Lesson
- After a squash merge the branch shares no ancestry with main's squash commit, so merging main conflicts on every
  file it touched: reset the branch to origin/main and `merge -s ours` the old remote branch before pushing.
