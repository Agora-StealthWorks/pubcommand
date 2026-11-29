# 2026-11-29 iSpy: structure, restore, copy matching, Wiki Inbox, Brain map

## Shipped
- #34 → corrected by #35 (https://github.com/Agora-StealthWorks/pubcommand/pull/35): iSpy follows the
  `AGENTS.md` hierarchy. Group → Publisher (organization) → Brand (`ispy_brands`) → Publication
  (Publication Setup record, pub code) → Lists (editorial / dedicated). The brief "record = list"
  filing from #34 is undone on the inbox poll and by **Sync with PubCommand** (`restoreRecordPublications`).
  Publications page: a Settings popup on every level, Merge inside it, **Make it a brand of…**,
  **Make it a publisher** for a group, Org chart popup (Agora highlighted).
- #35 also fixed copy matching: Feedback-ID, X-SFMC-Stack and X-SES-Configuration-Set are no
  longer campaign IDs, a campaign ID needs matching content, and bodies under 25 words never match.
  A one-time re-check (`copy-repair.ts`) splits wrongly grouped sends.
- #38: clearer error when an organization is already another publisher (points to Make it a brand of…).
- #40: the Wiki shows one **Inbox** box per publication (signup addresses + latest emails with type labels).
- This PR: the Master Brain gets a live map of the registry per feed (`registry-note.ts`), rewritten
  after every registry change and each poll; copy notes teach the brand of their publication's brand,
  move with publications, leave old brands, and are all re-filed once.

## Open
- Stephen moves Oxford Club and MTA under The Oxford Group with **Make it a brand of…**, and Grey Swan
  Daily / Tim Sykes Daily / Daily Disruptor to their brands (tools are live; no data access from here).
- The copy re-check and the copy-note re-file run in batches on the inbox poll; counts and folders
  settle over a few hours.

## Lesson
- Ask before changing a data model's meaning, and read the hierarchy in `AGENTS.md` first: #34 mapped
  brand = publication from a quick answer and an automatic job re-filed live data within minutes.
  Any job that reshapes existing data should run once behind a marker, be reversible, and ship with
  its undo path tested.
- A "campaign ID" header is only per-campaign if the ESP says so; `Feedback-ID` and stack/config
  headers are per-sender. Never let an ID alone join records whose content disagrees.
