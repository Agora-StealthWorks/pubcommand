# 2026-12-04: Calendar redo and Copy tools (the agreed plan)

**Asked (Stephen):** redo the Calendar on the Publications registry (publishers, publications, gurus), make it less
MTA-specific, add promo projects, bring back the copy platform, add a private Big Idea Tracker, tie Research to it.
This note is the plan as agreed over the conversation; each step ships as its own PR.

## Decisions

**The flow**

| Step | Record | Who sees it |
| --- | --- | --- |
| Big idea | `copy_ideas` (Copy tools → Big Ideas) | The owner, and a platform super admin. No org admin, no other platform admin, no Brain, no agents except for the owner |
| Copy platform | `copy_platforms`, unsent | Its author |
| Platform sent | Creates `promo_projects` + a `promos` row with `lifecycle = 'draft'` | Project and platform: everyone in the organization |
| Draft copy | `promo_drafts` (project-owned, never in `promo_versions`) | Project owner, its copywriters, people it is shared with, `editorial.drafts.view_all`, platform admins. Everyone in the org once the project has reached a stage marked "opens the copy" (default CUB): `copy_opened_at` is stamped then and stays |
| Launch | Project reaches the stage marked "launch": promo → `live`, the chosen draft becomes the live `promo_versions` row, launch event on the calendar | Everyone; the Brain learns it now |

- Draft promos: called **Drafts** (lifecycle `draft` → `live` → `retired`). Nothing from a draft goes to the Brain,
  the Master Brain or BrainChat (copy, analyses, platform, project). Kept out of the Promo Model, results, best
  performers and market views. A draft promo row holds no copy; it is `visibility = 'organization'`,
  `visibility_source = 'draft'` so other organizations never see it.
- Nothing on the calendar is labelled private: projects show by name like anything else; only the copy is gated.
- Permission **View promo drafts** (`editorial.drafts.view_all`, access admin). Stephen will create a **Copy Chief**
  role himself (not built by agents). Owner and Admin roles have every permission by design, so they get it.
- **Copywriter**: a built-in role template (Editor's permissions + Copy tools). Copywriter pickers list people with
  that role; outside freelancers as typed names.
- **Platform admins** see every promo project, platform and draft (console menu → Promo projects). Ideas: only a
  platform **super admin** sees everyone's (Stephen, 2026-12-04).
- Copy platform: same as MTARIX's (no approval). Fields: Basics (date, copywriter*, promo title*, publication*,
  format, gurus), The Big Idea (premise*, investments), Fulfillment reports (featured report, bonus reports), The
  Offer (refund period, pricing, new guarantees), Important notes (catalyst date, CUB date, legal review date, anything
  else). Before sending, a review step shows the email subject and body, editable. Send builds the "COPY PLATFORM"
  Word document (Calibri, MTARIX layout), attaches it, emails it through the organization's Resend set-up (no
  publication domain) to a recipient list set in organization Settings plus anyone added on send. Re-send = v2, v3.
  The email template (subject/body with merge fields) is editable in Settings, as in MTARIX.
- Research projects: optional link to an idea and/or a promo project; the link moves to the project when the idea's
  platform is sent. Research linked to an idea with no project yet is owner-only (admins' override off).
- Stages: organization Settings → Calendar → Promo project stages (org-level, not per brand), starting as MTARIX's
  (Idea, Committed, Copy platform, Writing, CUB, Legal, Production, Complete, Tabled, Cancelled), each with flags
  launch / opens the copy / closed / auto-analyze.
- Calendar: opens on the current brand, switch "All brands in this organization". Registry links by id for
  publications, gurus, lists; unmatched legacy text → review list.
- Send stats, Analytics and What's Working come back on Reporting's `mailing_sends`. Airtable is removed.
- Outlook / Gmail: sync matters (Stephen: "make it as easy as possible"). Direct sync to a shared Microsoft 365 or
  Google calendar (connect once, changes within a minute), with a private subscribe (ICS) link as the fallback.
- MTARIX code is the GitHub repo `stephenpriorhub/mtarix` (Railway: Oxford Hub project, service MTARIX, branch main).
  Read 2026-12-04: copy platform = `public/copy-platform.html`, `app/api/public/copy-platform/route.ts`,
  `lib/copyPlatformDocx.ts`, `lib/emailTemplate.ts`; the pipeline = `components/PromosList.tsx`.
- Promo projects page follows MTARIX's Promos list: search, publication filter, "Upcoming only" (on by default),
  sections by publication type (Front-end, Middle-tier, Back-end, Bundles & affiliate, Other, Planned re-leads), then an
  "Idea backlog" (projects in the Idea stage, plus Tabled when Upcoming only is off). Each section is a sortable table:
  Publication, Stage, Launch date ("est." when estimated or only targeted), Promo, Copywriter, Guru, See more.
  Section comes from the publication's type in the registry (`publication_types`), not hard-coded names.
- MTARIX also has stages Re-lead, Production – To be filmed / Filmed, Reshoot and Evergreen'ize; PubCommand starts
  with the ten core ones and organizations add the rest in Settings → Calendar.

## Feedback round 2 (Stephen, 2026-12-04)

- **Settings by brand.** Settings → Calendar has a brand picker ("Organization default" + each brand). Stages,
  copy-platform recipients and email template, and publishing schedules can be set per brand; a brand without its
  own uses the organization default. Database change in step 3: `promo_project_stages.brand_id` (null = organization
  default; a brand's own list replaces the default for that brand, never mixed), unique per (organization, brand,
  name), one launch stage per (organization, brand). Projects already store their stage id, so a brand switching lists
  needs a stage mapping (Settings asks for it).
- **Long-term promo flow:** Big idea → Copy platform → Draft → Copy review → Legal review → Live. Copy review and
  Legal review are tools for later; until then they are stages (Copy review = CUB, the stage that opens the copy).
- **Editorial planner:** a day can hold several entries for one publication (a regular issue and a bonus); live
  editorial and paid-fulfillment events (calendar events of those types) show on their days, smaller and styled
  differently from issues; "Plan an issue" is a button that opens a popup over the page (no side drawer).

## Steps

1. Database: lifecycle, projects, stages, people, activity, drafts, ideas, platforms, research and calendar links,
   permission. No app behaviour change.
2. Copy tools app: Big Ideas, Copy platforms, Research Extractor (Stephen 2026-12-04: Research Extractor goes under
   Copy tools: in the sidebar it is a sub-item of Copy tools, and its pages carry the Copy tools tabs; it keeps its own
   module id `research`, permissions, plan entitlement and `/research` URLs, and its own dashboard card goes),
   Send (creates project + draft promo), Copywriter role, Brain guards
   for draft promos (every Brain writer that reads promos skips `lifecycle = 'draft'`).
3. Settings → Calendar (stages, lists), brand/organization switch, backfill `calendar_promos` → projects (run at the
   switch-over so nothing diverges), Promo projects board + project page, console Promo projects.
4. Draft uploads, analysis per draft, per-stage auto-analysis, Go Live.
5. Research pickers and the owner-only rule.
6. Registry pickers on events and issues, review list.
7. Send stats / Analytics / What's Working from Reporting; remove Airtable.
8. Calendar sync: direct Microsoft 365 / Google, plus the ICS link.
9. Editorial planner (asked 2026-12-04, after the steps above): each publication gets a publishing schedule
   (weekdays, weekly on given days, monthly on the nth weekday, custom; holiday rule; how far ahead), kept on its
   Publication Setup record (`calendar_publications`, replacing the free-text `frequency`). A Calendar page shows the
   upcoming issue slots those schedules imply (e.g. Trade of the Day Mon–Fri = 5 slots a week) before anyone plans
   them: unplanned / assigned / ready / published. "Plan this issue" turns a slot into a real `calendar_issues` row;
   "Skip this date" records a skip. Slots are computed, not stored, so nothing duplicates the issues table.

## Must be done before the first draft promo is written (from the step 1 reviews)

- Every promo reader that counts, models or teaches leaves out `lifecycle = 'draft'` (Promo Analyzer lists, Promo
  Model directory/collection/pipeline, results, best performers, dedupe planning, every Brain writer: promos/server,
  analysis-notes, insights, reteach, promo-model brain-notes/run-brain/backfill/registry-core/directory-core,
  console past-data, brain-map). A test should fail when a new promo reader forgets it.
- `promo-model/visibility.ts`: `readPromoVisibility` / `collection.ts visibilityOf` report source `draft`;
  `setPromoVisibility` refuses draft promos with a clear message (the CHECK would throw a 500).
- Dedupe: `planDedupe` / `foldPromo` / `moveTo` refuse promos that have a project (step 1 already stops repointing
  `promo_projects`).
- Registry merges repoint the new links: guru merge → `copy_platform_gurus`; publication merge/remove →
  `copy_ideas.publication_id`, `copy_platforms.publication_id`. Decide how `one-brand.ts orgBrandLeftovers` treats
  private ideas on a brand fold (ideas should move with the brand, without an admin seeing them).
- Add `editorial.drafts.view_all` to `AGENT_NEVER_PERMISSIONS` (agents never read other people's drafts).
- Validate in server actions that linked ids belong to the organization (the composite FKs are the backstop).

## Lesson

- `prisma format` reformats every schema file in the folder: run it only on a scratch copy, or not at all, or the PR
  carries 1,400 lines of whitespace churn.
- Database tests other than the new ones need `DATABASE_URL` exported; `turbo test` across packages at once can show
  false failures from that.
