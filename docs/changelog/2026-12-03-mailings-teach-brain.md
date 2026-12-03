---
title: "Master Brain: learns from Agora email send results"
date: 2026-12-03
summary: "Every Monday the Master Brain now writes what Agora's email sends teach us: how each list and publication is doing, its best subject lines and best-earning offers, and what a good send looks like in each market. You can find these notes in the Send results folder. BrainChat can now answer questions about email send results too."
apps: [knowledge, reporting, ispy]
---

- **Job `mailings.teach`** (`apps/web/src/jobs/mailings-teach.ts`, registered in `jobs/index.ts`): Mondays 6:40 AM
  Eastern, and also right after the first mailing read when the Brain has none of these notes yet
  (`jobs/reporting-mailings.ts`). No AI calls. Code: `features/mailings/teach-notes.ts` (pure note builders) and
  `features/mailings/teach.ts` (writes the notes). Tests: `teach-notes.test.ts`, `teach.test.ts`.
- **Master Brain notes, folder "Send results"** (origin `IMPORTED`):
  - one per registry list with at least 3 sends (`mailings:list:<list id>`): the last 90 days against the 90 days
    before, rates by campaign type, the 10 best subjects by click rate (sends of 2,000+ mailed only) and the offers
    that earn most per 1,000 mailed on that list, with their promo;
  - one per publication (`mailings:publication:<id>`): its lists side by side, linked to its Publications record note;
  - one "what good looks like" note per market (`mailings:benchmarks:financial|health`): by campaign type × list type
    and by sender.
- The 90-day window ends on the last Sunday at least 4 days back, so late revenue has settled; notes carry those dates
  and are rewritten every Monday. A note's niche is the market of its sends. Runs are audited `reporting.mailings.taught`. Titles say the kind ("Send results (list): …", "Send results (publication): …")
  and are safe for [[links]]. A list or publication with fewer than 3 sends gets a short undated note saying so. Notes
  carry their niche in frontmatter and pass the industry lens. The Brain conflict check skips them (statistics, not
  facts), so the weekly rewrite costs no AI. A note staff edited or deleted is never rewritten. Lists and publications are linked by registry id; names are read from the
  registry.
- **iSpy copy notes** (`modules/ispy/markdown.ts`, `features/ispy/brain.ts`): when a copy is matched to an Agora send
  and the send is a week old, the copy's note gets an **Agora send results** table (mail date, list, mailed, open and
  click rates, revenue, per 1,000 mailed). The copy taught to a brand's Brain has no results (they need
  Reporting access). The first run, and a staff Right send or Put back, refresh every copy matched to a final send. The Monday job marks copies whose sends became final in the last three weeks for a rewrite.
- **Market rule:** Reporting → Mailings now treats a publishing group with both niches like Sales does: its companies
  are not Health just because the group's first niche is Health.
- **BrainChat tools** (`features/agents/insight-tools.ts`, `chat-tools.ts`): `mailings_report` (Reporting → Mailings
  grouped by send, list, pub, sender, offer or day, with totals; optional `market` and the page's filters) and
  `mailing_send` (one send: offers, the list's 30 days before, matched iSpy emails). Platform callers with Reporting
  access only (`platform.reporting.view`); organization agents never get them. The router
  (`features/brain-chat/router.ts`) sends them with the sales tools; activity lines "Read Agora mailing results" and
  "Opened one Agora send" (`activity-labels.ts`). `modules/knowledge/brain-chat.ts` prompt updated.
- Docs: `docs/REPORTING.md` ("The Brain learns from it"), `docs/AI-AGENTS.md`, `modules/ispy/README.md`.
